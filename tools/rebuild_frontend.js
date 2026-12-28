#!/usr/bin/env node
/*
 * rebuild_frontend.js — 重建 frontend/（可复现、可校验、可离线）
 * ---------------------------------------------------------------------------
 * 为什么需要这个脚本：
 *   frontend/ 里除 bridge.js 与 index.html 的少量改动外，其余都是 pudone.com 的
 *   版权资源（HTML/CSS/JS/Worker/图标）。这些不随本仓库分发，因此 git clone 得到
 *   的是「骨架 + 本脚本」。脚本负责把 frontend/ 重建出来。
 *
 * ## 三条路径（按优先级自动选择）
 *
 *   ① --cache / 自动：tools/upstream-cache/ 下有归档 → 完全离线还原，不碰网络。
 *      这是「上游改版 / 断网 / 上游下线」时的保证路径。
 *
 *   ② 网络 + 严格比对：抓取上游，并逐文件比对 tools/upstream-pin.json 记录的
 *      大小与 SHA-256。全部一致才继续；**任何不符立即中止并给出明确诊断**，
 *      绝不拿未知版本的字节去打补丁（那会产出半套改动，比失败更糟）。
 *
 *   ③ --rebuilt-cache-only：连原始分片归档都没有，但有 rebuilt 归档 → 直接
 *      还原打好的 frontend/，跳过补丁阶段。
 *
 * 用法：
 *   node tools/rebuild_frontend.js              # 自动：缓存优先，否则联网
 *   node tools/rebuild_frontend.js --offline    # 强制离线（无归档则失败）
 *   node tools/rebuild_frontend.js --no-cache   # 强制联网抓取（忽略缓存）
 *   node tools/rebuild_frontend.js --skip-fetch # 复用现有 frontend/，只重打补丁
 *
 * 前置：Node.js >= 18（内置 fetch）
 * 退出码：0 成功且指纹匹配；1 失败（并打印可操作的诊断）
 *
 * 注意：补丁脚本在本进程内 require 执行（不 spawn 子进程），
 *      以免在禁止创建子进程的沙箱环境中失败。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { httpGet } = require('./http_get.js');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ASSETS = path.join(FRONTEND, 'assets');
const TOOLS = path.join(ROOT, 'tools');
const CACHE = path.join(TOOLS, 'upstream-cache');
const PIN_FILE = path.join(TOOLS, 'upstream-pin.json');

const RAW_ARCHIVE = path.join(CACHE, 'raw.tar.gz');
const REBUILT_ARCHIVE = path.join(CACHE, 'rebuilt.tar.gz');

/*
 * 上游原始分片（未打补丁）的暂存目录，位于 frontend/ 之外。
 * 不能放在 frontend/assets/ 里——Tauri 会把 frontend/ 整个目录嵌进 exe，
 * 那些副本会白白让 exe 变大，且 .upstream 后缀会被当成待发布资源。
 */
const RAW_DIR = path.join(CACHE, 'raw');

/*
 * 完整上游快照（分片 + 静态 + 未注入 HTML），镜像 frontend/ 的目录结构。
 * cache_frontend.js 直接拿它打包成 raw.tar.gz，供离线重建使用。
 */
const RAW_SNAPSHOT = path.join(CACHE, 'snapshot');

const PIN = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));
const BASE = PIN.upstreamBase || 'https://pudone.com';

// 补丁链（顺序敏感，与 BUILD.md 记录一致）
const PHASE_A_ENTRY = 'patch_entry_final.js';
const PHASE_B = [
  'patch_frontend.js',
  'patch_followup.js',
  'patch_followup2.js',
  'patch_round5.js',
  'patch_round6.js',
  'patch_round10a.js',
];

// 打完全部补丁后主分片应有的 SHA-256
// 注：index-Rt5cYZTs.js 因 patch_trash（目录改名）/ patch_timeline（时间轴含视频）/
//     patch_remove_vsim（移除相似视频）/ patch_remove_vblur（移除视频模糊）/
//     patch_remove_backup（移除备份管理 + 详情缩略图 + 重复视频组入口）/
//     patch_scan_perf（SHA 体积预筛 + 单次读盘 EXIF + 缓存批量落盘）/
//     patch_blur_groups（标签分组）/ patch_group_pill（分组标题胶囊样式）/
//     patch_expand_collapse（展开/关闭所有按钮）而变化。
//     index-CfLTES7r.js 与 photo-organizer-DfUVYpOH.js 因同一条补丁改宣传文案而变化。
//     worker-7Giz_yFW.js 随 patch_scan_perf 的 needSha 开关而变化。
const EXPECTED_SHA = {
  'index-CfLTES7r.js': 'f92e5033113721a45fca62e4d22cd1e03dd11fdbbc200280e27b941ab7ad095d',
  'index-Rt5cYZTs.js': '2d6221b81f8133b9885827d7deb04a084bf4cc5ed3e5b0b79a3425e7a27b7576',
  'ToolPageWrapper-9hNFy47P.js': '899a35d84136491add599f67e76fcc35376857d0d2a622e42c93eea36c3d5ebf',
  'photo-organizer-DfUVYpOH.js': '97fcac04fcd71f0dd9a3cbd9c0e45466a4a80a6dfb2a43cd0665d86cb09559fb',
  'worker-7Giz_yFW.js': 'b24e8e983c91ba5eed42ec6a09474a5190a53f946e4a178b191079bdb8b4c264',
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const log = (m) => console.log(m);
const warn = (m) => console.warn(m);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const sha256File = (f) => sha256(fs.readFileSync(f));

const FLAGS = {
  offline: process.argv.includes('--offline'),
  noCache: process.argv.includes('--no-cache'),
  skipFetch: process.argv.includes('--skip-fetch'),
  rebuiltCacheOnly: process.argv.includes('--rebuilt-cache-only'),
};

// ---------------------------------------------------------------------------
// 归档读取：支持 .tar.gz（系统 tar 生成）与 .tar（纯 Node 兜底）
// ---------------------------------------------------------------------------

/*
 * 用系统 tar 解包到 dir。Windows 10+ 自带 C:\Windows\System32\tar.exe。
 * 失败则返回 false，由调用方决定是否降级。
 */
function untarWithSystemTar(archive, dir) {
  try {
    execFileSync('tar', ['-xzf', archive, '-C', dir], { stdio: 'ignore' });
    return true;
  } catch {
    try {
      execFileSync('tar', ['-xf', archive, '-C', dir], { stdio: 'ignore' });
      return true;
    } catch {
      return false;
    }
  }
}

/* 纯 Node 解 .tar（未压缩），作为系统 tar 缺失时的兜底。 */
function untarPureNode(buf, dir) {
  let off = 0;
  while (off + 512 <= buf.length) {
    const hdr = buf.subarray(off, off + 512);
    if (hdr.every((b) => b === 0)) break;
    const name = hdr.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const sizeStr = hdr.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = parseInt(sizeStr, 8) || 0;
    off += 512;
    if (!name) { off += Math.ceil(size / 512) * 512; continue; }
    const data = buf.subarray(off, off + size);
    const target = path.join(dir, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    off += Math.ceil(size / 512) * 512;
  }
}

function extractArchive(archive, dir) {
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  if (archive.endsWith('.tar.gz')) {
    if (untarWithSystemTar(archive, dir)) return true;
    // 系统 tar 不可用：自己 gunzip 后按 tar 解析
    try {
      const raw = zlib.gunzipSync(fs.readFileSync(archive));
      untarPureNode(raw, dir);
      return true;
    } catch (e) {
      throw new Error(`无法解包 ${path.basename(archive)}：${e.message}`);
    }
  }
  untarPureNode(fs.readFileSync(archive), dir);
  return true;
}

/* 归档存在与否（.tar.gz 可能是 .tar 兜底名） */
function findArchive(base) {
  for (const cand of [base, base.replace(/\.gz$/, '')]) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

// ---------------------------------------------------------------------------
// 路径 ①/③：从归档还原
// ---------------------------------------------------------------------------

/*
 * 从 raw 归档还原**完整的上游快照**：分片 + 静态资源 + 未注入的原始 HTML。
 * 归档镜像 frontend/ 的目录结构，因此还原后可直接走「HTML 注入 + 打补丁」。
 * 返回 true 表示成功还原且全部与 pin 匹配。
 */
function restoreRawFromCache() {
  const archive = findArchive(RAW_ARCHIVE);
  if (!archive) return false;

  const tmp = path.join(CACHE, '_extract_raw');
  log(`   使用上游快照归档：${path.relative(ROOT, archive)}`);
  extractArchive(archive, tmp);

  let bad = [];

  // 1) 分片 → frontend/assets，同时留一份到 RAW_DIR（frontend/ 之外，供打补丁回溯）
  fs.mkdirSync(ASSETS, { recursive: true });
  fs.mkdirSync(RAW_DIR, { recursive: true });
  for (const [name, want] of Object.entries(PIN.assets)) {
    const src = path.join(tmp, 'assets', name);
    if (!fs.existsSync(src)) { bad.push(`assets/${name}: 归档中缺失`); continue; }
    const buf = fs.readFileSync(src);
    if (buf.length !== want.size || sha256(buf) !== want.sha256) {
      bad.push(`assets/${name}: 校验不符（归档 ${buf.length}B ≠ pin ${want.size}B）`);
      continue;
    }
    fs.writeFileSync(path.join(ASSETS, name), buf);
    fs.writeFileSync(path.join(RAW_DIR, name), buf);
  }

  // 2) 静态资源
  for (const [rel, want] of Object.entries(PIN.statics)) {
    const src = path.join(tmp, rel);
    if (!fs.existsSync(src)) { bad.push(`${rel}: 归档中缺失`); continue; }
    const buf = fs.readFileSync(src);
    if (buf.length !== want.size || sha256(buf) !== want.sha256) {
      bad.push(`${rel}: 校验不符（归档 ${buf.length}B ≠ pin ${want.size}B）`);
      continue;
    }
    const dst = path.join(FRONTEND, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, buf);
  }

  // 3) 未注入的原始 HTML（随后由 patchHtml 注入桌面化改动）
  for (const [route, want] of Object.entries(PIN.routes)) {
    const src = path.join(tmp, want.file);
    if (!fs.existsSync(src)) { bad.push(`${want.file}: 归档中缺失`); continue; }
    const buf = fs.readFileSync(src);
    if (buf.length !== want.size || sha256(buf) !== want.sha256) {
      bad.push(`${want.file}: 校验不符（归档 ${buf.length}B ≠ pin ${want.size}B）`);
      continue;
    }
    const dst = path.join(FRONTEND, want.file);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.writeFileSync(dst, buf);
  }

  fs.rmSync(tmp, { recursive: true, force: true });

  if (bad.length) {
    bad.forEach((b) => warn('   ⚠ ' + b));
    return false;
  }
  const total = Object.keys(PIN.assets).length + Object.keys(PIN.statics).length +
                Object.keys(PIN.routes).length;
  log(`   ✓ 上游快照 ${total} 个文件全部与 pin 匹配（分片+静态+HTML）`);
  return true;
}

/*
 * 从 rebuilt 归档直接还原打好的 frontend/（跳过补丁）。
 */
function restoreRebuiltFromCache() {
  const archive = findArchive(REBUILT_ARCHIVE);
  if (!archive) return false;

  const tmp = path.join(CACHE, '_extract_rebuilt');
  log(`   使用已构建归档：${path.relative(ROOT, archive)}`);
  extractArchive(archive, tmp);

  // 清掉现有 frontend（保留目录本身），再整体拷入
  fs.rmSync(FRONTEND, { recursive: true, force: true });
  fs.mkdirSync(FRONTEND, { recursive: true });
  copyTree(tmp, FRONTEND);
  fs.rmSync(tmp, { recursive: true, force: true });

  installBridge();
  log('   ✓ 已还原构建完成的 frontend/（跳过补丁阶段）');
  return true;
}

function copyTree(src, dst) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) { fs.mkdirSync(d, { recursive: true }); copyTree(s, d); }
    else if (e.isFile()) fs.copyFileSync(s, d);
  }
}

// ---------------------------------------------------------------------------
// 路径 ②：联网抓取 + 严格比对
// ---------------------------------------------------------------------------

async function fetchBuf(url, tries = 4) {
  // 用 node:https（优先 IPv4）而不是全局 fetch：
  // undici 对本站点会 Connect Timeout，原生 https 能正常连通。见 tools/http_get.js
  return httpGet(url, { tries, timeout: 60000, log });
}

/*
 * 抓一个资源并按 pin 严格校验。返回 Buffer。
 * 不符时抛出的错误带完整诊断（期望/实得的大小与哈希），便于定位上游漂移。
 */
async function fetchPinned(url, want, label) {
  const buf = await fetchBuf(url);
  const gotSha = sha256(buf);
  if (buf.length !== want.size) {
    throw new UpstreamDriftError(
      label,
      `大小不符：pin 记录 ${want.size} B，上游实得 ${buf.length} B`
    );
  }
  if (gotSha !== want.sha256) {
    throw new UpstreamDriftError(
      label,
      `SHA-256 不符：\n       pin  ${want.sha256}\n       上游 ${gotSha}`
    );
  }
  return buf;
}

class UpstreamDriftError extends Error {
  constructor(label, detail) {
    super(`上游资源与 pin 不符 — ${label}\n       ${detail}`);
    this.name = 'UpstreamDriftError';
    this.label = label;
  }
}

async function fetchAllFromNetwork() {
  fs.mkdirSync(ASSETS, { recursive: true });

  log('   抓取上游分片（逐个比对 pin）');
  for (const [name, want] of Object.entries(PIN.assets)) {
    process.stdout.write(`   ${name} … `);
    const buf = await fetchPinned(`${BASE}/assets/${name}`, want, `assets/${name}`);
    fs.writeFileSync(path.join(ASSETS, name), buf);
    // 未打补丁的副本，以及快照里的同名文件（供离线归档）
    fs.mkdirSync(RAW_DIR, { recursive: true });
    fs.writeFileSync(path.join(RAW_DIR, name), buf);
    const snapDst = path.join(RAW_SNAPSHOT, 'assets', name);
    fs.mkdirSync(path.dirname(snapDst), { recursive: true });
    fs.writeFileSync(snapDst, buf);
    log(`${buf.length} B ✓`);
  }

  log('   抓取静态资源');
  for (const [rel, want] of Object.entries(PIN.statics)) {
    const dst = path.join(FRONTEND, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    process.stdout.write(`   ${rel} … `);
    try {
      const buf = await fetchPinned(`${BASE}/${rel}`, want, rel);
      fs.writeFileSync(dst, buf);
      // 原始快照也留一份，供 cache_frontend.js 打包
      const rawDst = path.join(RAW_SNAPSHOT, rel);
      fs.mkdirSync(path.dirname(rawDst), { recursive: true });
      fs.writeFileSync(rawDst, buf);
      log(`${buf.length} B ✓`);
    } catch (e) {
      // 静态资源缺失不致命（图标/manifest），但漂移要提示
      warn(`跳过（${e.message.split('\n')[0]}）`);
    }
  }

  log('   抓取页面 HTML');
  for (const [route, want] of Object.entries(PIN.routes)) {
    const dst = path.join(FRONTEND, want.file);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    process.stdout.write(`   ${route} … `);
    const buf = await fetchPinned(BASE + route, want, route);
    fs.writeFileSync(dst, buf);
    // 关键：保存**未注入**的原始 HTML，供离线归档使用
    const rawDst = path.join(RAW_SNAPSHOT, want.file);
    fs.mkdirSync(path.dirname(rawDst), { recursive: true });
    fs.writeFileSync(rawDst, buf);
    log(`${buf.length} B ✓`);
  }
}

// ---------------------------------------------------------------------------
// index.html 桌面化注入
// ---------------------------------------------------------------------------

const BOOT = `<!-- 桌面版路径归一化：若页面以 /zh/photo-organizer/index.html 形式被资源服务加载，
         在应用脚本执行前把地址栏归一回 /zh/photo-organizer，使路由与网站一致 -->
    <script>
      (function () {
        try {
          var p = location.pathname;
          if (/(^|\\/)index\\.html?$/.test(p)) {
            history.replaceState(null, '', (p.replace(/index\\.html?$/, '') || '/') + location.search + location.hash);
          }
        } catch (e) { /* 忽略 */ }
      })();
    </script>
    <!-- 桌面版桥接层：在任何应用脚本之前注入，把 File System Access API 替换为 Rust/Tauri IPC -->
    <script src="/bridge.js"></script>`;

function patchHtml() {
  const htmls = Object.values(PIN.routes).map((r) => r.file);
  for (const rel of htmls) {
    const f = path.join(FRONTEND, rel);
    if (!fs.existsSync(f)) continue;
    let s = fs.readFileSync(f, 'utf8');
    const before = s.length;

    // 1. 去分析脚本（保证运行时零外部请求）
    s = s.replace(/<script[^>]*googletagmanager[^>]*>[\s\S]*?<\/script>/gi, '');
    s = s.replace(/<meta[^>]*google-adsense-account[^>]*>\s*/gi, '');
    s = s.replace(/<script[^>]*adsbygoogle[^>]*src[^>]*>[\s\S]*?<\/script>/gi, '');

    // 2. 注入引导脚本
    if (!s.includes('/bridge.js')) {
      const anchor = /<script[^>]*type="module"[^>]*src="\/assets\/[^"]+"/i;
      if (anchor.test(s)) s = s.replace(anchor, (m) => BOOT.trim() + '\n    ' + m);
      else s = s.replace(/<\/head>/i, BOOT + '\n  </head>');
    }

    fs.writeFileSync(f, s, 'utf8');
    log(`   ${rel}（${before} → ${s.length} 字符）`);
  }
}

// ---------------------------------------------------------------------------
// 补丁链
// ---------------------------------------------------------------------------

/*
 * 在本进程内执行一个补丁脚本。
 * 补丁脚本失败时调用 process.exit(1)，这里临时接管以抛错代替退出。
 */
function runTool(script, args) {
  const file = path.join(TOOLS, script);
  if (!fs.existsSync(file)) throw new Error(`补丁脚本不存在：${file}`);

  const savedArgv = process.argv;
  const savedExit = process.exit;
  let exitCode = null;

  process.argv = [process.execPath, file, ...args];
  process.exit = (code) => { exitCode = code === undefined ? 0 : code; throw new Error('__PATCH_EXIT__'); };

  try {
    delete require.cache[require.resolve(file)];
    require(file);
  } catch (e) {
    if (e.message !== '__PATCH_EXIT__') throw e;
  } finally {
    process.argv = savedArgv;
    process.exit = savedExit;
  }

  if (exitCode !== null && exitCode !== 0) throw new Error(`${script} 失败（exit ${exitCode}）`);
}

function installBridge() {
  const src = path.join(ROOT, 'src-desktop', 'bridge.js');
  const dst = path.join(FRONTEND, 'bridge.js');
  if (!fs.existsSync(src)) throw new Error('缺少自有代码 src-desktop/bridge.js —— 仓库不完整');
  fs.copyFileSync(src, dst);
  log(`   bridge.js 已就位（${fs.statSync(dst).size} B，来自 src-desktop/）`);
  // Apple Style 覆盖层样式表：bridge.js 以 <link rel="stylesheet" href="/apple-style.css">
  // 引用（打包后 CSP 的 style-src 带 nonce，运行时内联 <style> 会被拦），必须与 bridge.js 一起就位。
  const cssSrc = path.join(ROOT, 'src-desktop', 'apple-style.css');
  const cssDst = path.join(FRONTEND, 'apple-style.css');
  if (!fs.existsSync(cssSrc)) throw new Error('缺少自有样式 src-desktop/apple-style.css —— 仓库不完整');
  fs.copyFileSync(cssSrc, cssDst);
  log(`   apple-style.css 已就位（${fs.statSync(cssDst).size} B，来自 src-desktop/）`);
}

function applyPatches() {
  const entry = path.join(ASSETS, 'index-CfLTES7r.js');
  const tool = path.join(ASSETS, 'index-Rt5cYZTs.js');
  const wrapper = path.join(ASSETS, 'ToolPageWrapper-9hNFy47P.js');
  const worker = path.join(ASSETS, 'worker-7Giz_yFW.js');

  // 每次都从原始状态重打：用 RAW_DIR 里的未打补丁副本覆盖回去
  for (const f of [entry, tool, wrapper, worker]) {
    const raw = path.join(RAW_DIR, path.basename(f));
    if (!fs.existsSync(raw)) throw new Error(
      `缺少上游原始分片 ${path.basename(raw)}。请先跑（不要用 --skip-fetch）：\n` +
      `  node tools/rebuild_frontend.js`
    );
    fs.copyFileSync(raw, f);
  }

  log('   阶段 A：入口早期补丁 + 手工改动 M1–M3 + 外壳 M5');
  runTool(PHASE_A_ENTRY, [entry]);
  runTool('patch_manual.js', [entry, tool, wrapper]);

  log('   阶段 B：工具分片补丁（视频视图 / SAD 度量 / 系统应用双击 / 视图重组）');
  for (const s of PHASE_B) runTool(s, [tool]);

  log('   阶段 C：手工改动 M4（把新 i18n 键接到渲染点，须在 patch_frontend 之后）');
  runTool('patch_manual.js', [entry, tool, '--late']);

  log('   阶段 D：备份目录改名「临时回收」+ 兼容旧名（须在 i18n 补丁之后）');
  runTool('patch_trash.js', [tool]);

  log('   阶段 E：时间轴显示全部文件（含视频）');
  runTool('patch_timeline.js', [tool]);

  log('   阶段 F：移除「相似视频」功能（视图/i18n/判定算法/采样帧透传）');
  runTool('patch_remove_vsim.js', [tool]);

  log('   阶段 G：移除「视频低质/模糊」功能');
  runTool('patch_remove_vblur.js', [tool]);

  log('   阶段 H：移除「备份管理」+ 详情面板复用卡片缩略图 + 「重复视频组」入口');
  runTool('patch_remove_backup.js', [tool, entry, path.join(ASSETS, 'photo-organizer-DfUVYpOH.js')]);

  log('   阶段 I：视频封面改 Windows Shell（元数据缺失显示「数据异常」）');
  runTool('patch_video_cover.js', [tool]);

  log('   阶段 J：界面打磨（顶栏贴右 / 清理缓存 / 最近记录删除按钮）');
  runTool('patch_ui_polish.js', [entry, tool]);

  log('   阶段 K：徽标常显 + 「照片整理」按钮切紧凑胶囊');
  runTool('patch_ui_compact.js', [entry, tool]);

  log('   阶段 L：胶囊默认 + 5 秒无悬停自动收起');
  runTool('patch_ui_autohide.js', [entry, tool]);

  log('   阶段 M：全局文案统一为「图片/视频整理」');
  runTool('patch_brand.js', []);

  log('   阶段 N：扫描性能（SHA 体积预筛 / 单次读盘 EXIF / 缓存批量落盘）');
  runTool('patch_scan_perf.js', [tool, worker]);

  log('   阶段 O：模糊/低质视图新增按标签分组（模糊 / 分辨率过小 / 体积异常小或码率过低）');
  runTool('patch_blur_groups.js', [tool]);

  log('   阶段 P：分组标题默认黑字无胶囊，仅 hover/focus 显示橙胶囊 + 外圈描边（说明留在外部）');
  runTool('patch_group_pill.js', [tool]);

  log('   阶段 Q：底部栏新增「展开所有 / 关闭所有」（仅作用于当前视图分组）');
  runTool('patch_expand_collapse.js', [tool]);
}

// ---------------------------------------------------------------------------
// 校验
// ---------------------------------------------------------------------------

/*
 * 语法自检：补丁把字符串拼错时会产出语法错误的 JS，
 * 而 Tauri 只会在运行时白屏（ErrorBoundary 显示 "Loading... / Reload"），
 * 极难排查。这里在构建期就用 node --check 拦下来。
 */
function syntaxCheck() {
  const { execFileSync } = require('child_process');
  const os = require('os');
  const files = ['index-CfLTES7r.js', 'index-Rt5cYZTs.js', 'ToolPageWrapper-9hNFy47P.js', 'worker-7Giz_yFW.js'];
  for (const name of files) {
    const f = path.join(ASSETS, name);
    if (!fs.existsSync(f)) continue;
    const tmp = path.join(os.tmpdir(), 'pud-syntax-' + name + '.mjs');
    fs.copyFileSync(f, tmp);
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
      log('   \u2713 \u8bed\u6cd5 ' + name);
    } catch (e) {
      const msg = (e.stderr || e.stdout || '').toString().slice(0, 400);
      throw new Error('\u8bed\u6cd5\u68c0\u67e5\u5931\u8d25\uff1a' + name + '\n' + msg);
    } finally {
      try { fs.unlinkSync(tmp); } catch {}
    }
  }
}

function verify() {
  log('校验产物指纹');
  let ok = true;
  for (const [name, expect] of Object.entries(EXPECTED_SHA)) {
    const f = path.join(ASSETS, name);
    const got = sha256File(f);
    const match = got === expect;
    if (!match) ok = false;
    log(`   ${match ? '✓' : '✗'} ${name}`);
    log(`     ${got}`);
    if (!match) log(`     期望 ${expect}`);
  }
  return ok;
}

// ---------------------------------------------------------------------------
// 主流程
// ---------------------------------------------------------------------------

function printDriftHelp(err) {
  console.error('');
  console.error('════════════════════════════════════════════════════════════════');
  console.error('  上游漂移：抓到的资源与 tools/upstream-pin.json 不一致');
  console.error('════════════════════════════════════════════════════════════════');
  console.error('');
  console.error('  ' + err.message.split('\n').join('\n  '));
  console.error('');
  console.error('  这通常意味着 pudone! 发布了新版本的前端。本项目**不同步上游**，');
  console.error('  因此三个选择：');
  console.error('');
  console.error('    (a) 用本地归档离线重建（推荐，且不受上游影响）：');
  console.error('        node tools/rebuild_frontend.js --offline');
  console.error('        （需要 tools/upstream-cache/raw.tar.gz，见 BUILD.md §2.3）');
  console.error('');
  console.error('    (b) 若你手上有之前验证通过的 frontend/：');
  console.error('        node tools/cache_frontend.js --force   # 先归档');
  console.error('        node tools/rebuild_frontend.js --offline');
  console.error('');
  console.error('    (c) 确实要跟进上游新版本：');
  console.error('        node tools/pin_upstream.js --accept-new   # 更新 pin 并重算');
  console.error('        然后按输出提示核对补丁锚点（node tools/verify_anchors.js）');
  console.error('');
}

async function main() {
  log('═══ 重建 frontend/ ═══');
  log('');

  const hasRawCache = !!findArchive(RAW_ARCHIVE);
  const hasRebuiltCache = !!findArchive(REBUILT_ARCHIVE);
  if (hasRawCache) log(`缓存：发现 ${path.relative(ROOT, findArchive(RAW_ARCHIVE))}`);
  if (hasRebuiltCache) log(`缓存：发现 ${path.relative(ROOT, findArchive(REBUILT_ARCHIVE))}`);
  if (!hasRawCache && !hasRebuiltCache) log('缓存：无（将依赖网络）');
  log('');

  // ---- 路径 ③：rebuilt 归档直接还原 ----
  if (FLAGS.rebuiltCacheOnly) {
    if (!hasRebuiltCache) {
      console.error('✗ --rebuilt-cache-only 需要 tools/upstream-cache/rebuilt.tar.gz');
      process.exit(1);
    }
    log('① 从 rebuilt 归档还原');
    if (!restoreRebuiltFromCache()) { console.error('✗ 还原失败'); process.exit(1); }
    log('');
    syntaxCheck();
  const ok = verify();
    process.exit(ok ? 0 : 1);
  }

  // ---- --skip-fetch：复用现有 frontend ----
  if (FLAGS.skipFetch) {
    log('① 复用现有 frontend/（只重打补丁）');
    if (!fs.existsSync(ASSETS)) {
      console.error('✗ 没有 frontend/assets，无法 --skip-fetch。去掉该参数重跑。');
      process.exit(1);
    }
  } else {
    // ---- 路径 ①：原始分片归档（离线） ----
    let restored = false;
    if (!FLAGS.noCache && !FLAGS.offline) {
      if (hasRawCache) {
        log('① 尝试从本地归档还原（离线路径）');
        try {
          restored = restoreRawFromCache();
        } catch (e) {
          warn('   归档还原失败：' + e.message);
          restored = false;
        }
        if (!restored) warn('   归档不可用，改为联网抓取');
      }
    } else if (FLAGS.offline) {
      log('① --offline：只用本地归档');
      if (!hasRawCache) {
        console.error('');
        console.error('✗ --offline 需要 tools/upstream-cache/raw.tar.gz');
        console.error('');
        console.error('  该归档来自一次已校验通过的构建。生成方式：');
        console.error('    node tools/rebuild_frontend.js        # 先联网重建一次');
        console.error('    node tools/cache_frontend.js --force # 归档');
        console.error('');
        console.error('  详见 BUILD.md §2.3「上游漂移与离线构建」。');
        process.exit(1);
      }
      try {
        restored = restoreRawFromCache();
      } catch (e) {
        console.error('✗ 归档还原失败：' + e.message);
        process.exit(1);
      }
      if (!restored) { console.error('✗ 归档内容与 pin 不符'); process.exit(1); }
    }

    // ---- 路径 ②：联网抓取 ----
    if (!restored) {
      log('① 从上游抓取（并与 pin 严格比对）');
      try {
        await fetchAllFromNetwork();
      } catch (e) {
        if (e.name === 'UpstreamDriftError') {
          printDriftHelp(e);
          process.exit(1);
        }
        // 网络不可达
        console.error('');
        console.error('✗ 无法访问上游：' + e.message);
        console.error('');
        if (hasRawCache) {
          console.error('  本地有归档，改为离线重建：');
          console.error('    node tools/rebuild_frontend.js --offline');
        } else {
          console.error('  且本地没有归档。你需要其中一样：');
          console.error('    · 网络可达，或');
          console.error('    · tools/upstream-cache/raw.tar.gz（见 BUILD.md §2.3）');
        }
        console.error('');
        process.exit(1);
      }
    }

    log('');
    log('② 注入 index.html 桌面化改动');
    patchHtml();
  }

  log('');
  log('③ 打补丁');
  installBridge();
  applyPatches();

  log('');
  syntaxCheck();
  const ok = verify();

  log('');
  if (ok) {
    log('✓ 完成：frontend/ 已恢复到与 pin 一致的状态。');
    log('  接着执行：cd src-tauri && cargo build --release');
    if (!hasRawCache) {
      log('');
      log('  提示：可归档本次已验证的分片，之后就能完全离线重建：');
      log('    node tools/cache_frontend.js');
    }
    process.exit(0);
  } else {
    log('✗ 指纹不符：请检查补丁链顺序（见 BUILD.md §2.4）。');
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('\n✗ ' + (e.stack || e.message));
  process.exit(1);
});
