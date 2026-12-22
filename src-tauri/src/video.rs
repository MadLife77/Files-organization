// 视频分析管线（视频四视图的数据源）
// ------------------------------------------------------------------
// 全部能力来自 Windows Shell，不依赖任何外部解码器/可执行文件：
//   - 宽 / 高 / 时长  → IPropertyStore（shellmedia::media_info）
//   - 封面 JPEG       → IShellItemImageFactory + GDI+（shellmedia::cover_jpeg）
//   - 精确重复检测    → Rust 内流式 SHA-256
//
// 早期版本用内嵌的便携 ffmpeg 抽帧做这些事（exe 因此有 114 MB）。
// 实测 Shell 的缩略图/属性处理器已覆盖 mp4/mkv/mov/webm 等常见容器，
// 且资源管理器能显示封面的文件本程序也能拿到，于是 ffmpeg 被整体移除
// （exe 从 114 MB 降到 8.7 MB）。行为差异只有一个：
//   blur 恒为 -1.0（「未计算」），视频不再参与「模糊」筛选。
// 其余字段（sha/宽/高/时长/decode_failed）语义不变。

use crate::shellmedia;
use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::Read;
use std::path::PathBuf;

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

/// `need_sha = false`：调用方按「同类型 + 同体积」已确认该文件不可能有字节重复项，
/// 跳过整文件 SHA-256（返回空串表示未计算）。元数据/封面仍按原逻辑读取。
pub fn analyze_with(path: &str, need_sha: bool) -> Result<VideoAnalysis, String> {
    if !std::path::Path::new(path).is_file() {
        return Err("not-a-file".into());
    }

    // 仍打开一次文件以保持原有「不可读即报错」的语义。
    let mut f = std::fs::File::open(path).map_err(|e| e.to_string())?;

    // SHA-256 流式计算（大文件不占内存）。精确重复检测不依赖任何解码器。
    let sha = if need_sha {
        let mut hasher = Sha256::new();
        let mut buf = vec![0u8; 1 << 20];
        loop {
            let n = f.read(&mut buf).map_err(|e| e.to_string())?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        format!("{:x}", hasher.finalize())
    } else {
        String::new()
    };

    // 元数据全部来自 Windows Shell 属性系统。
    let shell = shellmedia::media_info(path);
    let w = shell.map(|m| m.width).unwrap_or(0);
    let h = shell.map(|m| m.height).unwrap_or(0);
    let duration = shell.map(|m| m.duration).unwrap_or(0.0);

    // 元数据取不到：标成「数据异常」，由前端提示，而不是「无法解码」。
    // decode_failed 现在的含义是「元数据不可用」，不是「视频坏了」——
    // 封面由 video_thumb 按需生成（Shell + 缓存），与这个标志无关，
    // 所以即使这里为 true，卡片照样能有封面图。
    let decode_failed = w == 0 || h == 0;
    let error = if decode_failed {
        Some("meta-unavailable".into())
    } else {
        None
    };

    Ok(VideoAnalysis {
        sha,
        width: w,
        height: h,
        duration,
        bitrate: 0,
        // 视频清晰度不再计算（原先靠 ffmpeg 抽帧算拉普拉斯方差）。
        // -1.0 = 未计算，前端据此不把视频纳入「模糊」筛选。
        blur: -1.0,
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
pub fn video_thumb(path: String) -> Result<Vec<u8>, String> {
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

    // 2) 未命中：Windows Shell 出封面（资源管理器同一套）
    if let Some(jpeg) = shellmedia::cover_jpeg(&path, 256) {
        if let Some(dir) = thumb_cache_dir() {
            let _ = std::fs::write(dir.join(format!("{key}.jpg")), &jpeg);
        }
        return Ok(jpeg);
    }

    // 3) Shell 也拿不到（资源管理器同样显示不出封面）→ 前端用占位图
    Err("no-cover".into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn thumb_cache_key_varies_with_inputs() {
        // 路径/体积/时间任一变化，键都必须变，否则会读到别人的封面。
        let a = thumb_cache_key("C:\\v\\a.mp4", 100, 1000);
        let b = thumb_cache_key("C:\\v\\a.mp4", 101, 1000);
        let c = thumb_cache_key("C:\\v\\a.mp4", 100, 1001);
        let d = thumb_cache_key("C:\\v\\b.mp4", 100, 1000);
        assert_eq!(a.len(), 64);
        assert_ne!(a, b);
        assert_ne!(a, c);
        assert_ne!(a, d);
        assert_eq!(a, thumb_cache_key("C:\\v\\a.mp4", 100, 1000));
    }

    #[test]
    fn analyze_missing_file_errors() {
        assert!(analyze_with("C:\\definitely\\not\\here\\nope.mp4", true).is_err());
    }

    #[test]
    fn analyze_without_sha_skips_full_hash() {
        let p = std::env::temp_dir().join(format!("pud-skip-sha-{}.bin", std::process::id()));
        std::fs::write(&p, b"not a real video").unwrap();
        let path = p.to_string_lossy().into_owned();
        let a = analyze_with(&path, false).expect("existing file should analyze");
        assert_eq!(a.sha, "");
        assert_eq!(a.blur, -1.0);
        assert_eq!(a.bitrate, 0);
        let b = analyze_with(&path, true).expect("with hash should analyze");
        assert_eq!(b.sha.len(), 64);
        let _ = std::fs::remove_file(&p);
    }
}
