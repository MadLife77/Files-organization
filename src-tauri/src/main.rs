// pudone 在线照片整理 — Windows 桌面复刻
// ------------------------------------------------------------------
// 前端：pudone.com 照片整理页面原样离线镜像（frontend/ 目录，由
//       tauri-build 打包进二进制），界面与在线版完全一致。
// 桥接：frontend/bridge.js 在应用脚本前加载，把 File System Access
//       API 替换为对下方 command 的调用。
// 本文件：Rust 侧的文件系统能力（枚举/读取/复制/移动/删除/建目录）。
//
// 命令清单与 bridge.js、devserver/server.js 一一对应。

#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use serde::Serialize;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

mod hookguard;
mod video;

#[derive(Serialize)]
struct PickedDir {
    path: String,
    name: String,
}

#[derive(Serialize)]
struct Entry {
    name: String,
    kind: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    size: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    mtime: Option<i64>,
}

#[derive(Serialize)]
struct FileInfo {
    size: u64,
    mtime: i64,
}

fn mtime_ms(md: &std::fs::Metadata) -> i64 {
    use std::time::UNIX_EPOCH;
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn ensure_parent(path: &str) -> Result<(), String> {
    if let Some(parent) = Path::new(path).parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}

/// 选择文件夹（原生对话框）。取消时返回 None，bridge 侧转成 AbortError。
/// 测试钩子：设置 PUD_AUTO_PICK=<目录> 时跳过对话框直接返回该目录
/// （仅供自动化验收/调试，正常使用不受影响）。
#[tauri::command]
async fn pick_directory() -> Option<PickedDir> {
    if let Ok(auto) = std::env::var("PUD_AUTO_PICK") {
        if !auto.is_empty() {
            let path = std::path::PathBuf::from(&auto);
            let name = path
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| "folder".into());
            return Some(PickedDir {
                path: path.to_string_lossy().into_owned(),
                name,
            });
        }
    }
    if let Some(handle) = rfd::AsyncFileDialog::new().pick_folder().await {
        let path = handle.path().to_path_buf();
        let name = path
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| "folder".into());
        Some(PickedDir {
            path: path.to_string_lossy().into_owned(),
            name,
        })
    } else {
        None
    }
}

/// 列出目录直接子项。文件项附带 size/mtime（毫秒），供 bridge 构建
/// 懒加载 File 的元数据——扫描阶段因此无需读取文件字节。
#[tauri::command]
fn list_dir(path: String) -> Result<Vec<Entry>, String> {
    let mut out = Vec::new();
    for rd in std::fs::read_dir(&path).map_err(|e| e.to_string())? {
        let rd = match rd {
            Ok(rd) => rd,
            Err(_) => continue,
        };
        let name = rd.file_name().to_string_lossy().into_owned();
        let ft = match rd.file_type() {
            Ok(ft) => ft,
            Err(_) => continue,
        };
        if ft.is_dir() {
            out.push(Entry { name, kind: "directory", size: None, mtime: None });
        } else {
            let (size, mtime) = rd
                .metadata()
                .map(|md| (md.len(), mtime_ms(&md)))
                .unwrap_or((0, 0));
            out.push(Entry { name, kind: "file", size: Some(size), mtime: Some(mtime) });
        }
    }
    Ok(out)
}

/// 文件元数据；不存在时返回 null（bridge 侧抛 NotFoundError）。
#[tauri::command]
fn stat_file(path: String) -> Option<FileInfo> {
    std::fs::metadata(&path)
        .ok()
        .map(|md| FileInfo { size: md.len(), mtime: mtime_ms(&md) })
}

#[tauri::command]
fn dir_exists(path: String) -> bool {
    Path::new(&path).is_dir()
}

fn read_file_impl(path: &str) -> Result<Vec<u8>, String> {
    std::fs::read(path).map_err(|e| e.to_string())
}

/// 整文件字节（二进制 IPC 响应）。仅在应用真正需要内容时才被调用。
#[tauri::command]
fn read_file(path: String) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(read_file_impl(&path)?))
}

fn read_file_range_impl(path: &str, offset: u64, length: u64) -> Result<Vec<u8>, String> {
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    f.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let len = (length as usize).min(64 * 1024 * 1024);
    let mut buf = vec![0u8; len];
    let n = f.read(&mut buf).map_err(|e| e.to_string())?;
    buf.truncate(n);
    Ok(buf)
}

/// 按区间读取（exifr 解析 EXIF 头部时使用，只传几十 KB）。
#[tauri::command]
fn read_file_range(path: String, offset: u64, length: u64) -> Result<tauri::ipc::Response, String> {
    Ok(tauri::ipc::Response::new(read_file_range_impl(&path, offset, length)?))
}

/// 写入整文件（base64 载荷；常规备份/恢复走 copy_file，不经过此路径）。
#[tauri::command]
fn write_file(path: String, data: String) -> Result<(), String> {
    use base64::Engine as _;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(data.as_bytes())
        .map_err(|e| e.to_string())?;
    ensure_parent(&path)?;
    std::fs::write(&path, bytes).map_err(|e| e.to_string())
}

/// createWritable 未写入任何内容时触发的截断语义。
#[tauri::command]
fn truncate_file(path: String) -> Result<(), String> {
    ensure_parent(&path)?;
    std::fs::File::create(&path).map_err(|e| e.to_string())?;
    Ok(())
}

/// 复制文件（自动补齐目标父目录）。Windows 上 fs::copy 使用 CopyFileW，
/// 与站点在线版一致地保留源文件修改时间——缓存键（路径|体积|修改时间）
/// 在「删除→恢复→重扫」后依然命中。
#[tauri::command]
fn copy_file(src: String, dst: String) -> Result<(), String> {
    ensure_parent(&dst)?;
    std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
    Ok(())
}

/// FileHandle.move 的对应实现（重命名/移动）。
#[tauri::command]
fn move_file(src: String, dst_dir: String, name: String) -> Result<(), String> {
    let dst = Path::new(&dst_dir).join(&name);
    if let Some(parent) = dst.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    if std::fs::rename(&src, &dst).is_err() {
        // 跨盘移动回退为复制后删除
        std::fs::copy(&src, &dst).map_err(|e| e.to_string())?;
        std::fs::remove_file(&src).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// removeEntry：文件或目录（recursive 时递归删除目录）。
#[tauri::command]
fn delete_entry(path: String, recursive: bool) -> Result<(), String> {
    let p = Path::new(&path);
    let md = std::fs::symlink_metadata(p).map_err(|e| e.to_string())?;
    let res = if md.is_dir() {
        if recursive { std::fs::remove_dir_all(p) } else { std::fs::remove_dir(p) }
    } else {
        std::fs::remove_file(p)
    };
    res.map_err(|e| e.to_string())
}

/// getDirectoryHandle(name, {create:true}) 的目录创建。
#[tauri::command]
fn ensure_dir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())
}

/// 视频分析（四视图数据源）：SHA-256 + 采样帧 SAD 灰度 + 清晰度中位数 + 缩略图。
/// 必须是 async：同步命令在主线程执行，ffmpeg 抽帧（每视频数秒）会冻结窗口。
#[tauri::command]
async fn analyze_video(path: String) -> Result<video::VideoAnalysis, String> {
    video::analyze(&path)
}

/// 用系统默认应用打开文件（与资源管理器双击一致）。
/// 先试 "open" 动词；无关联应用时改用 "openas" 弹出系统「打开方式」选择器。
#[tauri::command]
fn open_with_default(path: String) -> Result<(), String> {
    if !Path::new(&path).is_file() {
        return Err("not-a-file".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::ffi::OsStrExt;
        #[link(name = "shell32")]
        extern "system" {
            fn ShellExecuteW(
                hwnd: isize,
                op: *const u16,
                file: *const u16,
                params: *const u16,
                dir: *const u16,
                show: i32,
            ) -> isize;
        }
        let wide = |s: &str| -> Vec<u16> {
            std::ffi::OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
        };
        let file_w = wide(&path);
        for verb in ["open", "openas"] {
            let verb_w = wide(verb);
            let r = unsafe {
                ShellExecuteW(0, verb_w.as_ptr(), file_w.as_ptr(), std::ptr::null(), std::ptr::null(), 1)
            };
            if r > 32 {
                return Ok(());
            }
        }
        return Err("shell-open-failed".into());
    }
    #[cfg(not(windows))]
    Err("unsupported-platform".into())
}

fn main() {
    // 反钩子规则：抢在注入 DLL 之前遮蔽 GamePP IPC 内核对象（最佳努力）
    hookguard::shadow_gamepp_ipc();

    tauri::Builder::default()
        .setup(|app| {
            // 窗口在代码里创建：可用 PUD_DATA_DIR 覆盖 WebView2 数据目录。
            // 不设置时维持 Tauri 默认（%LOCALAPPDATA%\<identifier>，即正常用户
            // 双击运行时的标准位置）；沙箱/自动化测试环境下可指向可写目录。
            let url = tauri::WebviewUrl::App("/zh/photo-organizer/index.html".into());
            let mut builder = tauri::WebviewWindowBuilder::new(app, "main", url)
                .title("照片整理")
                .inner_size(1280.0, 840.0)
                .min_inner_size(900.0, 600.0)
                .center();
            if let Ok(dir) = std::env::var("PUD_DATA_DIR") {
                if !dir.is_empty() {
                    builder = builder.data_directory(std::path::PathBuf::from(dir));
                }
            }
            builder.build()?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pick_directory,
            list_dir,
            stat_file,
            dir_exists,
            read_file,
            read_file_range,
            write_file,
            truncate_file,
            copy_file,
            move_file,
            delete_entry,
            ensure_dir,
            analyze_video,
            open_with_default
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

// ------------------------------------------------------------------
// 命令层单元测试（cargo test，无需窗口/WebView）：
// 与前端 bridge 走的完全是同一批函数。
#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn tmp(tag: &str) -> std::path::PathBuf {
        // 用 target 下的目录（cargo 本身就在这里写入，沙箱内也可写），
        // 避免 std::env::temp_dir() 在受限环境下不可用；不同测试用不同 tag 隔离。
        let d = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("tmp-unit")
            .join(format!("t-{}-{}", std::process::id(), tag));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn list_stat_read_range_roundtrip() {
        let d = tmp("list");
        fs::write(d.join("a.bin"), vec![7u8; 1000]).unwrap();
        fs::create_dir_all(d.join("sub")).unwrap();
        fs::write(d.join("sub").join("\u{4e2d}文.bin"), b"hello world").unwrap();

        let entries = list_dir(d.to_string_lossy().into_owned()).unwrap();
        assert_eq!(entries.len(), 2);
        let file = entries.iter().find(|e| e.kind == "file").unwrap();
        assert_eq!(file.name, "a.bin");
        assert_eq!(file.size, Some(1000));
        assert!(file.mtime.unwrap() > 0);
        assert!(entries.iter().any(|e| e.kind == "directory" && e.name == "sub"));

        let st = stat_file(d.join("a.bin").to_string_lossy().into_owned()).unwrap();
        assert_eq!(st.size, 1000);
        assert!(stat_file(d.join("missing").to_string_lossy().into_owned()).is_none());
        assert!(dir_exists(d.join("sub").to_string_lossy().into_owned()));
        assert!(!dir_exists(d.join("a.bin").to_string_lossy().into_owned()));

        // 读取与区间读取与文件内容一致（含中文路径）
        let zh = d.join("sub").join("\u{4e2d}文.bin").to_string_lossy().into_owned();
        let whole = read_file_impl(&zh).unwrap();
        assert_eq!(whole.len(), 11);
        let part = read_file_range_impl(&zh, 6, 5).unwrap();
        assert_eq!(part, b"world".to_vec());
    }

    #[test]
    fn write_truncate_copy_move_delete() {
        let d = tmp("write");
        let src = d.join("src.bin");
        fs::write(&src, vec![1u8, 2, 3, 4]).unwrap();

        // base64 写入到尚不存在的深层父目录
        write_file(
            d.join("deep").join("nested").join("w.bin").to_string_lossy().into_owned(),
            "AQIDBA==".into(),
        )
        .unwrap();
        assert_eq!(fs::read(d.join("deep").join("nested").join("w.bin")).unwrap(), vec![1, 2, 3, 4]);

        truncate_file(d.join("deep").join("nested").join("w.bin").to_string_lossy().into_owned()).unwrap();
        assert_eq!(fs::metadata(d.join("deep").join("nested").join("w.bin")).unwrap().len(), 0);

        // 复制（自动建父目录）
        let dst = d.join("backup").join("20260101").join("src.bin");
        copy_file(src.to_string_lossy().into_owned(), dst.to_string_lossy().into_owned()).unwrap();
        assert_eq!(fs::read(&dst).unwrap(), vec![1, 2, 3, 4]);

        // 移动/重命名
        move_file(
            dst.to_string_lossy().into_owned(),
            d.join("backup").to_string_lossy().into_owned(),
            "renamed.bin".into(),
        )
        .unwrap();
        assert!(d.join("backup").join("renamed.bin").is_file());
        assert!(!dst.is_file());

        // 删除：单文件与递归目录
        delete_entry(d.join("backup").join("renamed.bin").to_string_lossy().into_owned(), false).unwrap();
        ensure_dir(d.join("x").join("y").to_string_lossy().into_owned()).unwrap();
        fs::write(d.join("x").join("y").join("z").to_string_lossy().into_owned(), b"z").unwrap();
        delete_entry(d.join("x").to_string_lossy().into_owned(), true).unwrap();
        assert!(!d.join("x").exists());

        let _ = fs::remove_dir_all(&d);
    }
}
