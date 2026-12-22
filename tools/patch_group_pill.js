/*
 * patch_group_pill.js — 阶段 P：分组标题悬停胶囊样式
 * ---------------------------------------------------------------------------
 * 参数：node patch_group_pill.js <index-Rt5cYZTs.js>
 *
 * 默认态保持原有分组标题样式：透明背景、黑色标题文字（深色模式浅色文字）、
 * 14px 半粗体，右侧数量/体积说明仍为胶囊外灰色文本，点击与悬停都不受影响。
 *
 * 仅当鼠标实际悬停在标题按钮上时才呈现胶囊：橙色背景（orange-600）、白色
 * 文字、圆角 9999px 与 orange-300 外圈描边（2px offset），与顶部视图标签
 * 风格一致；键盘 focus-visible 同样显示外圈描边。其他区域、说明文字与顶部
 * 标签均不发生变化。
 * 所有视图（时间轴/重复照片/相似照片/重复视频/模糊低质及其标签分组/体积最大
 * 等）的分组标题都由 Wt 组件渲染，因此一处修改即可覆盖全部模块。
 */
'use strict';
const fs = require('fs');

function mustRep(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) {
    throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 180)}`);
  }
  return src.replace(from, to);
}

const OLD_HEADER =
  't.jsxs("button",{onClick:()=>c(m.section.key),className:"flex items-center gap-1.5 text-sm font-semibold text-gray-800 dark:text-gray-100 hover:text-orange-600 dark:hover:text-orange-400 min-w-0",children:[t.jsx("span",{className:`transition-transform ${p.has(m.section.key)?"-rotate-90":""}`,children:"▾"}),t.jsx("span",{className:"truncate",children:m.section.title})]}),m.section.sub&&t.jsx("span",{className:"text-xs text-gray-500 dark:text-gray-400 shrink-0",children:m.section.sub})';

const NEW_HEADER =
  't.jsxs("button",{onClick:()=>c(m.section.key),className:"inline-flex items-center gap-1.5 min-w-0 px-1.5 py-0.5 rounded-full bg-transparent text-gray-800 dark:text-gray-100 text-sm font-semibold transition-all hover:bg-orange-600 hover:text-white hover:shadow-sm hover:ring-2 ring-orange-300 ring-offset-2 dark:ring-offset-gray-900 focus-visible:outline-none focus-visible:ring-2",children:[t.jsx("span",{className:`shrink-0 transition-transform ${p.has(m.section.key)?"-rotate-90":""}`,children:"▾"}),t.jsx("span",{className:"truncate",children:m.section.title})]}),m.section.sub&&t.jsx("span",{className:"text-xs text-gray-500 dark:text-gray-400 shrink-0",children:m.section.sub})';

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node patch_group_pill.js <index-Rt5cYZTs.js>');
    process.exit(1);
  }
  let s = fs.readFileSync(file, 'utf8');
  s = mustRep(s, OLD_HEADER, NEW_HEADER, '分组标题胶囊样式');
  fs.writeFileSync(file, s, 'utf8');
  console.log('group pill style patch applied');
}

main();
