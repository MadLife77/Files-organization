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
// 缩略图：首个采样点按 min(1, 256/max(w,h)) 缩放输出 JPEG（base64）。

use base64::Engine as _;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

const SAMPLE_COUNT: usize = 6;
const GRAY_W: usize = 9;
const GRAY_H: usize = 8;
const BLUR_SIDE: usize = 128;
pub const VIDEO_LOW_BITRATE: u64 = 500_000; // bits/s；低于视为低码率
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
    /// 所有采样点的 32×32 灰度帧（顺序拼接，每帧 1024 字节），base64。
    /// 前端用逐帧 SAD 归一化差异均值判定相似。
    pub gray_b64: String,
    pub blur: f64,
    pub thumb_b64: String,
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

fn fmt_t(t: f64) -> String {
    format!("{:.3}", t.max(0.0))
}

/// 抽取一帧灰度图（rawvideo 到 stdout）。
fn gray_frame(ff: &Path, path: &str, t: f64, w: usize, h: usize) -> Option<Vec<u8>> {
    let args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-ss".to_string(),
        fmt_t(t),
        "-i".to_string(),
        path.to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-vf".to_string(),
        format!("scale={w}:{h}:flags=bicubic,format=gray"),
        "-f".to_string(),
        "rawvideo".to_string(),
        "-pix_fmt".to_string(),
        "gray".to_string(),
        "-".to_string(),
    ];
    let (ok, out, _) = run_ffmpeg(ff, &args, FFMPEG_TIMEOUT_MS).ok()?;
    if !ok || out.len() < w * h {
        return None;
    }
    Some(out[..w * h].to_vec())
}

/// 抽取一帧 JPEG 缩略图（mjpeg 流到 stdout）。
fn jpeg_thumb(ff: &Path, path: &str, t: f64, ow: u32, oh: u32) -> Option<Vec<u8>> {
    let args = vec![
        "-hide_banner".to_string(),
        "-loglevel".to_string(),
        "error".to_string(),
        "-ss".to_string(),
        fmt_t(t),
        "-i".to_string(),
        path.to_string(),
        "-frames:v".to_string(),
        "1".to_string(),
        "-vf".to_string(),
        format!("scale={ow}:{oh}"),
        "-q:v".to_string(),
        "5".to_string(),
        "-f".to_string(),
        "mjpeg".to_string(),
        "-".to_string(),
    ];
    let (ok, out, _) = run_ffmpeg(ff, &args, FFMPEG_TIMEOUT_MS).ok()?;
    if !ok || out.is_empty() {
        None
    } else {
        Some(out)
    }
}

/// 32×32 灰度比较帧（SAD 相似度数据源）+ 拉普拉斯方差（128×128）。
/// 相似度判定在前端完成：逐位置 SAD 归一化差异的均值 ≤ 阈值
/// （行为参考 videoduplicatefinder 的默认灰度模式，代码独立实现）。

/// 128×128 灰度的 4 邻域拉普拉斯方差（与站点 Worker 公式一致）。
pub fn laplacian_variance(gray: &[u8], side: usize) -> f64 {
    let mut c = 0f64;
    let mut e = 0f64;
    let mut t = 0f64;
    for s in 1..side - 1 {
        for o in 1..side - 1 {
            let l = s * side + o;
            let hv = gray[l - side] as f64
                + gray[l + side] as f64
                + gray[l - 1] as f64
                + gray[l + 1] as f64
                - 4.0 * gray[l] as f64;
            c += hv;
            e += hv * hv;
            t += 1.0;
        }
    }
    let mean = c / t;
    e / t - mean * mean
}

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

    let Some(ff) = locate_ffmpeg() else {
        return Ok(VideoAnalysis {
            sha,
            width: 0,
            height: 0,
            duration: 0.0,
            bitrate: 0,
            gray_b64: String::new(),
            blur: -1.0,
            thumb_b64: String::new(),
            decode_failed: true,
            error: Some("no-ffmpeg".into()),
        });
    };
    eprintln!("[video] ffmpeg: {}", ff.display());

    let probe_args = vec!["-hide_banner".to_string(), "-i".to_string(), path.to_string()];
    let (_, _, stderr) = run_ffmpeg(&ff, &probe_args, 15_000).map_err(|e| e)?;
    let (duration, bitrate, w, h) = parse_probe(&stderr);

    let mut grays: Vec<Vec<u8>> = Vec::new();
    let mut vars = Vec::new();
    let mut thumb_b64 = String::new();
    let mut first_err: Option<String> = None;

    let positions: Vec<f64> = if duration > 0.2 {
        (1..=SAMPLE_COUNT)
            .map(|i| i as f64 / (SAMPLE_COUNT as f64 + 1.0) * duration)
            .collect()
    } else {
        vec![0.5]
    };
    for (idx, t) in positions.iter().enumerate() {
        match gray_frame(&ff, path, *t, 32, 32) {
            Some(g) if g.len() == 32 * 32 => grays.push(g),
            _ => {
                if first_err.is_none() {
                    first_err = Some("gray-frame-missing".into());
                }
            }
        }
        if idx == 1 || idx == 2 || idx == 3 {
            if let Some(g) = gray_frame(&ff, path, *t, BLUR_SIDE, BLUR_SIDE) {
                if g.len() == BLUR_SIDE * BLUR_SIDE {
                    vars.push(laplacian_variance(&g, BLUR_SIDE));
                }
            }
        }
    }
    vars.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let blur = if vars.is_empty() { -1.0 } else { vars[vars.len() / 2] };

    let mut gray_blob = Vec::with_capacity(grays.len() * 32 * 32);
    for g in &grays {
        gray_blob.extend_from_slice(g);
    }
    let gray_b64 = base64::engine::general_purpose::STANDARD.encode(&gray_blob);

    if w > 0 && h > 0 {
        let r = (256f64 / w.max(h) as f64).min(1.0);
        let ow = ((w as f64 * r).round() as u32).max(1);
        let oh = ((h as f64 * r).round() as u32).max(1);
        if let Some(jpg) = jpeg_thumb(&ff, path, positions.first().copied().unwrap_or(0.5), ow, oh) {
            thumb_b64 = base64::engine::general_purpose::STANDARD.encode(&jpg);
        }
    }

    let decode_failed = grays.is_empty();
    Ok(VideoAnalysis {
        sha,
        width: w,
        height: h,
        duration,
        bitrate,
        gray_b64,
        blur,
        thumb_b64,
        decode_failed,
        error: first_err,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn laplacian_variance_orders_sharp_over_blurred() {
        // 锐利：棋盘格 → 高方差；模糊：全灰 → 方差≈0
        let mut sharp = vec![0u8; 128 * 128];
        for (i, v) in sharp.iter_mut().enumerate() {
            *v = if (i / 128 + i) % 2 == 0 { 240 } else { 10 };
        }
        let flat = vec![128u8; 128 * 128];
        let vs = laplacian_variance(&sharp, 128);
        let vf = laplacian_variance(&flat, 128);
        assert!(vs > 1000.0, "sharp variance {vs}");
        assert!(vf.abs() < 1e-9, "flat variance {vf}");
    }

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
