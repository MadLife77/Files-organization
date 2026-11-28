#!/usr/bin/env node
/*
 * patch_manual.js — 把「手工改动」固化成可重放的补丁。
 *
 * 背景：交付前有两处改动用编辑器直接完成，未记录在任何 patch_round*.js 里。
 * 本脚本把它们还原为幂等、可校验的补丁，使「纯净上游 → 打补丁」这条路
 * 能完整复现当前二进制里的前端产物。
 *
 * 这两处改动是：
 *   M1 入口分片：返回键 ← 从「仅指南页显示，Link 导航」改为
 *      「常驻 a/Link，点击派发 pud-home 事件」，由 bridge.js 控制显隐。
 *   M2 工具分片：挂载时监听 pud-home，清空文件夹句柄/名称/扫描态/勾选，
 *      从而实现网格态点 ← 真正回到落地页（网格态与首页同路由，纯 Link 无效）。
 *   M3 工具分片：五语言 i18n 补三个键前缀（po.nVideos / po.nFiles / po.top20v），
 *      供「全部视频」「全部文件」视图的计数与 Top20 体积条使用。
 *   M4 工具分片：把上面的新键接到实际渲染点——
 *      gt 透传 grayFrames、分组计数按视图选 nPhotos/nVideos/nFiles、
 *      Top20 体积条在「全部视频」视图生效并使用 po.top20v。
 *   M5 外壳分片（ToolPageWrapper）：隐藏原站点底部悬浮坞（className → "hidden"），
 *      桌面版改由 bridge.js 提供指南页 ↑ 回顶、工具页落地态 ❓ 帮助。
 *
 * 幂等：已打过的分片会检测到终态标记并跳过，可以安全重复执行。
 * 用法：
 *   node patch_manual.js <entry.js> <tool.js>           # 阶段一：M1/M2/M3
 *   node patch_manual.js <entry.js> <tool.js> --late    # 阶段二：M4（须在 patch_frontend.js 之后）
 *
 */
'use strict';
const fs = require('fs');

// ---- M1：入口分片返回键 ----
const M1_OLD =
  ',location.pathname.includes("/guide")?u.jsx(ze,{to:"/zh/photo-organizer",className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]}):null';

const M1_NEW =
  '}),u.jsx(ze,{to:"/zh/photo-organizer",onClick:()=>{try{window.dispatchEvent(new CustomEvent("pud-home"))}catch(e){}},className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]})})';

const M1_DONE_MARK = 'onClick:()=>{try{window.dispatchEvent(new CustomEvent("pud-home"))}catch(e){}}';

// ---- M2：工具分片 pud-home 监听 ----
const M2_OLD =
  'd.useEffect(()=>{fo().then(_),Ne().then(g),Re().then(Te)},[]);';

const M2_NEW =
  'd.useEffect(()=>{fo().then(_),Ne().then(g),Re().then(Te);const PUDH=()=>{try{i(null),h(""),S(!1),B(new Set)}catch(e){}};window.addEventListener("pud-home",PUDH);return()=>window.removeEventListener("pud-home",PUDH)},[]);';

const M2_DONE_MARK = 'window.addEventListener("pud-home",PUDH)';

// ---- M3：五语言 i18n 补键（紧跟各自锚点键之后再插两个新键） ----
// 每种语言一组：[锚点键原文, 锚点键的替换（锚点+新键）]
// 注意：多语言字典是平铺的，必须逐语言精确匹配，不能全局正则替换。
const M3_GROUPS = [
  {
    name: 'M3a po.nVideos / po.nFiles（5 语言，跟在 po.nPhotos 后）',
    doneMark: '"po.nVideos"',
    patches: [
      ['"po.nPhotos":"{n} 张",', '"po.nPhotos":"{n} 张","po.nVideos":"{n} 个","po.nFiles":"{n} 个",'],
      ['"po.nPhotos":"{n} 張",', '"po.nPhotos":"{n} 張","po.nVideos":"{n} 個","po.nFiles":"{n} 個",'],
      ['"po.nPhotos":"{n} photos",', '"po.nPhotos":"{n} photos","po.nVideos":"{n} videos","po.nFiles":"{n} files",'],
      ['"po.nPhotos":"{n} 枚",', '"po.nPhotos":"{n} 枚","po.nVideos":"{n} 件","po.nFiles":"{n} 件",'],
      ['"po.nPhotos":"{n} fotos",', '"po.nPhotos":"{n} fotos","po.nVideos":"{n} vídeos","po.nFiles":"{n} archivos",'],
    ],
  },
  {
    name: 'M3b po.top20v（5 语言，跟在 po.top20 后）',
    doneMark: '"po.top20v"',
    // po.top20 是各语言字典的最后一个键，锚点必须带上收尾的 } 或 }});
    patches: [
      ['"po.top20":"体积最大的 20 张合计 {size}"},', '"po.top20":"体积最大的 20 张合计 {size}","po.top20v":"体积最大的 20 个视频合计 {size}"},'],
      ['"po.top20":"體積最大的 20 張合計 {size}"},', '"po.top20":"體積最大的 20 張合計 {size}","po.top20v":"體積最大的 20 個影片合計 {size}"},'],
      ['"po.top20":"Top 20 largest files total {size}"},', '"po.top20":"Top 20 largest files total {size}","po.top20v":"Top 20 largest videos total {size}"},'],
      ['"po.top20":"容量上位 20 枚で合計 {size}"},', '"po.top20":"容量上位 20 枚で合計 {size}","po.top20v":"容量上位 20 本の動画で合計 {size}"},'],
      ['"po.top20":"Las 20 más pesadas suman {size}"}});', '"po.top20":"Las 20 más pesadas suman {size}","po.top20v":"Los 20 vídeos más pesados suman {size}"}});'],
    ],
  },
];

// ---- M4：把 M3 的新键接到渲染点 ----
// gt() 里 frames→grayFrames（patch_followup2 只改了记录字段名，这里补齐透传处）
const M4_PATCHES = [
  {
    name: 'M4a gt 透传 grayFrames',
    doneMark: 'video:o.video,grayFrames:o.grayFrames,duration:o.duration,bitrate:o.bitrate,done:!0',
    old: 'video:o.video,frames:o.frames,duration:o.duration,bitrate:o.bitrate,done:!0,handle:e.handle,file:e.file}}',
    new: 'video:o.video,grayFrames:o.grayFrames,duration:o.duration,bitrate:o.bitrate,done:!0,handle:e.handle,file:e.file}}',
  },
  {
    name: 'M4b 分组计数按视图选量词',
    doneMark: 'e(R==="vlarge"?"po.nVideos":R==="all"?"po.nFiles":"po.nPhotos",{',
    old: 'const r=u=>e("po.nPhotos",{n:u.length})+" · "+I(ve(u));',
    new: 'const r=u=>e(R==="vlarge"?"po.nVideos":R==="all"?"po.nFiles":"po.nPhotos",{n:u.length})+" · "+I(ve(u));',
  },
  {
    name: 'M4c Top20 体积条在全部视频视图生效',
    doneMark: '(R==="large"||R==="vlarge")&&Z.length>0',
    old: '),R==="large"&&Z.length>0&&t.jsxs("div",{',
    new: '),(R==="large"||R==="vlarge")&&Z.length>0&&t.jsxs("div",{',
  },
  {
    name: 'M4d Top20 文案按视图切换',
    doneMark: 'children:e(R==="vlarge"?"po.top20v":"po.top20",{',
    old: 'className:"text-[11px] text-gray-500 dark:text-gray-400 mb-1",children:e("po.top20",{',
    new: 'className:"text-[11px] text-gray-500 dark:text-gray-400 mb-1",children:e(R==="vlarge"?"po.top20v":"po.top20",{',
  },
];

// 每种语言必须恰好命中一次，否则整体失败（避免半套语言）。
function applyM3(file, group) {
  let src = fs.readFileSync(file, 'utf8');
  if (src.includes(group.doneMark)) {
    console.log(`SKIP ${group.name}（已是终态）`);
    return true;
  }
  const performed = [];
  for (const [anchor, repl] of group.patches) {
    const count = src.split(anchor).length - 1;
    if (count !== 1) {
      console.error(`FAIL ${group.name}: 锚点 ${anchor} 命中 ${count} 次（应为 1）`);
      return false;
    }
    src = src.replace(anchor, repl);
    performed.push(anchor);
  }
  fs.writeFileSync(file, src, 'utf8');
  console.log(`OK   ${group.name}（${performed.length} 个语言）`);
  return true;
}


// ---- M5：外壳分片隐藏原悬浮坞 ----
const M5_PATCHES = [
  {
    name: 'M5 隐藏站点原悬浮坞',
    doneMark: 'className:"hidden"',
    old: 'className:"fixed bottom-1 left-1/2 -translate-x-1/2 z-50"',
    new: 'className:"hidden"',
  },
];

function apply(file, patches) {
  let src = fs.readFileSync(file, 'utf8');
  const log = [];
  for (const p of patches) {
    if (src.includes(p.doneMark)) {
      log.push(`SKIP ${p.name}（已是终态）`);
      continue;
    }
    const count = src.split(p.old).length - 1;
    if (count !== 1) {
      console.error(`FAIL ${p.name}: 命中数 ${count}（应为 1）——上游分片已变化，需人工核对`);
      return false;
    }
    src = src.replace(p.old, p.new);
    log.push(`OK   ${p.name}`);
  }
  fs.writeFileSync(file, src, 'utf8');
  log.forEach((l) => console.log(l));
  return true;
}

const [, , entryFile, toolFile, wrapperFile, phase] = process.argv;
// 兼容：node patch_manual.js <entry> <tool> [--late] 与
//       node patch_manual.js <entry> <tool> <wrapper> [--late]
let wrapper = null;
let ph = phase;
if (wrapperFile === '--late') { ph = '--late'; }
else if (wrapperFile) { wrapper = wrapperFile; }

if (!entryFile || !toolFile) {
  console.error('用法: node patch_manual.js <entry.js> <tool.js> [wrapper.js] [--late]');
  process.exit(2);
}

let ok = true;
if (ph === '--late') {
  // M4 依赖 patch_frontend.js 引入的 frames 透传行，必须在其之后执行
  ok = apply(toolFile, M4_PATCHES) && ok;
} else {
  ok = apply(entryFile, [{ name: 'M1 返回键 pud-home', old: M1_OLD, new: M1_NEW, doneMark: M1_DONE_MARK }]) && ok;
  ok = apply(toolFile, [{ name: 'M2 pud-home 监听', old: M2_OLD, new: M2_NEW, doneMark: M2_DONE_MARK }]) && ok;
  for (const g of M3_GROUPS) ok = applyM3(toolFile, g) && ok;
  if (wrapper) ok = apply(wrapper, M5_PATCHES) && ok;
}

process.exit(ok ? 0 : 1);
