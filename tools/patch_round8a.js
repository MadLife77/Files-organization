/* 前端补丁第八轮 A（修正版）：胶囊顶栏移除 + 指南页精简 + 免费使用改名 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'A1 固定胶囊顶栏（最小化功能）整体移除',
    old: 'ie&&oe?u.jsx("header",{',
    nw: '!1&&u.jsx("header",{'
  },
  {
    name: 'A2 指南页反馈卡移除',
    old: 'u.jsxs("section",{className:"rounded-2xl bg-gray-900 dark:bg-gray-800/60 dark:border dark:border-gray-700 p-10 text-center text-white"',
    nw: '!1&&u.jsxs("section",{className:"rounded-2xl bg-gray-900 dark:bg-gray-800/60 dark:border dark:border-gray-700 p-10 text-center text-white"'
  },
  {
    name: 'A3 指南页底部链接容器（footer）移除',
    old: 'u.jsxs("footer",{className:"flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400"',
    nw: '!1&&u.jsxs("footer",{className:"flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400"'
  },
  {
    name: 'A4 指南页「浏览全部」按钮移除',
    old: 'u.jsx(ze,{to:b||"/",className:`inline-flex items-center gap-1.5 px-5 py-3.5',
    nw: '!1&&u.jsx(ze,{to:b||"/",className:`inline-flex items-center gap-1.5 px-5 py-3.5'
  },
  { name: 'A5 zh 免费使用→返回首页', old: '"seo.useFree":"免费使用"', nw: '"seo.useFree":"返回首页"' },
  { name: 'A6 zhHant', old: '"seo.useFree":"免費使用"', nw: '"seo.useFree":"返回首頁"' },
  { name: 'A7 en', old: '"seo.useFree":"Use Free"', nw: '"seo.useFree":"Back to home"' },
  { name: 'A8 ja', old: '"seo.useFree":"無料で使う"', nw: '"seo.useFree":"ホームに戻る"' },
  { name: 'A9 es', old: '"seo.useFree":"Usar gratis"', nw: '"seo.useFree":"Volver al inicio"' }
];
let failed = [];
for (const p of patches) {
  const count = src.split(p.old).length - 1;
  if (count !== 1) { failed.push(p.name + ' count=' + count); continue; }
  src = src.replace(p.old, p.nw);
}
if (failed.length) { console.error('FAILED: ' + failed.join('; ')); process.exit(1); }
fs.writeFileSync(file, src, 'utf8');
console.log('round8A-fixed applied');
