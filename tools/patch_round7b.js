/* 前端补丁第七轮 B：外壳分片 —— 悬浮坞只留帮助按钮并常驻 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'B1 隐藏原悬浮坞',
    old: 'className:"fixed bottom-1 left-1/2 -translate-x-1/2 z-50"',
    nw: 'className:"hidden"'
  },
  {
    name: 'B2 插入常驻帮助按钮（右下角，跳指南页）',
    old: 'children:[n,!b&&r.jsxs("div",{ref:A,',
    nw: 'children:[n,!b&&r.jsx(re,{to:c(`/${f}/guide`),className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full flex items-center justify-center bg-gray-600/85 text-white hover:bg-gray-700 dark:bg-gray-200/90 dark:text-gray-800 dark:hover:bg-white shadow-lg",title:e("common.help"),"aria-label":e("common.help"),children:r.jsx("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-5 h-5",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",children:r.jsxs("g",{strokeLinecap:"round",strokeLinejoin:"round",children:[r.jsx("circle",{cx:"12",cy:"12",r:"10"}),r.jsx("path",{d:"M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"}),r.jsx("line",{x1:"12",y1:"17",x2:"12.01",y2:"17"})])})}),!b&&r.jsxs("div",{ref:A,'
  }
];
let failed = [];
for (const p of patches) {
  const count = src.split(p.old).length - 1;
  if (count !== 1) { failed.push(p.name + ' count=' + count); continue; }
  src = src.replace(p.old, p.nw);
}
if (failed.length) { console.error('FAILED: ' + failed.join('; ')); process.exit(1); }
fs.writeFileSync(file, src, 'utf8');
console.log('round7B applied');
