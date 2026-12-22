/*
 * patch_expand_collapse.js — 阶段 Q：底部栏新增「展开所有 / 关闭所有」按钮
 * ---------------------------------------------------------------------------
 * 参数：node patch_expand_collapse.js <index-Rt5cYZTs.js>
 *
 * 在底部操作栏「清空」按钮后新增两个与「全选/清空」同样式的小按钮：
 *   - 展开所有（po.expandAll）：从折叠集合中移除当前视图全部分组的 key；
 *   - 关闭所有（po.collapseAll）：把当前视图全部分组的 key 加入折叠集合。
 *
 * 作用范围仅限当前打开的功能模块：两个按钮只增删当前视图 sections（ke）
 * 的 key，不会清空或改动其他视图已折叠的 key。因此在一个模块里点展开/关闭
 * 所有，不影响其他模块的标签展开/折叠状态。
 * 5 套语言词典（简/繁/英/日/西）同步新增 po.expandAll / po.collapseAll。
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

const BTN_CLS =
  'px-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800';

const OLD_CLEAR_BTN =
  't.jsx("button",{onClick:()=>B(new Set),className:"px-2 py-1 text-xs rounded border border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800",children:e("po.clearSel")}),';

const NEW_BTNS =
  OLD_CLEAR_BTN +
  `t.jsx("button",{onClick:()=>Se(l=>{const u=new Set(l);ke.forEach(b=>u.delete(b.key));return u}),className:"${BTN_CLS}",children:e("po.expandAll")}),` +
  `t.jsx("button",{onClick:()=>Se(l=>{const u=new Set(l);ke.forEach(b=>u.add(b.key));return u}),className:"${BTN_CLS}",children:e("po.collapseAll")}),`;

// 按语言在 clearSel 后插入两个新 key（源串保证各语言唯一）
const I18N_REPS = [
  [
    '"po.selectAll":"全选","po.clearSel":"清空","po.deleteSel":"删除所选"',
    '"po.selectAll":"全选","po.clearSel":"清空","po.expandAll":"展开所有","po.collapseAll":"关闭所有","po.deleteSel":"删除所选"',
  ],
  [
    '"po.selectAll":"全選","po.clearSel":"清空","po.deleteSel":"刪除所選"',
    '"po.selectAll":"全選","po.clearSel":"清空","po.expandAll":"展開所有","po.collapseAll":"關閉所有","po.deleteSel":"刪除所選"',
  ],
  [
    '"po.selectAll":"Select all","po.clearSel":"Clear","po.deleteSel":"Delete selected"',
    '"po.selectAll":"Select all","po.clearSel":"Clear","po.expandAll":"Expand all","po.collapseAll":"Collapse all","po.deleteSel":"Delete selected"',
  ],
  [
    '"po.selectAll":"すべて選択","po.clearSel":"クリア","po.deleteSel":"選択を削除"',
    '"po.selectAll":"すべて選択","po.clearSel":"クリア","po.expandAll":"すべて展開","po.collapseAll":"すべて折りたたむ","po.deleteSel":"選択を削除"',
  ],
  [
    '"po.selectAll":"Seleccionar todo","po.clearSel":"Limpiar","po.deleteSel":"Borrar selección"',
    '"po.selectAll":"Seleccionar todo","po.clearSel":"Limpiar","po.expandAll":"Expandir todo","po.collapseAll":"Contraer todo","po.deleteSel":"Borrar selección"',
  ],
];

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node patch_expand_collapse.js <index-Rt5cYZTs.js>');
    process.exit(1);
  }
  let s = fs.readFileSync(file, 'utf8');
  s = mustRep(s, OLD_CLEAR_BTN, NEW_BTNS, '底部栏按钮');
  for (const [oldS, newS] of I18N_REPS) {
    s = mustRep(s, oldS, newS, 'i18n ' + newS.slice(-48));
  }
  fs.writeFileSync(file, s, 'utf8');
  console.log('expand/collapse all buttons patch applied');
}

main();
