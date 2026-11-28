/*
 * 开发/验证服务器 — 在没有 Tauri 的环境下完整验证前端镜像 + bridge.js。
 * 1. 静态托管 ../frontend（与 Tauri 的资源服务行为一致：目录路径回退 index.html）
 * 2. POST /__pudapi/<cmd> 实现 bridge.js 依赖的全部命令（与 src-tauri Rust 侧一一对应）
 * 用法: node server.js [测试照片目录] [端口]
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const FRONTEND = path.resolve(__dirname, '..', 'frontend');
const TESTDIR = path.resolve(process.argv[2] || path.join(__dirname, 'testphotos'));
const PORT = Number(process.argv[3] || 8377);

const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

function statEntry(p) {
  const st = fs.statSync(p);
  return { size: st.size, mtime: Math.round(st.mtimeMs) };
}

function readRange(p, offset, length) {
  const fd = fs.openSync(p, 'r');
  try {
    const buf = Buffer.alloc(length);
    const n = fs.readSync(fd, buf, 0, length, offset);
    return buf.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

// ---- 视频分析（与 src-tauri/src/video.rs 同一行为，用于无 Tauri 的浏览器迭代） ----
function locateFfmpeg() {
  if (process.env.FFMPEG_PATH && fs.existsSync(process.env.FFMPEG_PATH)) return process.env.FFMPEG_PATH;
  return null;
}
function runFfmpeg(ff, args, timeoutMs = 30000) {
  const r = spawnSync(ff, args, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, windowsHide: true });
  return { ok: r.status === 0, out: r.stdout || Buffer.alloc(0), err: (r.stderr || '').toString() };
}
function parseProbe(stderr) {
  let duration = 0, bitrate = 0, w = 0, h = 0;
  for (const line of stderr.split(/\r?\n/)) {
    const di = line.indexOf('Duration:');
    if (di >= 0 && duration === 0) {
      const ts = line.slice(di + 9).split(',')[0].trim();
      const parts = ts.split(':').map(Number);
      if (parts.length === 3 && parts.every(Number.isFinite)) duration = parts[0] * 3600 + parts[1] * 60 + parts[2];
    }
    const bi = line.indexOf('bitrate:');
    if (bi >= 0 && bitrate === 0) {
      const seg = line.slice(bi + 8).trim();
      const n = parseFloat(seg);
      if (Number.isFinite(n) && seg.includes('kb/s')) bitrate = Math.round(n * 1000);
    }
    if (w === 0) {
      const vi = line.indexOf('Video:');
      if (vi >= 0) {
        for (const tok of line.slice(vi).split(/[\s,\[\]]+/)) {
          const m = tok.match(/^(\d{2,5})x(\d{2,5})$/);
          if (m && +m[1] >= 16 && +m[2] >= 16) { w = +m[1]; h = +m[2]; break; }
        }
      }
    }
  }
  return { duration, bitrate, w, h };
}
function dhashHex_unused(g) {
  let out = '';
  for (let c = 0; c < 8; c++) {
    let e = 0;
    for (let t = 0; t < 8; t++) e = (e << 1) | (g[c * 9 + t] > g[c * 9 + t + 1] ? 1 : 0);
    out += e.toString(16).padStart(2, '0');
  }
  return out;
}
function poolGray(src, sw, sh, dw, dh) {
  const acc = new Array(dw * dh).fill(0);
  const cnt = new Array(dw * dh).fill(0);
  for (let sy = 0; sy < sh; sy++) {
    const dy = (sy * dh / sh) | 0;
    for (let sx = 0; sx < sw; sx++) {
      const dx = (sx * dw / sw) | 0;
      acc[dy * dw + dx] += src[sy * sw + sx];
      cnt[dy * dw + dx]++;
    }
  }
  return acc.map((a, i) => a / cnt[i]);
}
function laplacianVariance(gray, side) {
  let c = 0, e = 0, t = 0;
  for (let s = 1; s < side - 1; s++) for (let o = 1; o < side - 1; o++) {
    const l = s * side + o;
    const hv = gray[l - side] + gray[l + side] + gray[l - 1] + gray[l + 1] - 4 * gray[l];
    c += hv; e += hv * hv; t++;
  }
  return e / t - (c / t) * (c / t);
}
function analyzeVideoNode(p) {
  const ff = locateFfmpeg();
  if (!ff) return { decode_failed: true, error: 'no-ffmpeg' };
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) return { decode_failed: true, error: 'not-a-file' };
  // SHA-256 流式
  const hasher = crypto.createHash('sha256');
  hasher.update(fs.readFileSync(abs));
  const sha = hasher.digest('hex');
  const probe = runFfmpeg(ff, ['-hide_banner', '-i', abs], 15000);
  const { duration, bitrate, w, h } = parseProbe(probe.err);
  const N = 6;
  const positions = duration > 0.2
    ? Array.from({ length: N }, (_, i) => ((i + 1) / (N + 1)) * duration)
    : [0.5];
  const grays = [], vars = [];
  let firstErr = null;
  positions.forEach((t, idx) => {
    const ts = t.toFixed(3);
    const g1 = runFfmpeg(ff, ['-hide_banner', '-loglevel', 'error', '-ss', ts, '-i', abs, '-frames:v', '1', '-vf', 'scale=32:32:flags=bicubic,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    if (g1.ok && g1.out.length >= 32 * 32) grays.push(g1.out.subarray(0, 1024)); else if (!firstErr) firstErr = 'gray-frame-missing';
    if (idx === 1 || idx === 2 || idx === 3) {
      const g2 = runFfmpeg(ff, ['-hide_banner', '-loglevel', 'error', '-ss', ts, '-i', abs, '-frames:v', '1', '-vf', 'scale=128:128:flags=bicubic,format=gray', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
      if (g2.ok && g2.out.length >= 128 * 128) vars.push(laplacianVariance(g2.out, 128));
    }
  });
  vars.sort((a, b) => a - b);
  const blur = vars.length ? vars[vars.length >> 1] : -1;
  let thumb_b64 = '';
  if (w > 0 && h > 0) {
    const r = Math.min(1, 256 / Math.max(w, h));
    const ow = Math.max(1, Math.round(w * r)), oh = Math.max(1, Math.round(h * r));
    const jt = runFfmpeg(ff, ['-hide_banner', '-loglevel', 'error', '-ss', (positions[0] || 0).toFixed(3), '-i', abs, '-frames:v', '1', '-vf', `scale=${ow}:${oh}`, '-q:v', '5', '-f', 'mjpeg', '-']);
    if (jt.ok && jt.out.length) thumb_b64 = jt.out.toString('base64');
  }
  let grayBuf = Buffer.concat(grays.map(g => Buffer.from(g)));
  const gray_b64 = grayBuf.toString('base64');
  return { sha, width: w, height: h, duration, bitrate, gray_b64, blur, thumb_b64, decode_failed: grays.length === 0, error: firstErr };
}

const commands = {
  pick_directory() {
    return { path: TESTDIR, name: path.basename(TESTDIR) };
  },
  list_dir({ path: dir }) {
    const out = [];
    for (const de of fs.readdirSync(dir, { withFileTypes: true })) {
      if (de.isDirectory()) {
        out.push({ name: de.name, kind: 'directory' });
      } else if (de.isFile()) {
        let size = 0, mtime = 0;
        try {
          const st = statEntry(path.join(dir, de.name));
          size = st.size; mtime = st.mtime;
        } catch (e) { /* 文件消失则按 0 处理 */ }
        out.push({ name: de.name, kind: 'file', size, mtime });
      }
    }
    return out;
  },
  stat_file({ path: p }) {
    try { return statEntry(p); } catch (e) { return null; }
  },
  dir_exists({ path: p }) {
    try { return fs.statSync(p).isDirectory(); } catch (e) { return false; }
  },
  read_file({ path: p }) {
    return fs.readFileSync(p);
  },
  read_file_range({ path: p, offset, length }) {
    return readRange(p, offset, length);
  },
  write_file({ path: p, data }) {
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, Buffer.from(data, 'base64'));
    return { ok: true };
  },
  truncate_file({ path: p }) {
    fs.writeFileSync(p, Buffer.alloc(0));
    return { ok: true };
  },
  copy_file({ src, dst }) {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    return { ok: true };
  },
  move_file({ src, dstDir, name }) {
    fs.mkdirSync(dstDir, { recursive: true });
    fs.renameSync(src, path.join(dstDir, name));
    return { ok: true };
  },
  delete_entry({ path: p, recursive }) {
    if (recursive) fs.rmSync(p, { recursive: true, force: true });
    else fs.rmSync(p, { force: true });
    return { ok: true };
  },
  ensure_dir({ path: p }) {
    fs.mkdirSync(p, { recursive: true });
    return { ok: true };
  },
  analyze_video({ path: p }) {
    return analyzeVideoNode(p);
  },
  open_with_default({ path: p }) {
    log('open_with_default（开发模式仅记录）:', p);
    return { ok: true };
  }
};

const MIME = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain; charset=utf-8'
};

function serveStatic(req, res) {
  let urlPath = decodeURIComponent(req.url.split('?')[0]);
  if (urlPath.endsWith('/')) urlPath = urlPath.slice(0, -1);
  const candidates = [];
  if (urlPath === '/' || urlPath === '') {
    candidates.push('index.html');
  } else {
    const rel = urlPath.replace(/^\/+/, '');
    candidates.push(rel);
    if (!path.extname(rel)) {
      candidates.push(rel + '/index.html', rel + '.html');
    }
  }
  for (const rel of candidates) {
    const file = path.join(FRONTEND, rel);
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      const buf = fs.readFileSync(file);
      res.writeHead(200, {
        'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'content-length': buf.length,
        'cache-control': 'no-store'
      });
      res.end(buf);
      log('200', req.method, req.url);
      return;
    }
  }
  // SPA 回退：非资产路径一律给 index.html（与 pudone.com 服务器的 SPA 行为一致）
  if (!path.extname(urlPath) && !urlPath.startsWith('/assets/')) {
    const buf = fs.readFileSync(path.join(FRONTEND, 'index.html'));
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(buf);
    log('200-spa', req.method, req.url);
    return;
  }
  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('not found');
  log('404', req.method, req.url);
}

const server = http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/__pudapi/')) {
    const cmd = req.url.slice('/__pudapi/'.length).split('?')[0];
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      let args = {};
      try { args = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; } catch (e) {}
      const fn = commands[cmd];
      if (!fn) {
        res.writeHead(404, { 'content-type': 'text/plain' });
        res.end('unknown command: ' + cmd);
        log('404-cmd', cmd);
        return;
      }
      try {
        const result = fn(args);
        if (Buffer.isBuffer(result)) {
          res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': result.length });
          res.end(result);
        } else {
          const body = JSON.stringify(result === undefined ? null : result);
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(body);
        }
        log('api', cmd);
      } catch (e) {
        res.writeHead(500, { 'content-type': 'text/plain' });
        res.end(String(e && e.message || e));
        log('api-ERR', cmd, String(e && e.message || e));
      }
    });
    return;
  }
  serveStatic(req, res);
});

server.listen(PORT, '127.0.0.1', () => {
  log(`dev server on http://127.0.0.1:${PORT}  frontend=${FRONTEND}  testdir=${TESTDIR}`);
});
