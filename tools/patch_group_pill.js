/*
 * patch_group_pill.js — 阶段 P：所有视图的分组标题统一为橙胶囊组件
 * ---------------------------------------------------------------------------
 * 参数：node patch_group_pill.js <index-Rt5cYZTs.js>
 *
 * 原分组标题是「▾ + 标题」纯文本按钮，右侧跟灰色说明文字；现仅把标题本身
 * 改为与顶部视图标签一致的橙底白字胶囊（圆角、字号、内边距与顶部胶囊保持
 * 一致），右侧数量/体积说明保持原灰色文本并留在胶囊外，点击与悬停都不受
 * 胶囊样式影响。
 *
 * 悬停仅作用于标题胶囊：背景加深为 orange-600，并出现 orange-300 外圈圆角
 * 描边（ring + offset）；键盘 focus-visible 同样显示外圈描边；深色模式
 * offset 跟随深色背景。其他区域与顶部标签不发生变化。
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
  't.jsxs("button",{onClick:()=>c(m.section.key),className:"inline-flex items-center gap-1.5 min-w-0 px-3 py-1 rounded-full bg-orange-500 text-white text-xs font-medium shadow-sm transition-all hover:bg-orange-600 hover:ring-2 ring-orange-300 ring-offset-2 dark:ring-offset-gray-900 focus-visible:outline-none focus-visible:ring-2",children:[t.jsx("span",{className:`shrink-0 transition-transform ${p.has(m.section.key)?"-rotate-90":""}`,children:"▾"}),t.jsx("span",{className:"truncate",children:m.section.title})]}),m.section.sub&&t.jsx("span",{className:"text-xs text-gray-500 dark:text-gray-400 shrink-0",children:m.section.sub})';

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
