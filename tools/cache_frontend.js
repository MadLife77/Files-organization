#!/usr/bin/env node
/*
 * cache_frontend.js — 把已校验过的 frontend/ 打包成「可离线重建」的归档
 * ---------------------------------------------------------------------------
 * 背景：frontend/ 是 pudone.com 的版权资源，不能提交进 git；但重建又依赖上游
 * 分片。为了让「上游变更 / 断网」时仍能构建，本项目采用**双路径**：
 *
 *   路径 A（首选）：本地缓存归档存在 → 直接从归档还原，完全不联网。
 *   路径 B（兜底）：没有归档 → 从上游抓取，并逐个比对 tools/upstream-pin.json
 *                   里记录的大小与 SHA-256；任何不符即中止并明确报错。
 *
 * 本脚本产出路径 A 需要的归档，分两部分：
 *
 *   tools/upstream-cache/raw.tar.gz    上游原始分片（不含本项目任何改动）
 *   tools/upstream-cache/rebuilt.tar.gz 打完补丁 + 注入 HTML 后的 frontend/
 *
 * 两个归档都**不含** bridge.js（那是我方自有代码，已在 src-desktop/ 随仓库提交），
 * 也不含任何第三方私有内容——它们只是 pudone.com 的公开静态资源快照。
 *
 * 用法：
 *   node tools/cache_frontend.js            # 从当前 frontend/ 生成/刷新归档
 *   node tools/cache_frontend.js --force    # 覆盖已存在的归档
 *
 * 注意：归档仍然受 pudone.com 版权约束（见 NOTICE），仅供本地个人使用。
 *      若你的分发场景要求完全不含版权资源，就不要分发本归档，改用路径 B。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const FRONTEND = path.join(ROOT, 'frontend');
const ASSETS = path.join(FRONTEND, 'assets');
const CACHE = path.join(ROOT, 'tools', 'upstream-cache');
const PIN_FILE = path.join(ROOT, 'tools', 'upstream-pin.json');

const log = (m) => console.log(m);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

// 需要进归档的原始分片（与 upstream-pin.json 的 assets 键一致）
function rawFiles() {
  const pin = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));
  return Object.keys(pin.assets);
}

/*
 * 用系统 tar 打包。Windows 10+ 自带 bsdtar（C:\Windows\System32\tar.exe），
 * Git for Windows 也带。若都没有，退回纯 Node 实现（只存文件，不压缩）。
 */
function hasTar() {
  try {
    execFileSync('tar', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function tarGz(fromDir, entries, outFile) {
  const abs = path.join(CACHE, outFile);
  if (hasTar()) {
    const args = ['-czf', abs, '-C', fromDir, ...entries];
    execFileSync('tar', args, { stdio: 'inherit' });
    return abs;
  }
  // 纯 Node 兜底：写一个未压缩的 .tar（文件名仍为 .tar，便于识别）
  const out = abs.replace(/\.tar\.gz$/, '.tar');
  const chunks = [];
  for (const rel of entries) {
    const p = path.join(fromDir, rel);
    const st = fs.statSync(p);
    if (!st.isFile()) continue;
    const data = fs.readFileSync(p);
    const hdr = Buffer.alloc(512 * 1);
    hdr.write(rel, 0, 100, 'utf8');
    hdr.write('0000644\0', 100, 8, 'ascii');
    hdr.write('0000000\0', 108, 8, 'ascii');
    hdr.write('0000000\0', 116, 8, 'ascii');
    hdr.write(data.length.toString(8).padStart(11, '0') + '\0', 124, 12, 'ascii');
    hdr.write('00000000000\0', 136, 12, 'ascii');
    hdr.write('        ', 148, 8, 'ascii');
    hdr.write('0', 156, 1, 'ascii');
    let sum = 0;
    for (let i = 0; i < 512; i++) sum += hdr[i];
    hdr.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8, 'ascii');
    const pad = Buffer.alloc((512 - (data.length % 512)) % 512);
    chunks.push(hdr, data, pad);
  }
  chunks.push(Buffer.alloc(1024));
  fs.writeFileSync(out, Buffer.concat(chunks));
  return out;
}

function main() {
  const force = process.argv.includes('--force');

  fs.mkdirSync(CACHE, { recursive: true });

  const rawTarget = path.join(CACHE, 'raw.tar.gz');
  const rebTarget = path.join(CACHE, 'rebuilt.tar.gz');

  if (fs.existsSync(rawTarget) && !force) {
    log('归档已存在（用 --force 覆盖）：');
    log('  ' + path.relative(ROOT, rawTarget));
    log('  ' + path.relative(ROOT, rebTarget));
    return;
  }

  const pin = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));

  // ---- raw.tar.gz：完整上游快照（分片 + 静态 + 未注入 HTML）----
  // 快照由 rebuild_frontend.js 在抓取时一并落盘到 CACHE/snapshot，
  // 目录结构镜像 frontend/，还原后可直接走 HTML 注入 + 打补丁。
  const snap = path.join(CACHE, 'snapshot');
  if (!fs.existsSync(snap)) {
    console.error('✗ 缺少上游快照目录 ' + path.relative(ROOT, snap));
    console.error('');
    console.error('  快照由联网重建时自动生成。请先跑一次：');
    console.error('    node tools/rebuild_frontend.js --no-cache');
    console.error('  再执行本次归档。详见 BUILD.md §2.3。');
    process.exit(1);
  }

  // 校验快照完整性：三类资源都必须在且与 pin 相符
  let missing = [];
  const check = (rel, want, label) => {
    const p = path.join(snap, rel);
    if (!fs.existsSync(p)) { missing.push(`${label} ${rel}: 快照中缺失`); return; }
    const b = fs.readFileSync(p);
    if (b.length !== want.size || sha256(b) !== want.sha256) {
      missing.push(`${label} ${rel}: 与 pin 不符（${b.length}/${want.size} B）`);
    }
  };
  for (const [n, w] of Object.entries(pin.assets)) check('assets/' + n, w, '分片');
  for (const [r, w] of Object.entries(pin.statics)) check(r, w, '静态');
  for (const [route, w] of Object.entries(pin.routes)) check(w.file, w, 'HTML');

  if (missing.length) {
    console.error('✗ 快照不完整或不匹配，无法归档：');
    missing.forEach((m) => console.error('   ' + m));
    console.error('');
    console.error('  重跑一次联网重建以刷新快照：');
    console.error('    node tools/rebuild_frontend.js --no-cache');
    process.exit(1);
  }

  const rawOut = tarGz(snap, fs.readdirSync(snap), 'raw.tar.gz');
  log(`✓ ${path.relative(ROOT, rawOut)}  (${fs.statSync(rawOut).size} B)`);

  // ---- rebuilt.tar.gz：打完补丁的完整 frontend/（不含 bridge.js）----
  if (!fs.existsSync(FRONTEND)) {
    console.error('✗ 没有 frontend/，无法生成 rebuilt 归档。先跑 node tools/rebuild_frontend.js');
    process.exit(1);
  }
  const tmp = path.join(CACHE, '_rebuilt');
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  copyTreeExcept(FRONTEND, tmp, new Set(['bridge.js']));
  const rebOut = tarGz(tmp, fs.readdirSync(tmp), 'rebuilt.tar.gz');
  fs.rmSync(tmp, { recursive: true, force: true });
  log(`✓ ${path.relative(ROOT, rebOut)}  (${fs.statSync(rebOut).size} B)`);

  log('');
  log('现在重建可完全离线：node tools/rebuild_frontend.js --offline');
  log('归档仍属 pudone.com 版权资源，仅供本地个人使用（见 NOTICE §2.5）。');
}

function copyTreeExcept(src, dst, except) {
  for (const e of fs.readdirSync(src, { withFileTypes: true })) {
    if (except.has(e.name)) continue;
    const s = path.join(src, e.name);
    const d = path.join(dst, e.name);
    if (e.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      copyTreeExcept(s, d, except);
    } else if (e.isFile()) {
      fs.copyFileSync(s, d);
    }
  }
}

main();
