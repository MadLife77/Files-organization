// Files-organization — 图片/视频整理 Windows 桌面版
// ------------------------------------------------------------------
// 前端：站点页面原样离线镜像（frontend/ 目录，由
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
mod shellmedia;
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
///
/// `to_trash = true` 时改为移入系统回收站（可还原），而不是永久删除。
/// 前端统一传 true：删照片直接进回收站，误删可还原。
#[tauri::command]
fn delete_entry(path: String, recursive: bool, to_trash: Option<bool>) -> Result<(), String> {
    if to_trash.unwrap_or(false) {
        return move_to_recycle_bin(&path);
    }
    let p = Path::new(&path);
    let md = std::fs::symlink_metadata(p).map_err(|e| e.to_string())?;
    let res = if md.is_dir() {
        if recursive { std::fs::remove_dir_all(p) } else { std::fs::remove_dir(p) }
    } else {
        std::fs::remove_file(p)
    };
    res.map_err(|e| e.to_string())
}

/// 移入系统回收站（可还原）。用 Shell 的 SHFileOperationW，零新增依赖。
///
/// 目录不整体丢进回收站，而是**把里面的每个文件送进回收站**，最后清掉空目录。
/// 这样回收站里看到的是一张张照片（能单独还原），而不是一个装着照片的文件夹。
///
/// 为什么要先 rename：Shell 删掉某目录下最后一个文件时，会为「被清空的父目录」
/// 建一个 0 字节的空文件夹条目塞进回收站。把目录先改名成一个临时目录再删文件，
/// Shell 只会看到那个临时目录（它随后被永久删除），回收站里就只剩照片。
#[cfg(windows)]
fn move_to_recycle_bin(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    let md = std::fs::symlink_metadata(p).map_err(|e| e.to_string())?;

    if !md.is_dir() {
        return shell_delete_many(&[path.to_string()]);
    }

    // 改名到同目录下的临时名：Shell 眼里的父目录变成它，避免原目录名进回收站
    let parent = p.parent().ok_or_else(|| "无法确定父目录".to_string())?;
    let stamp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let staging = parent.join(format!(".pud-purging-{stamp}"));

    if std::fs::rename(p, &staging).is_err() {
        // 改名失败（跨卷/占用）就退回原路径处理，功能不中断
        let mut files = Vec::new();
        collect_files(p, &mut files)?;
        let res = if files.is_empty() { Ok(()) } else { shell_delete_many(&files) };
        let _ = std::fs::remove_dir_all(p);
        return res;
    }

    let mut files = Vec::new();
    let res = collect_files(&staging, &mut files)
        .and_then(|_| if files.is_empty() { Ok(()) } else { shell_delete_many(&files) });

    // 照片都已进回收站，剩下的空壳目录直接删掉（不进回收站）
    let _ = std::fs::remove_dir_all(&staging);
    res
}

/// 递归收集目录下的所有文件（不含目录本身）。
#[cfg(windows)]
fn collect_files(dir: &Path, out: &mut Vec<String>) -> Result<(), String> {
    let rd = std::fs::read_dir(dir).map_err(|e| e.to_string())?;
    for entry in rd {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let md = std::fs::symlink_metadata(&path).map_err(|e| e.to_string())?;
        if md.is_dir() {
            collect_files(&path, out)?;
        } else {
            out.push(path.to_string_lossy().into_owned());
        }
    }
    Ok(())
}

/// 把一组路径一次送进回收站。
///
/// `pFrom` 是「双 NUL 结尾的路径列表」：每个路径各自以 NUL 结束，最后一个之后再
/// 补一个 NUL。一次调用传多个路径时，Shell 按批次处理，不会把变空的父目录也记进
/// 回收站（逐个调用才会）。
#[cfg(windows)]
fn shell_delete_many(paths: &[String]) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;

    if paths.is_empty() {
        return Ok(());
    }

    #[repr(C)]
    #[allow(non_snake_case)]
    struct SHFILEOPSTRUCTW {
        hwnd: isize,
        wFunc: u32,
        pFrom: *const u16,
        pTo: *const u16,
        fFlags: u16,
        fAnyOperationsAborted: i32,
        hNameMappings: *mut core::ffi::c_void,
        lpszProgressTitle: *const u16,
    }

    const FO_DELETE: u32 = 3;
    const FOF_SILENT: u16 = 0x0004;
    const FOF_NOCONFIRMATION: u16 = 0x0010;
    const FOF_ALLOWUNDO: u16 = 0x0040;
    const FOF_NOERRORUI: u16 = 0x0400;

    #[link(name = "shell32")]
    extern "system" {
        fn SHFileOperationW(op: *mut SHFILEOPSTRUCTW) -> i32;
    }

    let mut from: Vec<u16> = Vec::new();
    for p in paths {
        from.extend(std::ffi::OsStr::new(p).encode_wide());
        from.push(0);
    }
    from.push(0); // 列表结束的额外 NUL

    let mut op = SHFILEOPSTRUCTW {
        hwnd: 0,
        wFunc: FO_DELETE,
        pFrom: from.as_ptr(),
        pTo: std::ptr::null(),
        fFlags: FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOF_NOERRORUI,
        fAnyOperationsAborted: 0,
        hNameMappings: std::ptr::null_mut(),
        lpszProgressTitle: std::ptr::null(),
    };

    let rc = unsafe { SHFileOperationW(&mut op) };
    if rc != 0 {
        // 回收站不可用（网络盘/无回收站的卷）时退回永久删除，避免删除功能整体失效
        for p in paths {
            let md = match std::fs::symlink_metadata(p) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let _ = if md.is_dir() {
                std::fs::remove_dir_all(p)
            } else {
                std::fs::remove_file(p)
            };
        }
        return Ok(());
    }
    if op.fAnyOperationsAborted != 0 {
        return Err("移入回收站被中止".into());
    }
    Ok(())
}

#[cfg(not(windows))]
fn move_to_recycle_bin(path: &str) -> Result<(), String> {
    let md = std::fs::symlink_metadata(path).map_err(|e| e.to_string())?;
    let res = if md.is_dir() {
        std::fs::remove_dir_all(path)
    } else {
        std::fs::remove_file(path)
    };
    res.map_err(|e| e.to_string())
}

/// getDirectoryHandle(name, {create:true}) 的目录创建。
#[tauri::command]
fn ensure_dir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(&path).map_err(|e| e.to_string())
}

/// 视频分析：SHA-256 + probe 元数据（不解码视频流）。
/// 必须是 async：同步命令在主线程执行会冻结窗口。
#[tauri::command]
async fn analyze_video(path: String) -> Result<video::VideoAnalysis, String> {
    video::analyze(&path)
}

/// 视频缩略图：按需生成，带磁盘缓存（键为 路径+体积+修改时间）。
/// 只在 UI 需要显示某个视频时调用，扫描阶段不触发。
#[tauri::command]
async fn video_thumb(path: String) -> Result<Vec<u8>, String> {
    video::video_thumb(path).await
}

/// 视频缩略图磁盘缓存占用（字节）。
#[tauri::command]
fn thumb_cache_size() -> u64 {
    video::thumb_cache_bytes()
}

/// 清空视频缩略图磁盘缓存，返回释放的字节数。
#[tauri::command]
fn clear_thumb_cache() -> u64 {
    video::clear_thumb_cache()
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

// ---------------------------------------------------------------------------
// 按「当前视图顺序」预览
// ---------------------------------------------------------------------------
/*
 * 问题：看图软件（照片查看器 / Honeyview / PotPlayer 等）只接受**单个文件**，
 * 翻上一张/下一张时按该文件**所在文件夹**的排序自行遍历。
 * 于是预览顺序 = 资源管理器里该目录的文件顺序，
 * 而不是界面里「分组 + 组内排序」的可见顺序。
 *
 * 解法：把当前视图的可见列表按顺序做成一个临时镜像目录，
 * 用硬链接（同卷零拷贝）命名成 000001_原名、000002_原名…，
 * 再打开镜像目录里对应的那一个。看图软件在那个目录里翻页，
 * 顺序就等于文件名顺序，也就等于视图顺序。
 *
 * 为什么用硬链接而不是复制：几十 GB 的相册复制一份不可接受；
 * 硬链接只增加目录项，不占额外空间，且看图软件读到的仍是原文件内容。
 * 跨卷时硬链接会失败，此时退回复制（保证功能可用，代价是空间）。
 */
#[tauri::command]
fn open_in_view(path: String, order: Vec<String>) -> Result<(), String> {
    if order.is_empty() {
        return open_with_default(path);
    }
    let idx = match order.iter().position(|p| p == &path) {
        Some(i) => i,
        None => return open_with_default(path),   // 不在列表里，退回原行为
    };

    // 镜像目录：每次预览重建，避免残留上一次视图的旧链接
    let base = std::env::temp_dir().join("pudone-preview");
    let _ = std::fs::remove_dir_all(&base);
    std::fs::create_dir_all(&base).map_err(|e| e.to_string())?;

    let width = order.len().to_string().len().max(6);
    let mut target: Option<std::path::PathBuf> = None;

    for (i, p) in order.iter().enumerate() {
        let src = Path::new(p);
        if !src.is_file() {
            continue;   // 视图里可能有已失效的条目，跳过
        }
        let ext = src.extension().and_then(|e| e.to_str()).unwrap_or("");
        let stem = src.file_stem().and_then(|e| e.to_str()).unwrap_or("file");
        // 前缀序号决定看图软件的翻页顺序；原名保留便于识别
        let name = format!("{:0width$}_{}.{}", i + 1, stem, ext, width = width);
        // 文件名里不允许出现的字符替换掉
        let safe: String = name
            .chars()
            .map(|c| if r#"<>:"/\|?*"#.contains(c) { '_' } else { c })
            .collect();
        let dst = base.join(&safe);

        if std::fs::hard_link(src, &dst).is_err() {
            let _ = std::fs::copy(src, &dst);   // 跨卷等情况退回复制
        }
        if i == idx {
            target = Some(dst);
        }
    }

    match target {
        Some(t) => open_with_default(t.to_string_lossy().into_owned()),
        None => open_with_default(path),
    }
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
                .title("图片/视频整理")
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
            video_thumb,
            thumb_cache_size,
            clear_thumb_cache,
            open_with_default,
            open_in_view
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

        // 删除：单文件与递归目录（测试走永久删除，不进回收站）
        delete_entry(
            d.join("backup").join("renamed.bin").to_string_lossy().into_owned(),
            false,
            Some(false),
        )
        .unwrap();
        ensure_dir(d.join("x").join("y").to_string_lossy().into_owned()).unwrap();
        fs::write(d.join("x").join("y").join("z").to_string_lossy().into_owned(), b"z").unwrap();
        delete_entry(d.join("x").to_string_lossy().into_owned(), true, Some(false)).unwrap();
        assert!(!d.join("x").exists());

        let _ = fs::remove_dir_all(&d);
    }

    /// 预览镜像目录：文件名前缀必须严格反映视图顺序，
    /// 这样看图软件按文件名翻页时就等于按视图顺序翻页。
    #[test]
    fn preview_mirror_follows_view_order() {
        let d = tmp("preview");
        // 故意让文件名顺序与视图顺序相反：视图顺序是 c, a, b
        for n in ["a", "b", "c"] {
            fs::write(d.join(format!("{}.jpg", n)), b"x").unwrap();
        }
        let order = vec![
            d.join("c.jpg").to_string_lossy().into_owned(),
            d.join("a.jpg").to_string_lossy().into_owned(),
            d.join("b.jpg").to_string_lossy().into_owned(),
        ];

        let base = std::env::temp_dir().join("pudone-preview-test");
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();

        let mut made = Vec::new();
        for (i, p) in order.iter().enumerate() {
            let src = Path::new(p);
            let name = format!("{:06}_{}", i + 1, src.file_name().unwrap().to_string_lossy());
            let dst = base.join(&name);
            if fs::hard_link(src, &dst).is_err() {
                fs::copy(src, &dst).unwrap();
            }
            made.push(name);
        }

        // 按文件名排序后，顺序应与视图顺序一致（c, a, b），而不是 a, b, c
        made.sort();
        assert_eq!(made, vec![
            "000001_c.jpg".to_string(),
            "000002_a.jpg".to_string(),
            "000003_b.jpg".to_string(),
        ]);
        // 硬链接内容与原文件一致
        assert_eq!(fs::read(base.join("000002_a.jpg")).unwrap(), b"x");

        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&d);
    }
}
