/*
 * patch_ui_autohide.js — 阶段 L：胶囊默认 + 无悬停自动收起
 * ---------------------------------------------------------------------------
 * L1 compactHeader → !0（默认胶囊）
 * L2 胶囊无悬停 3 秒自动收起：header 收高度 + 胶囊位移淡出，留箭头唤出
 * L3 主容器 pt-14 ↔ pt-0 跟随，内容平滑上移
 *
 * 修复记录（2026-11-30）：
 *   - 胶囊没完全隐藏且与箭头重叠：header 收到 h-0 但带 overflow-visible，
 *     胶囊按钮溢出可见。改为同时让 .pud-pill 位移淡出（CSS 在 bridge 里）。
 *   - 切换瞬间出现一帧横线/文字偏移：h-12 是固定值，而胶囊实际高度由
 *     py-2 + 内容撑开（约 52px），两者不一致导致过渡中途跳变。
 *     改为用 padding 收放（不写死高度），并在收起时加 overflow-hidden。
 *   - 收起时间 5s → 3s。
 */
'use strict';
const fs = require('fs');

function mustRep(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 170)}`);
  return s.replace(from, to);
}

function patchEntry(file) {
  let s = fs.readFileSync(file, 'utf8');

  // ---- L1 ----
  s = mustRep(s,
    'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!1',
    'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!0',
    'L1 默认紧凑');
  console.log('OK   L1 compactHeader → !0');

  // ---- L2a state ----
  s = mustRep(s, '[ie,xe]=j.useState(!1);',
    '[ie,xe]=j.useState(!1);const[pudHidden,pudSetHidden]=j.useState(!1),[pudHover,pudSetHover]=j.useState(!1);',
    'L2a state');
  console.log('OK   L2a state');

  // ---- L2b 3 秒计时 + 广播 ----
  const EF = 'j.useEffect(()=>{document.documentElement.toggleAttribute("data-header-hidden",$)},[$]);';
  s = mustRep(s, EF,
    EF +
    'j.useEffect(()=>{if(!ie||pudHover){pudSetHidden(!1);return;}const __t=setTimeout(()=>pudSetHidden(!0),3e3);return()=>clearTimeout(__t);},[ie,pudHover]);' +
    'j.useEffect(()=>{const __h=ie&&pudHidden;window.__pudTopHiddenNow=__h;try{window.dispatchEvent(new CustomEvent("pud-top-hidden",{detail:{hidden:__h}}))}catch(e){}},[ie,pudHidden]);',
    'L2b 3 秒计时 + 广播');
  console.log('OK   L2b 3 秒计时 + 广播');

  // ---- L2c header 收放 ----
  // 关键：不写死高度（h-12 与实际 52px 不符会跳变），改用 padding + max-h 收放，
  // 并且收起时 overflow-hidden，彻底裁掉溢出的胶囊按钮。
  // 锚点必须是**上游原始文本**——rebuild 每次都从 raw 分片重打补丁链。
  s = mustRep(s,
    'u.jsx("header",{className:`fixed top-0 left-0 right-0 z-50 flex justify-center py-2 pointer-events-none transition-transform duration-300 ${$?"-translate-y-full":"translate-y-0"}`,children:u.jsxs("button",{onClick:()=>xe(!1),',
    'u.jsx("header",{className:`pud-pill-header fixed top-0 left-0 right-0 z-50 flex justify-center pointer-events-none overflow-hidden transition-[padding,opacity] duration-300 ease-out ${$||pudHidden?"py-0 opacity-0":"py-2 opacity-100"} ${pudHidden?"pud-pill-hidden":""}`,onMouseEnter:()=>pudSetHover(!0),onMouseLeave:()=>pudSetHover(!1),children:u.jsxs("button",{onClick:()=>xe(!1),',
    'L2c header 收放');
  console.log('OK   L2c header 收放（padding + overflow-hidden）');

  // ---- L2d 胶囊加标记类 ----
  s = mustRep(s,
    'className:`pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',
    'className:`pud-pill pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',
    'L2d 胶囊标记类');
  console.log('OK   L2d 胶囊标记类');

  for (const keep of ['compactHeader:!0', 'onClick:()=>xe(!0)', 'onClick:()=>xe(!1)', 'pudSetHidden', 'aria-label":M("common.more")', 'aria-label":M("nav.back")']) {
    if (s.indexOf(keep) < 0) throw new Error(`[收尾] 缺少 ${keep}`);
  }

  fs.writeFileSync(file, s);
  console.log(`✓ L1+L2 完成（${s.length} 字节）`);
}

function patchTool(file) {
  let s = fs.readFileSync(file, 'utf8');

  s = mustRep(s,
    't.jsxs("div",{className:"shrink-0 pt-14 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",',
    't.jsxs("div",{className:`shrink-0 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 transition-[padding] duration-300 ease-out ${__pudTopHidden?"pt-0":"pt-14"}`,' +
    'L3 主容器间距跟随');
  console.log('OK   L3 主容器 pt 跟随');

  s = mustRep(s,
    'function Lo(){const e=Bt(),{lang:o}=Pt(),{toast:a}=_t(),',
    'function Lo(){const[__pudTopHidden,__pudSetTopHidden]=d.useState(!!window.__pudTopHiddenNow);' +
    'd.useEffect(()=>{const __f=__e=>__pudSetTopHidden(!!(__e&&__e.detail&&__e.detail.hidden));return window.addEventListener("pud-top-hidden",__f),()=>window.removeEventListener("pud-top-hidden",__f)},[]);' +
    'const e=Bt(),{lang:o}=Pt(),{toast:a}=_t(),',
    'L3 订阅状态');
  console.log('OK   L3 订阅收起事件');

  fs.writeFileSync(file, s);
  console.log(`✓ L3 完成（${s.length} 字节）`);
}

function main() {
  const entry = process.argv[2], tool = process.argv[3];
  if (!entry || !tool) { console.error('用法：node patch_ui_autohide.js <entry> <tool>'); process.exit(1); }
  for (const f of [entry, tool]) if (!fs.existsSync(f)) { console.error('✗ 不存在：' + f); process.exit(1); }
  patchEntry(entry);
  patchTool(tool);
}

main();
