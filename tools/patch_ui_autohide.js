/*
 * patch_ui_autohide.js — 阶段 L：胶囊默认 + 3 秒无悬停自动收起
 * ---------------------------------------------------------------------------
 * L1 compactHeader → !0（默认胶囊）
 * L2 胶囊 3 秒无悬停自动收起：header 收放 + 胶囊位移淡出，留箭头唤出
 * L3 主容器 pt-14 ↔ pt-0 跟随，内容平滑上移
 *
 * 三个已修 bug（2026-11-30 第二轮）：
 *   ① 收起后胶囊没完全隐藏、与箭头重叠
 *      原因：header 收到 h-0 但 overflow-visible，胶囊按钮只是位移仍溢出可见。
 *      修法：收起时 overflow-hidden 裁掉溢出 + 胶囊自身位移淡出。
 *   ② 切换瞬间闪一帧横线、文字偏移
 *      原因：h-12 是写死的固定高度，胶囊实际由 py-2+内容撑开约 52px，
 *            两者不一致 → 过渡中途高度跳变，边框露出来像一条横线。
 *      修法：不写死高度，改用 padding 收放（py-2 ↔ py-0），高度由内容自然决定。
 *   ③ 自动收起时间 5s → 3s。
 *
 * 另一个必须记住的坑：
 *   mustRep(s, from, to, label) 的 label 是**第 4 个参数**，
 *   写成 '...' + 'L3 主容器间距跟随' 会把 label 拼进代码字符串里，
 *   产出的 JS 语法错误 → 整个照片整理组件加载失败 → 页面白屏只显示
 *   "Loading... / Reload"（站点的 ErrorBoundary 兜底）。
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

  // ---- L1：默认紧凑 ----
  s = mustRep(s,
    'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!1',
    'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!0',
    'L1 默认紧凑');
  console.log('OK   L1 compactHeader → !0');

  // ---- L2a：state ----
  s = mustRep(s, '[ie,xe]=j.useState(!1);',
    '[ie,xe]=j.useState(!1);const[pudHidden,pudSetHidden]=j.useState(!1),[pudHover,pudSetHover]=j.useState(!1);',
    'L2a state');
  console.log('OK   L2a state');

  // ---- L2b：3 秒计时 + 状态广播 ----
  const EF = 'j.useEffect(()=>{document.documentElement.toggleAttribute("data-header-hidden",$)},[$]);';
  s = mustRep(s, EF,
    EF +
    'j.useEffect(()=>{if(!ie||pudHover){pudSetHidden(!1);return;}const __t=setTimeout(()=>pudSetHidden(!0),3e3);return()=>clearTimeout(__t);},[ie,pudHover]);' +
    'j.useEffect(()=>{const __h=ie&&pudHidden;window.__pudTopHiddenNow=__h;try{window.dispatchEvent(new CustomEvent("pud-top-hidden",{detail:{hidden:__h}}))}catch(e){}},[ie,pudHidden]);',
    'L2b 3 秒计时 + 广播');
  console.log('OK   L2b 3 秒计时 + 广播');

  // ---- L2c：header 用 padding 收放（不写死高度）+ 收起时裁掉溢出 ----
  // 关键：不用 h-12。胶囊实际高度 = py-2 + 内容 ≈ 52px，
  // 写死 h-12（48px）会让过渡中途高度突变，边框露出来像横线。
  s = mustRep(s,
    'u.jsx("header",{className:`fixed top-0 left-0 right-0 z-50 flex justify-center py-2 pointer-events-none transition-transform duration-300 ${$?"-translate-y-full":"translate-y-0"}`,children:u.jsxs("button",{onClick:()=>xe(!1),',
    'u.jsx("header",{className:`pud-pill-header fixed top-0 left-0 right-0 z-50 flex justify-center pointer-events-none overflow-hidden transition-[padding,opacity] duration-300 ease-out ${$||pudHidden?"py-0 opacity-0":"py-2 opacity-100"} ${pudHidden?"pud-pill-hidden":""}`,onMouseEnter:()=>pudSetHover(!0),onMouseLeave:()=>pudSetHover(!1),children:u.jsxs("button",{onClick:()=>xe(!1),',
    'L2c header padding 收放');
  console.log('OK   L2c header padding 收放（不写死高度）');

  // ---- L2d：胶囊加标记类 ----
  s = mustRep(s,
    'className:`pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',
    'className:`pud-pill pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',
    'L2d 胶囊标记类');
  console.log('OK   L2d 胶囊标记类');

  // ---- 收尾 ----
  for (const keep of ['compactHeader:!0', 'onClick:()=>xe(!0)', 'onClick:()=>xe(!1)',
                      'pudSetHidden', 'pud-pill-header', 'pud-pill-hidden',
                      'aria-label":M("common.more")', 'aria-label":M("nav.back")']) {
    if (s.indexOf(keep) < 0) throw new Error(`[收尾] 缺少 ${keep}`);
  }

  fs.writeFileSync(file, s);
  console.log(`✓ L1+L2 完成（${s.length} 字节）`);
}

function patchTool(file) {
  let s = fs.readFileSync(file, 'utf8');

  // 注意：label 必须是第 4 个参数，不能拼进字符串
  s = mustRep(s,
    't.jsxs("div",{className:"shrink-0 pt-14 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",',
    't.jsxs("div",{className:`shrink-0 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 transition-[padding] duration-300 ease-out ${__pudTopHidden?"pt-0":"pt-14"}`,' ,
    'L3 主容器间距跟随');
  console.log('OK   L3 主容器 pt 跟随');

  s = mustRep(s,
    'function Lo(){const e=Bt(),{lang:o}=Pt(),{toast:a}=_t(),',
    'function Lo(){const[__pudTopHidden,__pudSetTopHidden]=d.useState(!!window.__pudTopHiddenNow);' +
    'd.useEffect(()=>{const __f=__e=>__pudSetTopHidden(!!(__e&&__e.detail&&__e.detail.hidden));return window.addEventListener("pud-top-hidden",__f),()=>window.removeEventListener("pud-top-hidden",__f)},[]);' +
    'const e=Bt(),{lang:o}=Pt(),{toast:a}=_t(),',
    'L3 订阅收起事件');
  console.log('OK   L3 订阅收起事件');

  // 语法自检：确保没有把中文 label 拼进代码
  if (/pt-14"\}`,/.test(s) && /pt-14"\}`,L/.test(s)) {
    throw new Error('[自检] label 被拼进了 className，会产生语法错误');
  }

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
