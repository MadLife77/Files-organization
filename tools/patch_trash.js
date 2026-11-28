/*
 * patch_trash.js — 把备份目录改名为「临时回收」，并兼容旧的 _pudone_backup
 * ---------------------------------------------------------------------------
 * 改三处（都在 index-Rt5cYZTs.js，即 tool 分片）：
 *
 *   T1  目录名常量
 *        const re="_pudone_backup"  →  const re="临时回收",TRASH_LEGACY="_pudone_backup"
 *        该常量被 7 处引用（建备份目录/写批次/读批次/恢复/清空），改定义即全覆盖。
 *
 *   T2  扫描时跳过备份目录
 *        c.name===re  →  c.name===re||c.name===TRASH_LEGACY||c.name==="..."
 *        老版本的 _pudone_backup 目录必须继续跳过，否则它里面的照片会被当成
 *        待清理的照片再扫一遍（等于把自己的备份当垃圾）。
 *
 *   T3  界面文案里的目录名
 *        20 条 i18n 值（5 语言）提到 _pudone_backup，统一显示为「临时回收」。
 *        目录名本身是中文，各语言文案里保留中文目录名是合理的。
 */
'use strict';
const fs = require('fs');

const NEW_NAME = '临时回收';
const LEGACY_NAME = '_pudone_backup';

function mustReplace(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) {
    throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  锚点：${from.slice(0, 120)}`);
  }
  return src.replace(from, to);
}

function main() {
  const tool = process.argv[2];
  if (!tool) {
    console.error('用法：node patch_trash.js <index-Rt5cYZTs.js 路径>');
    process.exit(1);
  }
  if (!fs.existsSync(tool)) {
    console.error('✗ 文件不存在：' + tool);
    process.exit(1);
  }

  let s = fs.readFileSync(tool, 'utf8');

  // ---- T1：目录名常量（同时留一个旧名别名）----
  s = mustReplace(
    s,
    `const re="${LEGACY_NAME}",`,
    `const re="${NEW_NAME}",TRASH_LEGACY="${LEGACY_NAME}",`,
    'T1 目录名常量'
  );
  console.log(`OK   T1 备份目录名 ${LEGACY_NAME} → ${NEW_NAME}`);

  // ---- T2：扫描时同时跳过旧目录 ----
  s = mustReplace(
    s,
    'c.name===re||o.skipHidden',
    'c.name===re||c.name===TRASH_LEGACY||o.skipHidden',
    'T2 扫描跳过旧备份目录'
  );
  console.log(`OK   T2 扫描同时跳过 ${NEW_NAME} 与 ${LEGACY_NAME}`);

  // ---- T3：界面文案里的目录名 ----
  // 只替换 i18n 值（"po.xxx":"...."）里的出现，不碰代码标识符。
  // 键名可能带数字（po.step3d），所以字符类要含 0-9。
  let hits = 0;
  s = s.replace(
    /("po\.[A-Za-z0-9]+":"(?:[^"\\]|\\.)*?)_pudone_backup((?:[^"\\]|\\.)*?")/g,
    (_all, head, tail) => { hits++; return head + NEW_NAME + tail; }
  );
  if (hits === 0) throw new Error('[T3] 界面文案未命中任何 _pudone_backup');
  console.log(`OK   T3 ${hits} 条界面文案改为 ${NEW_NAME}`);

  fs.writeFileSync(tool, s);
  console.log('✓ patch_trash.js 完成');
}

main();
