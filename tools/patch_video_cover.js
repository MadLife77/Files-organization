/*
 * patch_remove_backup.js 之后的阶段 I：视频封面改用 Windows Shell
 * ---------------------------------------------------------------------------
 * 配合 Rust 侧改动（src-tauri/src/shellmedia.rs）：
 *   封面与宽高/时长改由系统 Shell 提供，不再依赖 ffmpeg。
 *
 * 这里只改「取不到元数据时怎么显示」：
 *   原来：decodeFailed → 卡片打 🚫 + 「无法解码」黄标，等于宣判视频坏了。
 *   现在：那是「元数据异常」（封面照样可能有），改成灰色「数据异常」提示；
 *         封面取不到才用 🚫 图标，但不再叠「无法解码」字样。
 *
 * 涉及 index-Rt5cYZTs.js（工具分片）：
 *   I1  卡片角标：decodeFailed 的「无法解码」→「数据异常」
 *   I2  新增 i18n 键 po.metaWarn（5 语言）
 */
'use strict';
const fs = require('fs');

function mustRep(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 160)}`);
  return s.replace(from, to);
}
function setI18n(s, key, vals, label) {
  const k = key.replace(/\./g, '\\.');
  const re = new RegExp('"' + k + '":(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')', 'g');
  let i = 0;
  const out = s.replace(re, () => `"${key}":"${vals[i++]}"`);
  if (i !== 5) throw new Error(`[${label}] ${key} 期望 5 种语言，实际 ${i}`);
  console.log(`OK   ${label} 改写 ${key}（5 种语言）`);
  return out;
}

function main() {
  const tool = process.argv[2];
  if (!tool) { console.error('用法：node patch_video_cover.js <index-Rt5cYZTs.js>'); process.exit(1); }
  if (!fs.existsSync(tool)) { console.error('✗ 文件不存在：' + tool); process.exit(1); }
  let s = fs.readFileSync(tool, 'utf8');

  // ---- I1：卡片角标文案 ----
  // 原来只有 decodeFailed 时显示「无法解码」黄标。改成「数据异常」灰标：
  // 视频没坏，只是系统没给出宽高/时长。
  s = mustRep(
    s,
    'C.decodeFailed&&t.jsx("span",{className:"absolute bottom-1 left-1 px-1 rounded bg-amber-500/90 text-white text-[10px]",children:g("po.noDecode")})',
    'C.decodeFailed&&t.jsx("span",{className:"absolute bottom-1 left-1 px-1 rounded bg-gray-600/85 text-white text-[10px]",children:g("po.metaWarn")})',
    'I1 卡片角标改「数据异常」'
  );

  // ---- I2：新 i18n 键（挂在 po.noDecode 后面，5 种语言各一条）----
  const NEW = [
    '数据异常',
    '資料異常',
    'No metadata',
    'メタ情報なし',
    'Sin metadatos',
  ];
  let ins = 0;
  s = s.replace(/("po\.noDecode":"(?:[^"\\\\]|\\\\.)*",)/g, (m) => m + `"po.metaWarn":"${NEW[ins++]}",`);
  if (ins !== 5) throw new Error(`[I2] po.noDecode 期望 5 处，实际 ${ins}`);
  console.log(`OK   I2 插入 po.metaWarn（${ins} 种语言）`);

  // ---- 收尾 ----
  // 卡片上不应再出现「无法解码」的角标文案
  if (s.split('bg-amber-500/90 text-white text-[10]",children:g("po.noDecode")').length - 1 !== 0) {
    throw new Error('[收尾] 卡片仍在用 po.noDecode 角标');
  }
  if (s.split('children:g("po.metaWarn")').length - 1 !== 1) {
    throw new Error('[收尾] 新角标未接上');
  }
  // po.noDecode / po.noDecodeHint 仍被照片的 HEIC 路径使用，必须保留
  for (const keep of ['po.noDecode"', 'po.noDecodeHint', 'po.metaWarn']) {
    if (s.indexOf(keep) < 0) throw new Error(`[收尾] 误删了 ${keep}`);
  }

  fs.writeFileSync(tool, s);
  console.log(`\n✓ 阶段 I 完成，输出 ${s.length} 字节`);
}

main();
