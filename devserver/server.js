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
// 不依赖 ffmpeg：宽高/时长取自 Windows Shell 属性（PowerShell 读
// System.Video.FrameWidth/FrameHeight/Duration），封面同理由 Shell 缩略图。
// 浏览器里跑 devserver 时没有 Rust，所以这里用 PowerShell 走同一套 Shell API。
function shJson(script) {
  const r = spawnSync('powershell.exe', ['-NoProfile','-NonInteractive','-Command',script], {
    timeout: 20000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (r.status !== 0 || !r.stdout) return null;
  try { return JSON.parse(r.stdout.toString().trim()); } catch (e) { return null; }
}
function shellMediaInfo(abs) {
  const q = abs.replace(/'/g, "''");
  const out = shJson(
    "$p=" + "'" + q + "';" +
    "$s=New-Object -ComObject Shell.Application;" +
    "$f=$s.Namespace((Split-Path $p));" +
    "$i=$f.ParseName((Split-Path $p -Leaf));" +
    "function G($n){for($k=0;$k -lt 320;$k++){if($f.GetDetailsOf($null,$k) -eq $n){return $f.GetDetailsOf($i,$k)}}return ''}" +
    "$w=G('Frame width');$h=G('Frame height');$d=G('Length');" +
    "[pscustomobject]@{w=$w;h=$h;d=$d}|ConvertTo-Json -Compress"
  );
  if (!out) return null;
  const num = (v) => { const m = String(v || '').match(/(\d+)/); return m ? +m[1] : 0; };
  // Length 形如 "00:00:03"，也可能带中文单位；抓第一段数字串即可
  let dur = 0;
  const t = String(out.d || '').match(/(\d+):(\d+):(\d+)/);
  if (t) dur = +t[1] * 3600 + +t[2] * 60 + +t[3];
  return { w: num(out.w), h: num(out.h), duration: dur };
}
function analyzeVideoNode(p, needSha) {
  const abs = path.resolve(p);
  if (!fs.existsSync(abs)) return { decode_failed: true, error: 'not-a-file' };
  let sha = '';
  if (needSha !== false) {
    const hasher = crypto.createHash('sha256');
    hasher.update(fs.readFileSync(abs));
    sha = hasher.digest('hex');
  }
  const mi = shellMediaInfo(abs) || { w: 0, h: 0, duration: 0 };
  const decode_failed = !(mi.w > 0 && mi.h > 0);
  return {
    sha, width: mi.w, height: mi.h, duration: mi.duration, bitrate: 0,
    blur: -1, decode_failed,
    error: decode_failed ? 'meta-unavailable' : null,
  };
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
  // 浏览器调试用的镜像：Node 没有回收站 API，这里就是永久删除。
  // 桌面版走 Rust 的 SHFileOperationW，文件会进系统回收站。
  delete_entry({ path: p, recursive }) {
    if (recursive) fs.rmSync(p, { recursive: true, force: true });
    else fs.rmSync(p, { force: true });
    return { ok: true };
  },
  ensure_dir({ path: p }) {
    fs.mkdirSync(p, { recursive: true });
    return { ok: true };
  },
  analyze_video({ path: p, needSha }) {
    return analyzeVideoNode(p, needSha);
  },
  // 封面：真机由 Rust 侧 shellmedia::cover_jpeg（Windows Shell）出图。
  // devserver 只用于浏览器里迭代界面，没有 Shell 缩略图通路，
  // 返回空让前端显示占位图——不影响界面验证，也不引入 ffmpeg。
  video_thumb() {
    return Buffer.alloc(0);
  },
  open_with_default({ path: p }) {
    log('open_with_default（开发模式仅记录）:', p);
    return { ok: true };
  },
  // 真机由 Rust 建镜像目录并按视图顺序打开/复用查看器窗口。
  // devserver 只验证界面，没有窗口控制能力，仅记录调用。
  open_in_view({ path: p, order }) {
    log('open_in_view（开发模式仅记录）:', p, 'order=' + (order ? order.length : 0));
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
