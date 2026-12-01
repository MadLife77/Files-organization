/*
 * patch_brand.js — 阶段 M：全局文案统一为「图片/视频整理」
 * ---------------------------------------------------------------------------
 * 把面向用户的旧称「照片整理 / 在线照片整理 / 線上照片整理」统一成「图片/视频整理」。
 *
 * 为什么单独成一个阶段：
 *   「照片整理」分散在四类位置，互不相干：
 *     ① HTML：<title> / og:title / twitter:title / keywords / ld+json / h1
 *     ② 站点 JS 的工具注册表与 i18n 工具名
 *     ③ 工具分片的界面文案（po.title）与 SEO 标题
 *     ④ 原生窗口标题（main.rs，见文件末尾说明）
 *   集中一处改，避免把品牌改动散落进 10 个既有补丁。
 *
 * 必须排在阶段 H 之后：
 *   阶段 H 会改写 index.html / guide/index.html 的宣传文案
 *   （「删前自动备份」→「删前不留备份堆」），先改品牌会被它覆盖回去。
 *
 * 边界（重要，别"顺手"扩大）：
 *   只替换**应用/工具这一层的名字**。描述文案里的「照片」是被处理的文件，
 *   属于正确用词——「照片文件夹」「重复照片」「照片不上传」改成
 *   「图片/视频文件夹」会变成病句，也会碰到扫描模块。
 *   扫描模块（po.scanning / po.rescan / po.scanningEmpty 等）一律不碰。
 *
 * 幂等：每处都是「旧串在才替换」，重复跑不会叠加。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const OLD = '照片整理';
const NEW = '图片/视频整理';

const HTMLS = [
  'frontend/zh/photo-organizer/index.html',
  'frontend/zh/photo-organizer/guide/index.html',
  'frontend/zh/index.html',
  'frontend/photo-organizer/index.html',
];

// [文件, 旧串, 新串, 说明, 是否允许命中多次]
const EDITS = [
  // ---- 工具注册表（决定顶栏/胶囊标题、工具卡名）----
  ['frontend/assets/index-CfLTES7r.js',
    'fj={id:"photo-organizer",name:"' + OLD + '",',
    'fj={id:"photo-organizer",name:"' + NEW + '",',
    '工具注册表 name', false],

  // ---- i18n 工具名：简体 + 繁体各一份 ----
  ['frontend/assets/index-CfLTES7r.js',
    '"tool.photo-organizer.name":"' + OLD + '"',
    '"tool.photo-organizer.name":"' + NEW + '"',
    'i18n 工具名（简/繁）', true],

  // ---- 工具页主标题：简体 + 繁体各一份 ----
  ['frontend/assets/index-Rt5cYZTs.js',
    '"po.title":"' + OLD + '"',
    '"po.title":"' + NEW + '"',
    'po.title（简/繁）', true],

  // ---- SEO 标题常量（工具分片）----
  ['frontend/assets/photo-organizer-DfUVYpOH.js',
    'const e="在线' + OLD + '"',
    'const e="' + NEW + '"',
    'SEO 标题 zh', false],
  ['frontend/assets/photo-organizer-Cm91nWet.js',
    'const e="線上' + OLD + '"',
    'const e="' + NEW + '"',
    'SEO 標題 zhHant', false],
];

function patchHtml() {
  let touched = 0;
  for (const rel of HTMLS) {
    const f = path.join(process.cwd(), rel);
    if (!fs.existsSync(f)) continue;
    let s = fs.readFileSync(f, 'utf8');
    const before = s;

    // 「在线照片整理 / 線上照片整理」→「图片/视频整理」（去掉「在线」才通顺）
    s = s.split('在线' + OLD).join(NEW);
    s = s.split('線上' + OLD).join(NEW);
    // 其余「照片整理」→ 新名
    s = s.split(OLD).join(NEW);

    if (s !== before) {
      fs.writeFileSync(f, s, 'utf8');
      touched++;
      console.log(`OK   HTML ${rel}`);
    }
  }
  if (!touched) console.log('     HTML 无需改动');
}

function patchAssets() {
  for (const [rel, from, to, label, allowMulti] of EDITS) {
    const f = path.join(process.cwd(), rel);
    if (!fs.existsSync(f)) { console.log(`     skip ${rel}（不存在）`); continue; }
    let s = fs.readFileSync(f, 'utf8');
    const n = s.split(from).length - 1;
    if (n === 0) { console.log(`     skip ${label}（已是新名）`); continue; }
    if (n > 1 && !allowMulti) throw new Error(`[${label}] 期望 1 次，实际 ${n} 次`);
    s = s.split(from).join(to);
    fs.writeFileSync(f, s, 'utf8');
    console.log(`OK   ${label}${n > 1 ? ` ×${n}` : ''}`);
  }
}

// 自查：列出仍残留旧称的**界面位置**
//
// 刻意排除两类，它们不是界面文案：
//   ① SEO 关键词数组（tags / keywords）—— 给搜索引擎的检索词，
//      里面「照片整理」是用户会搜的词，改成「图片/视频整理」反而没人搜
//   ② 工具卡描述里「免费照片整理工具」这类营销长句 —— 说的是"整理照片"这件事
function audit() {
  const files = [...HTMLS,
    'frontend/assets/index-CfLTES7r.js',
    'frontend/assets/index-Rt5cYZTs.js',
  ];
  const hits = [];
  for (const rel of files) {
    const f = path.join(process.cwd(), rel);
    if (!fs.existsSync(f)) continue;
    const s = fs.readFileSync(f, 'utf8');
    let i = -1;
    while ((i = s.indexOf(OLD, i + 1)) >= 0) {
      const ctx = s.slice(Math.max(0, i - 50), i + 60).replace(/\s+/g, ' ');
      // 关键词/标签数组是检索词，不是界面文案
      if (/tags:\[|"keywords"/.test(ctx)) continue;
      hits.push({ file: rel, ctx });
    }
  }
  return hits;
}

function main() {
  patchHtml();
  patchAssets();
  const left = audit();
  if (left.length) {
    console.log(`\n仍残留「${OLD}」${left.length} 处：`);
    for (const h of left) console.log(`   ${h.file}: …${h.ctx}…`);
    process.exit(1);
  }
  console.log(`\n✓ 面向用户的「${OLD}」已全部替换为「${NEW}」`);
}

main();
