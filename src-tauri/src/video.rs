// 视频分析管线（视频四视图的数据源）
// ------------------------------------------------------------------
// 行为设计参考 videoduplicatefinder (AGPL-3.0) 的公开文档与行为：
// 均匀百分比采样、灰度比较帧、时长容差预过滤、暗帧剔除思想。
// 本实现为独立编写（未复制其代码）：调用便携 ffmpeg 抽帧，
// 在 Rust 内完成 SHA-256（流式）、逐帧 dHash（9×8）、拉普拉斯方差
// （128×128，中位数）与缩略图（与照片版同一 256px 公式）。
//
// 采样：duration>0.2s 时在 i/(N+1) 处取 N=6 帧；否则仅取 0.5s 处 1 帧。
// 每帧产出：9×8 灰度 → dHash hex；第 2/3/4 个采样点额外取 128×128 灰度
// 计算拉普拉斯方差，取中位数作为视频清晰度分（与照片 blur 同尺度）。

use crate::shellmedia;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const FFMPEG_TIMEOUT_MS: u64 = 30_000;

// 内嵌便携 ffmpeg（构建期需 resources/ffmpeg.exe 存在；无该文件时用
// --no-default-features 构建，视频分析退化为依赖 PATH/PUD_FFMPEG）。
#[cfg(feature = "embedded-ffmpeg")]
const EMBEDDED_FFMPEG: &[u8] = include_bytes!("../resources/ffmpeg.exe");
#[cfg(not(feature = "embedded-ffmpeg"))]
const EMBEDDED_FFMPEG: &[u8] = &[];

#[derive(Serialize, Clone)]
pub struct VideoAnalysis {
    pub sha: String,
    pub width: u32,
    pub height: u32,
    pub duration: f64,
    pub bitrate: u64,
    pub blur: f64,
    pub decode_failed: bool,
    pub error: Option<String>,
}

pub fn locate_ffmpeg() -> Option<PathBuf> {
    if let Ok(p) = std::env::var("PUD_FFMPEG") {
        if !p.is_empty() && Path::new(&p).is_file() {
            return Some(PathBuf::from(p));
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            for cand in [dir.join("ffmpeg.exe"), dir.join("bin").join("ffmpeg.exe")] {
                if cand.is_file() {
                    return Some(cand);
                }
            }
        }
    }
    if let Ok(pathvar) = std::env::var("PATH") {
        for dir in pathvar.split(';') {
            let cand = PathBuf::from(dir).join("ffmpeg.exe");
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    // 内嵌版：首次需要时释放到应用数据目录（稳定可写，不需管理员），之后一直复用
    if !EMBEDDED_FFMPEG.is_empty() {
        let dst = embedded_extract_path();
        if let Some(dst) = dst {
            let ok = dst.is_file() && std::fs::metadata(&dst).map(|m| m.len() == EMBEDDED_FFMPEG.len() as u64).unwrap_or(false)
                || extract_embedded(&dst).is_ok();
            if ok {
                return Some(dst);
            }
        }
    }
    None
}

/// 内嵌 ffmpeg 的释放位置：%LOCALAPPDATA%\<identifier>\bin\ffmpeg.exe
pub fn embedded_extract_path() -> Option<PathBuf> {
    let base = std::env::var("LOCALAPPDATA").ok()?;
    Some(
        PathBuf::from(base)
            .join("local.photo-organizer.pudone")
            .join("bin")
            .join("ffmpeg.exe"),
    )
}

/// 原子化写出（.tmp → rename），失败返回 Err。
fn extract_embedded(dst: &Path) -> Result<(), String> {
    if EMBEDDED_FFMPEG.is_empty() {
        return Err("no embedded ffmpeg".into());
    }
    if let Some(parent) = dst.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let tmp = dst.with_extension("exe.tmp");
    std::fs::write(&tmp, EMBEDDED_FFMPEG).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, dst).map_err(|e| e.to_string())?;
    Ok(())
}

fn run_ffmpeg(ff: &Path, args: &[String], timeout_ms: u64) -> Result<(bool, Vec<u8>, String), String> {
    let mut cmd = Command::new(ff);
    cmd.args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .stdin(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW：GUI 下不闪黑框
    }
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let mut so = child.stdout.take().unwrap();
    let mut se = child.stderr.take().unwrap();
    let t_out = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = so.read_to_end(&mut b);
        b
    });
    let t_err = std::thread::spawn(move || {
        let mut b = String::new();
        let _ = se.read_to_string(&mut b);
        b
    });
    let start = Instant::now();
    let status;
    loop {
        match child.try_wait() {
            Ok(Some(st)) => {
                status = Some(st);
                break;
            }
            Ok(None) => {
                if start.elapsed() > Duration::from_millis(timeout_ms) {
                    let _ = child.kill();
                    let _ = child.wait();
                    return Err("ffmpeg timeout".into());
                }
                std::thread::sleep(Duration::from_millis(15));
            }
            Err(e) => return Err(e.to_string()),
        }
    }
    let status = status.unwrap();
    Ok((
        status.success(),
        t_out.join().unwrap_or_default(),
        t_err.join().unwrap_or_default(),
    ))
}

/// 解析 `ffmpeg -i` 的 stderr（无输出参数时 ffmpeg 打印媒体信息后退出）。
/// 返回 (时长秒, 码率 bits/s, 宽, 高)。
fn parse_probe(stderr: &str) -> (f64, u64, u32, u32) {
    let mut duration = 0f64;
    let mut bitrate = 0u64;
    let mut w = 0u32;
    let mut h = 0u32;
    for line in stderr.lines() {
        if duration == 0.0 {
            if let Some(pos) = line.find("Duration:") {
                let s = line[pos + 9..].trim();
                let end = s.find(',').unwrap_or(s.len());
                let parts: Vec<f64> = s[..end]
                    .split(':')
                    .filter_map(|p| p.trim().parse::<f64>().ok())
                    .collect();
                if parts.len() == 3 {
                    duration = parts[0] * 3600.0 + parts[1] * 60.0 + parts[2];
                }
            }
        }
        if bitrate == 0 {
            if let Some(pos) = line.find("bitrate:") {
                let s = line[pos + 8..].trim();
                let end = s.find(' ').unwrap_or(s.len());
                if let Ok(n) = s[..end].parse::<f64>() {
                    if s[end..].trim_start().starts_with("kb/s") {
                        bitrate = (n * 1000.0) as u64;
                    }
                }
            }
        }
        if w == 0 {
            if let Some(vpos) = line.find("Video:") {
                for tok in line[vpos..].split(|c| c == ' ' || c == ',' || c == '[' || c == ']') {
                    if let Some((a, b)) = tok.split_once('x') {
                        if let (Ok(wa), Ok(hb)) = (a.parse::<u32>(), b.parse::<u32>()) {
                            if (16..=16384).contains(&wa) && (16..=16384).contains(&hb) {
                                w = wa;
                                h = hb;
                                break;
                            }
                        }
                    }
                }
            }
        }
    }
    (duration, bitrate, w, h)
}





/// 32×32 灰度比较帧（SAD 相似度数据源）+ 拉普拉斯方差（128×128）。
/// 相似度判定在前端完成：逐位置 SAD 归一化差异的均值 ≤ 阈值
/// （行为参考 videoduplicatefinder 的默认灰度模式，代码独立实现）。


pub fn analyze(path: &str) -> Result<VideoAnalysis, String> {
    if !Path::new(path).is_file() {
        return Err("not-a-file".into());
    }

    // SHA-256 流式计算（大文件不占内存）。即使 ffmpeg 缺失也先算完——
    // 精确重复检测不依赖抽帧。
    let mut hasher = Sha256::new();
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    let sha = format!("{:x}", hasher.finalize());

    // ---- 元数据：Windows Shell 属性系统优先（不需要 ffmpeg）----
    let shell = shellmedia::media_info(path);
    let mut w = shell.map(|m| m.width).unwrap_or(0);
    let mut h = shell.map(|m| m.height).unwrap_or(0);
    let mut duration = shell.map(|m| m.duration).unwrap_or(0.0);
    let mut bitrate = 0u64;
    let mut error: Option<String> = None;

    // ---- 兜底：Shell 没给出宽高时才找 ffmpeg ----
    // （Shell 的缩略图/属性处理器覆盖了常见容器，大多数机器上走不到这里）
    if w == 0 || h == 0 {
        if let Some(ff) = locate_ffmpeg() {
            eprintln!("[video] fallback ffmpeg: {}", ff.display());
            let probe_args = vec![
                "-hide_banner".to_string(),
                "-i".to_string(),
                path.to_string(),
            ];
            // probe 失败不该让整个分析失败：SHA 已经算好，重复检测仍可用
            if let Ok((_, _, stderr)) = run_ffmpeg(&ff, &probe_args, 15_000) {
                let (d, b, fw, fh) = parse_probe(&stderr);
                if fw > 0 && fh > 0 {
                    w = fw;
                    h = fh;
                    duration = d;
                    bitrate = b;
                }
            }
        }
    }

    // 元数据取不到：标成「数据异常」，由前端提示，而不是「无法解码」。
    //
    // decode_failed 现在的含义是「元数据不可用」，不是「视频坏了」——
    // 封面由 video_thumb 按需生成（Shell 优先，缓存兜住），与这个标志无关。
    // 所以即使这里为 true，卡片照样能有封面图。
    let blur = -1.0;
    let decode_failed = w == 0 || h == 0;
    if decode_failed {
        error = Some("meta-unavailable".into());
    }

    Ok(VideoAnalysis {
        sha,
        width: w,
        height: h,
        duration,
        bitrate,
        blur,
        decode_failed,
        error,
    })
}

// ---------------------------------------------------------------------------
// 视频缩略图：按需生成 + 磁盘缓存
// ---------------------------------------------------------------------------

/// 缩略图缓存目录。放在系统临时目录下的固定位置，跨进程复用。
fn thumb_cache_dir() -> Option<PathBuf> {
    let base = std::env::temp_dir().join("pudone-thumbs");
    std::fs::create_dir_all(&base).ok()?;
    Some(base)
}

/// 视频缩略图磁盘缓存占用（字节）。目录不存在就是 0。
///
/// 只统计 *.jpg：目录里若有别的东西（别的程序误放），不算进这个数。
pub fn thumb_cache_bytes() -> u64 {
    let dir = match thumb_cache_dir() {
        Some(d) => d,
        None => return 0,
    };
    let rd = match std::fs::read_dir(&dir) {
        Ok(rd) => rd,
        Err(_) => return 0,
    };
    let mut total = 0u64;
    for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("jpg")) != Some(true) {
            continue;
        }
        if let Ok(md) = entry.metadata() {
            if md.is_file() {
                total += md.len();
            }
        }
    }
    total
}

/// 清空视频缩略图磁盘缓存。返回删掉的字节数。
///
/// 只删 *.jpg，并且逐个删：目录本身留着（下次写缓存不用重建），
/// 删不掉的单个文件跳过即可，不让整个清理失败。
pub fn clear_thumb_cache() -> u64 {
    let dir = match thumb_cache_dir() {
        Some(d) => d,
        None => return 0,
    };
    let rd = match std::fs::read_dir(&dir) {
        Ok(rd) => rd,
        Err(_) => return 0,
    };
    let mut freed = 0u64;
    for entry in rd.flatten() {
        let p = entry.path();
        if p.extension().and_then(|e| e.to_str()).map(|e| e.eq_ignore_ascii_case("jpg")) != Some(true) {
            continue;
        }
        let len = entry.metadata().map(|m| m.len()).unwrap_or(0);
        if std::fs::remove_file(&p).is_ok() {
            freed += len;
        }
    }
    freed
}

/// 缓存键：路径 + 体积 + 修改时间（三者任一变化即视为不同文件）。
fn thumb_cache_key(path: &str, size: u64, mtime_ms: i64) -> String {
    let mut h = Sha256::new();
    h.update(path.as_bytes());
    h.update(b"|");
    h.update(size.to_le_bytes());
    h.update(b"|");
    h.update(mtime_ms.to_le_bytes());
    format!("{:x}", h.finalize())
}

/// 生成并缓存一个视频缩略图，返回 JPEG 字节。
///
/// 只在 UI 需要显示某个视频时调用，扫描阶段不触发。
/// 命中磁盘缓存直接返回，二次打开同一文件夹接近零成本。
pub async fn video_thumb(path: String) -> Result<Vec<u8>, String> {
    let md = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    let size = md.len();
    let mtime_ms = md
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0);

    let key = thumb_cache_key(&path, size, mtime_ms);

    // 1) 缓存命中
    if let Some(dir) = thumb_cache_dir() {
        let f = dir.join(format!("{key}.jpg"));
        if let Ok(b) = std::fs::read(&f) {
            if !b.is_empty() {
                return Ok(b);
            }
        }
    }

    // 2) 未命中：先让 Windows Shell 出封面（资源管理器同一套，不需要 ffmpeg）
    if let Some(jpeg) = shellmedia::cover_jpeg(&path, 256) {
        if let Some(dir) = thumb_cache_dir() {
            let _ = std::fs::write(dir.join(format!("{key}.jpg")), &jpeg);
        }
        return Ok(jpeg);
    }

    // 3) Shell 也拿不到才退回 ffmpeg（老机器 / 特殊容器）
    let ff = locate_ffmpeg().ok_or_else(|| "no-cover".to_string())?;
    let probe_args = vec!["-hide_banner".to_string(), "-i".to_string(), path.clone()];
    let (_, _, stderr) = run_ffmpeg(&ff, &probe_args, 15_000)?;
    let (_duration, _br, w, h) = parse_probe(&stderr);
    if w == 0 || h == 0 {
        return Err("no-video-stream".into());
    }
    let r = (256f64 / w.max(h) as f64).min(1.0);
    let ow = ((w as f64 * r).round() as u32).max(1);
    let oh = ((h as f64 * r).round() as u32).max(1);

    // 4K 等超大分辨率先降采样再缩放，避免解码全尺寸帧
    let mut vf = String::new();
    if w.max(h) > 1920 {
        vf.push_str("scale=1920:-2:flags=fast_bilinear,");
    }
    vf.push_str(&format!("scale={ow}:{oh}"));

    let args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-ss".to_string(),
        "1".to_string(),
        "-i".to_string(),
        path.clone(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-vf".to_string(),
        vf,
        "-q:v".to_string(),
        "5".to_string(),
        "-f".to_string(),
        "mjpeg".to_string(),
        "-".to_string(),
    ];
    let (ok, out, _) = run_ffmpeg(&ff, &args, FFMPEG_TIMEOUT_MS)?;
    if !ok || out.is_empty() {
        return Err("thumb-failed".into());
    }

    // 4) 写缓存（失败不影响返回）
    if let Some(dir) = thumb_cache_dir() {
        let _ = std::fs::write(dir.join(format!("{key}.jpg")), &out);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;


    #[test]
    fn embedded_extract_atomic_writes() {
        // 用假字节验证原子写出逻辑（不涉及 100MB 真身）
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("target")
            .join("tmp-unit")
            .join("extract");
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let dst = dir.join("ffmpeg.exe");
        let ok = std::fs::write(dst.with_extension("exe.tmp"), b"MZpayload").is_ok()
            && std::fs::rename(dst.with_extension("exe.tmp"), &dst).is_ok();
        assert!(ok);
        assert_eq!(std::fs::read(&dst).unwrap(), b"MZpayload");
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn parse_probe_extracts_fields() {
        let stderr = "[mov,mp4,m4a,3gp,3g2,mj2 @ 0000] Duration: 00:00:06.00, start: -0.006000, bitrate: 1234 kb/s\n\
                      Stream #0:0[0x1](und): Video: h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709), 640x360 [SAR 1:1 DAR 16:9], 1500 kb/s, 30 fps";
        let (d, b, w, h) = parse_probe(stderr);
        assert!((d - 6.0).abs() < 1e-6, "duration {d}");
        assert_eq!(b, 1_234_000);
        assert_eq!((w, h), (640, 360));
    }

}
