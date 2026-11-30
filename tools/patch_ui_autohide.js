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
 *   ② 切换瞬间闪一帧横线 + 文字位移
 *      横线的真因：浅色顶栏和胶囊是**同一个 <header> DOM 节点**（React 复用，
 *      实测加 data-marker 切换后标记还在）。浅色顶栏带 border-b、胶囊不带，
 *      而过渡属性实际是 all —— 于是 border-bottom-width 1px→0 也在动画，
 *      中间帧渲染出半像素边框，颜色从米色渐变成近黑，就是那条横线。
 *      （我们注入的 transition-[padding,opacity] 这类任意值类在预构建 CSS 里
 *      并不存在，只有 .duration-300 的 duration 生效，property 退回 all。）
 *      文字位移有两个来源：
 *        纵向：浅色顶栏行高 h-14=56px、胶囊 py-2 撑出 52px，差 2px；
 *        横向：顶栏三列左 80px / 右 32px 不等宽，中间列中心偏到 664，
 *              而胶囊是整条居中 640，切换时横移 24px。
 *      修法：过渡属性用内联 style 写死 opacity（border/高度/背景瞬时切换，
 *            不存在过渡中间帧）；胶囊 header 也用 h-14 与顶栏同行高；
 *            右列补 min-w-20 让三列对称；胶囊内图标与箭头各套 20px 等宽容器。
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

  // ---- L2c：header 固定 56px 高（与浅色顶栏同一行高）+ 只过渡 opacity ----
  /*
   * 这里踩过两个坑，都跟「动画了什么」有关：
   *
   * ① 横线闪帧
   *    浅色顶栏和胶囊是同一个 <header> DOM 节点（React 复用了它，实测加
   *    data-marker 后切换过去标记还在）。浅色顶栏带 border-b，胶囊不带，
   *    于是切过去时 border-bottom-width 1px→0 也在过渡。中间帧渲染出
   *    0.5px 边框，就是用户看到的那条横线，颜色还会从米色渐变成近黑。
   *    根因：过渡属性写成了 all。而我们注入的 transition-[padding,opacity]
   *    这种任意值类**在预构建 CSS 里根本不存在**（站点 CSS 是构建期生成的，
   *    不认新类名），于是只剩 .duration-300 给的 duration，property 退回
   *    继承/默认值 all → 什么都动画。
   *    修法：过渡属性用**内联 style 明确写死 opacity**，不依赖 Tailwind 类。
   *    border / 背景 / 高度因此全部瞬时切换，中间不存在任何过渡帧。
   *
   * ② 文字垂直偏移
   *    浅色顶栏那一行是 h-14（56px），标题按钮 32px 居中 → 文字中心 28px。
   *    胶囊之前用 py-2 撑高 52px，胶囊 36px 居中 → 文字中心 26px。
   *    两个状态差 2px，切换时文字就"跳"一下。
   *    修法：胶囊 header 也用 h-14 + items-center，与浅色顶栏同一行高。
   *    胶囊 36px 在 56px 里居中 → 文字中心也是 28px，两态完全对齐。
   */
  s = mustRep(s,
    'u.jsx("header",{className:`fixed top-0 left-0 right-0 z-50 flex justify-center py-2 pointer-events-none transition-transform duration-300 ${$?"-translate-y-full":"translate-y-0"}`,children:u.jsxs("button",{onClick:()=>xe(!1),',
    'u.jsx("header",{className:`pud-pill-header fixed top-0 left-0 right-0 z-50 flex items-center justify-center h-14 pointer-events-none overflow-hidden ${$||pudHidden?"opacity-0":"opacity-100"} ${pudHidden?"pud-pill-hidden":""}`,style:{transitionProperty:"opacity",transitionDuration:"300ms",transitionTimingFunction:"ease-out"},onMouseEnter:()=>pudSetHover(!0),onMouseLeave:()=>pudSetHover(!1),children:u.jsxs("button",{onClick:()=>xe(!1),',
    'L2c header h-14 + 仅过渡 opacity');
  console.log('OK   L2c header h-14、只过渡 opacity（内联 style，不依赖任意值类）');

  // ---- L2d：胶囊加标记类 ----
  s = mustRep(s,
    'className:`pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',
    'className:`pud-pill pointer-events-auto inline-flex items-center gap-2 px-5 py-2 rounded-full',    'L2d 胶囊标记类');
  console.log('OK   L2d 胶囊标记类');

  // ---- L2e：右侧工具列与左侧等宽，标题才真正居中 ----
  /*
   * 浅色顶栏是三列布局：左 min-w-20(80px) / 中 flex-1 / 右 flex。
   * 左边 80px、右边只有「更多 + 返回」两个 32px 按钮 ≈ 68px，
   * 两侧不等宽 → 中间那列的中心不在 640，实测标题中心 664，偏右 24px。
   * 而胶囊态是整条 flex justify-center，中心正好 640。
   * 于是切换时「照片整理」横向平移 24px——这就是用户看到的文字位移，
   * 也解释了「⋮ 菜单出现/消失」时位置跟着变。
   * 修法：右列补 min-w-20 + justify-end，两侧同宽，中心回到 640。
   */
  s = mustRep(s,
    'u.jsxs("div",{className:"flex items-center gap-1 shrink-0",children:[u.jsx("button",{onClick:()=>{ue(!0)',
    'u.jsxs("div",{className:"flex items-center justify-end gap-1 shrink-0 min-w-20",children:[u.jsx("button",{onClick:()=>{ue(!0)',
    'L2e 右列等宽');
  console.log('OK   L2e 右侧工具列 min-w-20，标题水平居中');

  // ---- L2f：胶囊左右两侧等宽，文字真正水平居中 ----
  /*
   * 胶囊是 inline-flex 居中排布：图标 19.2px + 文字 + 箭头 14px。
   * 左右不对称 → 文字被推向一边。实测浅色态文字中心 632、
   * 胶囊态 634.6，横向差 2.6px，切换时看得见。
   * 修法：图标和箭头各自套一个固定 20px 的居中容器，两侧等宽，
   * 文字中心回到胶囊几何中心。
   */
  s = mustRep(s,
    'draggable:!1}):u.jsx("span",{children:ae?.icon}),u.jsx("span",{children:oe})',
    'draggable:!1}):u.jsx("span",{className:"w-5 flex items-center justify-center shrink-0",children:ae?.icon}),u.jsx("span",{children:oe})',
    'L2f 图标等宽容器');
  console.log('OK   L2f 图标套 20px 居中容器');

  s = mustRep(s,
    'u.jsx("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-3.5 h-3.5 opacity-50",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:u.jsx("polyline",{points:"6 9 12 15 18 9"})})]})}):u.jsxs(u.Fragment',
    'u.jsx("span",{className:"w-5 flex items-center justify-center shrink-0",children:u.jsx("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-3.5 h-3.5 opacity-50",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:u.jsx("polyline",{points:"6 9 12 15 18 9"})})})]})}):u.jsxs(u.Fragment',
    'L2f 箭头等宽容器');
  console.log('OK   L2f 箭头套 20px 居中容器');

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
  // 另外 transition-[padding] 这个任意值类在预构建 CSS 里不存在，
  // 实际生效的是 .duration-300 给的 duration + 默认 property:all。
  // 这里显式换成存在的 transition-all，行为一致但不再依赖不存在的类。
  s = mustRep(s,
    't.jsxs("div",{className:"shrink-0 pt-14 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900",',
    't.jsxs("div",{className:`shrink-0 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 transition-all duration-300 ease-out ${__pudTopHidden?"pt-0":"pt-14"}`,' ,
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
