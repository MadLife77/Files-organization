/* 前端补丁第七轮 A：入口分片 —— 顶栏精简 + ⋮ 菜单改右侧侧边栏 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'A1 删除左上 logo 链接（跳首页）→ 占位',
    old: 'u.jsx(ze,{to:C("/"),className:"flex items-center shrink-0",children:u.jsx("img",{src:m,alt:"pudone!",className:"h-8 max-w-40 object-contain"})})',
    nw: 'u.jsx("div",{className:"flex items-center shrink-0"})'
  },
  {
    name: 'A2 删除分享按钮',
    old: 'u.jsx("button",{onClick:()=>{Wt("share_open",{tool_id:Q??"home"}),Ht(!0)},className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.share"),title:M("common.share"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("circle",{cx:"18",cy:"5",r:"3"}),u.jsx("circle",{cx:"6",cy:"12",r:"3"}),u.jsx("circle",{cx:"18",cy:"19",r:"3"}),u.jsx("line",{x1:"8.59",y1:"13.51",x2:"15.42",y2:"17.49"}),u.jsx("line",{x1:"15.41",y1:"6.51",x2:"8.59",y2:"10.49"})]})}),',
    nw: ''
  },
  {
    name: 'A3 删除全屏按钮',
    old: 'u.jsx("button",{onClick:pr,className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.fullscreen"),title:M("common.fullscreen"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M8 3H5a2 2 0 0 0-2 2v3"}),u.jsx("path",{d:"M21 8V5a2 2 0 0 0-2-2h-3"}),u.jsx("path",{d:"M3 16v3a2 2 0 0 0 2 2h3"}),u.jsx("path",{d:"M16 21h3a2 2 0 0 0 2-2v-3"})]})}),',
    nw: ''
  },
  {
    name: 'A4 中心标题按钮点击功能删除',
    old: 'onClick:()=>xe(!0),',
    nw: ''
  },
  {
    name: 'A5 ⋮ 菜单 → 右侧侧边栏（容器+面板）',
    old: 'className:"fixed inset-0 z-100 flex items-center justify-center bg-black/40 backdrop-blur-sm",onClick:()=>{ue(!1),Pe(!1)},children:u.jsxs("div",{className:"bg-[var(--color-surface)] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 w-70 p-5 space-y-3"',
    nw: 'className:"fixed inset-0 z-100 flex justify-end bg-black/30",onClick:()=>{ue(!1),Pe(!1)},children:u.jsxs("div",{className:"bg-[var(--color-surface)] shadow-2xl border-l border-gray-200 dark:border-gray-700 w-70 h-full p-5 space-y-3 overflow-y-auto"'
  },
  {
    name: 'A6 删除「加入我的」菜单项',
    old: 'Q&&u.jsxs("button",{onClick:()=>{d(Q,"menu"),ue(!1)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:`text-lg w-5 text-center shrink-0 font-bold ${Z?"text-red-500":""}`,children:Z?"♥":"♡"}),u.jsx("span",{className:"text-sm font-medium",children:M(Z?"common.inMy":"common.addToMy")})]}),',
    nw: ''
  },
  {
    name: 'A7 删除「反馈」菜单项',
    old: 'u.jsxs("button",{onClick:()=>{ue(!1),fa(!0)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:"text-lg w-5 text-center shrink-0",children:"💬"}),u.jsx("span",{className:"text-sm font-medium",children:M("common.feedback")})]}),',
    nw: ''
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
console.log('round7A applied');
