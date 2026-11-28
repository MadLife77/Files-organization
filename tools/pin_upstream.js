#!/usr/bin/env node
/*
 * pin_upstream.js — 检查/更新 tools/upstream-pin.json
 * ---------------------------------------------------------------------------
 * 本项目**不同步上游**：pin 里记录的是「上一次验证通过」的确切字节。
 * 本脚本用来在上游发布新版本后，评估并（可选地）接受新版本。
 *
 * 用法：
 *   node tools/pin_upstream.js                 # 只检查：上游与 pin 的差异报告，不改任何文件
 *   node tools/pin_upstream.js --accept-new    # 接受上游当前版本：重写 upstream-pin.json
 *
 * 重要：--accept-new 只更新「字节指纹」，不会自动让补丁适配新版本。
 *       上游若改了代码结构，补丁锚点会失配——必须再跑：
 *         node tools/verify_anchors.js
 *       并人工核对重建结果，最后更新 rebuild_frontend.js 里的 EXPECTED_SHA。
 *
 * 前置：Node.js >= 18（内置 fetch）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..');
const PIN_FILE = path.join(ROOT, 'tools', 'upstream-pin.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
           '(KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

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
      await new Promise((res) => setTimeout(res, 1000 * i));
    }
  }
}

async function main() {
  const accept = process.argv.includes('--accept-new');
  const pin = JSON.parse(fs.readFileSync(PIN_FILE, 'utf8'));
  const BASE = pin.upstreamBase || 'https://pudone.com';

  const next = JSON.parse(JSON.stringify(pin));
  const drift = [];
  const unreachable = [];

  console.log('检查上游（' + BASE + '）与 pin 的差异…\n');

  for (const [name, want] of Object.entries(pin.assets)) {
    process.stdout.write(`  assets/${name} … `);
    let buf;
    try {
      buf = await fetchBuf(`${BASE}/assets/${name}`);
    } catch (e) {
      console.log('不可达（' + e.message + '）');
      unreachable.push(`assets/${name}`);
      continue;
    }
    const got = sha256(buf);
    if (buf.length === want.size && got === want.sha256) {
      console.log('一致');
    } else {
      console.log(`变更（${want.size} → ${buf.length} B）`);
      drift.push({ kind: 'assets', key: name, size: buf.length, sha256: got, old: want });
      next.assets[name] = { size: buf.length, sha256: got };
    }
  }

  for (const [rel, want] of Object.entries(pin.statics)) {
    process.stdout.write(`  ${rel} … `);
    let buf;
    try {
      buf = await fetchBuf(`${BASE}/${rel}`);
    } catch (e) {
      console.log('不可达');
      unreachable.push(rel);
      continue;
    }
    const got = sha256(buf);
    if (buf.length === want.size && got === want.sha256) console.log('一致');
    else {
      console.log(`变更（${want.size} → ${buf.length} B）`);
      drift.push({ kind: 'statics', key: rel, size: buf.length, sha256: got, old: want });
      next.statics[rel] = { size: buf.length, sha256: got };
    }
  }

  for (const [route, want] of Object.entries(pin.routes)) {
    process.stdout.write(`  ${route} … `);
    let buf;
    try {
      buf = await fetchBuf(BASE + route);
    } catch (e) {
      console.log('不可达');
      unreachable.push(route);
      continue;
    }
    const got = sha256(buf);
    if (buf.length === want.size && got === want.sha256) console.log('一致');
    else {
      console.log(`变更（${want.size} → ${buf.length} B）`);
      drift.push({ kind: 'routes', key: route, size: buf.length, sha256: got, old: want });
      next.routes[route] = { file: want.file, size: buf.length, sha256: got };
    }
  }

  console.log('');
  console.log(`结果：${drift.length} 项变更，${unreachable.length} 项不可达。`);

  if (drift.length === 0 && unreachable.length === 0) {
    console.log('✓ 上游与 pin 完全一致，无需操作。');
    return;
  }

  if (unreachable.length) {
    console.log('');
    console.log('不可达项（不影响已归档的离线构建）：');
    unreachable.forEach((u) => console.log('  ' + u));
  }

  if (drift.length && !accept) {
    console.log('');
    console.log('未做任何修改。若确认要跟进新版本：');
    console.log('  node tools/pin_upstream.js --accept-new');
    console.log('然后必须：node tools/verify_anchors.js 并人工核对重建结果。');
    return;
  }

  if (drift.length && accept) {
    next.pinnedAt = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(PIN_FILE, JSON.stringify(next, null, 2) + '\n', 'utf8');
    console.log('');
    console.log('✓ 已更新 ' + path.relative(ROOT, PIN_FILE));
    console.log('');
    console.log('⚠ 下一步（必须做，否则重建会失败）：');
    console.log('   1. node tools/rebuild_frontend.js --no-cache    # 用新字节重建');
    console.log('   2. 若补丁报锚点失配 → 更新对应 patch_*.js 的 old/new');
    console.log('   3. 核对产物，把新的 SHA-256 写进 rebuild_frontend.js 的 EXPECTED_SHA');
    console.log('   4. node tools/cache_frontend.js --force         # 重新归档');
  }
}

main().catch((e) => {
  console.error('\n✗ ' + (e.stack || e.message));
  process.exit(1);
});
