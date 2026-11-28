#!/usr/bin/env node
/*
 * rebuild_frontend.js — 从 pudone.com 重建 frontend/（可复现、可校验）
 * ---------------------------------------------------------------------------
 * 为什么需要这个脚本：
 *   frontend/ 里除 bridge.js 与 index.html 的少量改动外，其余都是 pudone.com 的
 *   版权资源（HTML/CSS/JS/Worker/图标）。这些不随本仓库分发，因此 git clone 得到
 *   的是「骨架 + 本脚本」。脚本按记录抓取上游分片、校验字节数、打上本项目全部
 *   改动，最终产出与发布 exe 内嵌资源**字节级一致**的 frontend/。
 *
 * 用法：
 *   node tools/rebuild_frontend.js                 # 抓取上游 + 打补丁 + 打印校验指纹
 *   node tools/rebuild_frontend.js --skip-fetch    # 复用已存在的 frontend/，只重打补丁
 *
 * 前置：Node.js >= 18（内置 fetch）
 * 网络：仅 GET https://pudone.com 的公开静态资源
 * 退出码：0 成功且指纹匹配；1 失败（大小不符 / 补丁锚点失配 / 指纹不符）
 *
 * 注意：补丁脚本在本进程内 require 执行（不 spawn 子进程），
 *      以免在禁止创建子进程的沙箱环境中失败。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ASSETS = path.join(FRONTEND, 'assets');
const TOOLS = path.join(ROOT, 'tools');
const BASE = 'https://pudone.com';

// 上游分片期望字节数。大小不符即中止——宁可失败，也不要拿错版本继续打补丁。
const ASSET_FILES = {
  'index-CfLTES7r.js': 1060406,
  'index-Rt5cYZTs.js': 91947,
  'index-C9H08oP3.css': 397563,
  'index-Dd60Erq8.js': 18050,
  'ToolPageWrapper-9hNFy47P.js': 9544,
  'worker-7Giz_yFW.js': 1368,
  'photo-organizer--ZTGf_K3.js': 5359,
  'photo-organizer-Cm91nWet.js': 4527,
  'photo-organizer-DQu-o4SD.js': 4977,
  'photo-organizer-DfUVYpOH.js': 4539,
  'photo-organizer-lLHd4Edy.js': 6124,
  'ShareButton-JYL_rFCJ.js': 1205,
  'client-DDO2n7Se.js': 4731,
  'full.esm-DoFl4RTa.js': 75293,
  'workbox-window.prod.es5-BBnX5xw4.js': 5748,
};

// 补丁链（顺序敏感，与 BUILD.md 记录一致）
const PHASE_B = [
  'patch_frontend.js',
  'patch_followup.js',
  'patch_followup2.js',
  'patch_round5.js',
  'patch_round6.js',
  'patch_round10a.js',
];

// 打完全部补丁后两个主分片应有的 SHA-256
const EXPECTED_SHA = {
  'index-CfLTES7r.js': 'd9eca17e4c91fc7c97c885d70779b125da30b700ffa3e98faa21aaa13347778e',
  'index-Rt5cYZTs.js': 'b2caa967fdd3f6f0514f90967f7c3b06c3057fbc9e3cfb27ae83b83ad5e37aed',
  'ToolPageWrapper-9hNFy47P.js': '899a35d84136491add599f67e76fcc35376857d0d2a622e42c93eea36c3d5ebf',
};

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const log = (m) => console.log(m);

async function fetchBuf(url, tries = 4) {
  for (let i = 1; i <= tries; i++) {
    try {
      const r = await fetch(url, {
        redirect: 'follow',
        headers: { 'user-agent': UA, accept: '*/*', 'accept-encoding': 'identity' },
      });
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i === tries) throw e;
      log(`     重试 ${i}/${tries - 1}（${e.message}）`);
      await new Promise((res) => setTimeout(res, 1200 * i));
    }
  }
}

const sha256 = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

/*
 * 在本进程内执行一个补丁脚本：
 *   - 补丁脚本是「require 即执行」的 CLI 脚本，靠 process.argv 取目标文件；
 *   - 它们失败时会调用 process.exit(1)，这里临时接管 process.exit 以抛错代替退出，
 *     避免单个补丁失败直接杀死整个重建流程。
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

async function fetchAssets() {
  fs.mkdirSync(ASSETS, { recursive: true });
  for (const [name, expect] of Object.entries(ASSET_FILES)) {
    process.stdout.write(`   ${name} … `);
    const buf = await fetchBuf(`${BASE}/assets/${name}`);
    if (buf.length !== expect) {
      throw new Error(
        `${name} 大小不符：期望 ${expect}，实得 ${buf.length}。` +
        '上游可能已发布新版本——需重新核对补丁锚点并更新 ASSET_FILES / EXPECTED_SHA。'
      );
    }
    fs.writeFileSync(path.join(ASSETS, name), buf);
    log(`${buf.length} B ✓`);
  }
}

async function fetchStatics() {
  const files = [
    'photo-organizer/icon.svg',
    'photo-organizer/manifest.webmanifest',
    'favicon.ico',
    'manifest.webmanifest',
  ];
  for (const rel of files) {
    const dst = path.join(FRONTEND, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    process.stdout.write(`   ${rel} … `);
    try {
      const buf = await fetchBuf(`${BASE}/${rel}`);
      fs.writeFileSync(dst, buf);
      log(`${buf.length} B ✓`);
    } catch (e) {
      log(`跳过（${e.message}）`);
    }
  }
}

async function fetchHtml() {
  const pages = [
    ['/zh/photo-organizer', 'zh/photo-organizer/index.html'],
    ['/zh/photo-organizer/guide', 'zh/photo-organizer/guide/index.html'],
    ['/zh', 'zh/index.html'],
    ['/photo-organizer', 'photo-organizer/index.html'],
  ];
  for (const [route, rel] of pages) {
    const dst = path.join(FRONTEND, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    process.stdout.write(`   ${route} … `);
    const buf = await fetchBuf(BASE + route);
    fs.writeFileSync(dst, buf);
    log(`${buf.length} B ✓`);
  }
}

/*
 * index.html 的两处桌面化改动（上游 HTML 抓到之后注入）：
 *   1. 删除 Google Analytics（googletagmanager 脚本 + google-adsense-account meta）
 *      —— 保证运行时不发起任何外部请求。
 *   2. 注入两个引导脚本：路径归一化 + <script src="/bridge.js">
 *      （必须在任何应用脚本之前执行）。
 */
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
  const htmls = [
    'zh/photo-organizer/index.html',
    'zh/photo-organizer/guide/index.html',
    'zh/index.html',
    'photo-organizer/index.html',
  ];
  for (const rel of htmls) {
    const f = path.join(FRONTEND, rel);
    if (!fs.existsSync(f)) continue;
    let s = fs.readFileSync(f, 'utf8');
    const before = s.length;

    s = s.replace(/<script[^>]*googletagmanager[^>]*>[\s\S]*?<\/script>/gi, '');
    s = s.replace(/<meta[^>]*google-adsense-account[^>]*>\s*/gi, '');
    s = s.replace(/<script[^>]*adsbygoogle[^>]*src[^>]*>[\s\S]*?<\/script>/gi, '');

    if (!s.includes('/bridge.js')) {
      const anchor = /<script[^>]*type="module"[^>]*src="\/assets\/[^"]+"/i;
      if (anchor.test(s)) s = s.replace(anchor, (m) => BOOT.trim() + '\n    ' + m);
      else s = s.replace(/<\/head>/i, BOOT + '\n  </head>');
    }

    fs.writeFileSync(f, s, 'utf8');
    log(`   ${rel} 注入完成（${before} → ${s.length} 字符）`);
  }
}

/*
 * bridge.js 是本项目的自有代码（桌面桥接层），随仓库提交在 src-desktop/。
 * 它运行位置必须在 frontend/ 根目录（index.html 以 /bridge.js 引用），
 * 所以重建时把它复制进去。
 */
function installBridge() {
  const src = path.join(ROOT, 'src-desktop', 'bridge.js');
  const dst = path.join(FRONTEND, 'bridge.js');
  if (!fs.existsSync(src)) {
    throw new Error(`缺少自有代码 src-desktop/bridge.js —— 仓库不完整`);
  }
  fs.copyFileSync(src, dst);
  log(`   bridge.js 已就位（${fs.statSync(dst).size} B，来自 src-desktop/）`);
}

function applyPatches() {
  const entry = path.join(ASSETS, 'index-CfLTES7r.js');
  const tool = path.join(ASSETS, 'index-Rt5cYZTs.js');
  const wrapper = path.join(ASSETS, 'ToolPageWrapper-9hNFy47P.js');

  // 保留上游原始副本，保证脚本可重复运行（每次都从原始状态重打）
  for (const f of [entry, tool, wrapper]) {
    const raw = f + '.upstream';
    if (!fs.existsSync(raw)) fs.copyFileSync(f, raw);
    else fs.copyFileSync(raw, f);
  }

  log('   阶段 A：入口早期补丁 + 手工改动 M1–M3 + 外壳 M5');
  runTool('patch_entry_final.js', [entry]);
  runTool('patch_manual.js', [entry, tool, wrapper]);

  log('   阶段 B：工具分片补丁（视频视图 / SAD 度量 / 系统应用双击 / 视图重组）');
  for (const s of PHASE_B) runTool(s, [tool]);

  log('   阶段 C：手工改动 M4（把新 i18n 键接到渲染点，须在 patch_frontend 之后）');
  runTool('patch_manual.js', [entry, tool, '--late']);
}

function verify() {
  log('③ 校验产物指纹');
  let ok = true;
  for (const [name, expect] of Object.entries(EXPECTED_SHA)) {
    const got = sha256(path.join(ASSETS, name));
    const match = got === expect;
    if (!match) ok = false;
    log(`   ${match ? '✓' : '✗'} ${name}`);
    log(`     ${got}`);
    if (!match) log(`     期望 ${expect}`);
  }
  return ok;
}

async function main() {
  const skipFetch = process.argv.includes('--skip-fetch');

  if (skipFetch) {
    log('① 跳过抓取，复用现有 frontend/');
  } else {
    log('① 抓取上游前端资源（pudone.com）');
    await fetchAssets();
    await fetchStatics();
    await fetchHtml();
    log('');
    log('② 注入 index.html 桌面化改动');
    patchHtml();
  }

  log('');
  log('③ 打补丁');
  installBridge();
  applyPatches();

  log('');
  const ok = verify();

  log('');
  if (ok) {
    log('✓ 完成：frontend/ 已恢复到与发布产物字节级一致的状态。');
    log('  接着执行：cd src-tauri && cargo build --release');
    process.exit(0);
  } else {
    log('✗ 指纹不符：请检查上游版本或补丁链顺序（见 BUILD.md）。');
    process.exit(1);
  }
}

main().catch((e) => {
  console.error('\n✗ ' + (e.stack || e.message));
  process.exit(1);
});
