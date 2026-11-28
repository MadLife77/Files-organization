/* 入口分片最终补丁（基于纯净文件）：顶栏精简 + ⋮ 侧边栏 + 指南页精简 + 免费使用改名 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'P1 ⋮菜单→右侧抽屉',
    old: '"fixed inset-0 z-100 flex items-center justify-center bg-black/40 backdrop-blur-sm",onClick:()=>{ue(!1),Pe(!1)},children:u.jsxs("div",{className:"bg-[var(--color-surface)] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 w-70 p-5 space-y-3"',
    nw: '"fixed inset-0 z-100 flex justify-end bg-black/30",onClick:()=>{ue(!1),Pe(!1)},children:u.jsxs("div",{className:"bg-[var(--color-surface)] shadow-2xl border-l border-gray-200 dark:border-gray-700 w-70 h-full p-5 space-y-3 overflow-y-auto"'
  },
  {
    name: 'P2 加入我的菜单项移除',
    old: 'Q&&u.jsxs("button",{onClick:()=>{d(Q,"menu"),ue(!1)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:`text-lg w-5 text-center shrink-0 font-bold ${Z?"text-red-500":""}`,children:Z?"♥":"♡"}),u.jsx("span",{className:"text-sm font-medium",children:M(Z?"common.inMy":"common.addToMy")})]}),',
    nw: ''
  },
  {
    name: 'P3 反馈菜单项移除',
    old: 'u.jsxs("button",{onClick:()=>{ue(!1),fa(!0)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:"text-lg w-5 text-center shrink-0",children:"💬"}),u.jsx("span",{className:"text-sm font-medium",children:M("common.feedback")})]}),',
    nw: ''
  },
  {
    name: 'P4 分享按钮移除',
    old: 'u.jsx("button",{onClick:()=>{Wt("share_open",{tool_id:Q??"home"}),Ht(!0)},className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.share"),title:M("common.share"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("circle",{cx:"18",cy:"5",r:"3"}),u.jsx("circle",{cx:"6",cy:"12",r:"3"}),u.jsx("circle",{cx:"18",cy:"19",r:"3"}),u.jsx("line",{x1:"8.59",y1:"13.51",x2:"15.42",y2:"17.49"}),u.jsx("line",{x1:"15.41",y1:"6.51",x2:"8.59",y2:"10.49"})]})}),',
    nw: ''
  },
  {
    name: 'P5 全屏按钮移除',
    old: 'u.jsx("button",{onClick:pr,className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.fullscreen"),title:M("common.fullscreen"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M8 3H5a2 2 0 0 0-2 2v3"}),u.jsx("path",{d:"M21 8V5a2 2 0 0 0-2-2h-3"}),u.jsx("path",{d:"M3 16v3a2 2 0 0 0 2 2h3"}),u.jsx("path",{d:"M16 21h3a2 2 0 0 0 2-2v-3"})]})}),',
    nw: ''
  },
  {
    name: 'P6 胶囊顶栏（最小化）移除',
    old: 'ie&&oe?u.jsx("header",{',
    nw: '!1?u.jsx("header",{'
  },
  {
    name: 'P7 logo 移除',
    old: 'u.jsx(ze,{to:C("/"),className:"flex items-center shrink-0",children:u.jsx("img",{src:m,alt:"pudone!",className:"h-8 max-w-40 object-contain"})})',
    nw: 'u.jsx("div",{className:"flex items-center shrink-0"})'
  },
  {
    name: 'P8 中心按钮点击功能移除',
    old: 'onClick:()=>xe(!0),',
    nw: ''
  },
  {
    name: 'P9 返回按钮插入（仅指南页显示，点击回首页）',
    old: 'children:[u.jsx("circle",{cx:"12",cy:"5",r:"1"}),u.jsx("circle",{cx:"12",cy:"12",r:"1"}),u.jsx("circle",{cx:"12",cy:"19",r:"1"})]})})]})',
    nw: 'children:[u.jsx("circle",{cx:"12",cy:"5",r:"1"}),u.jsx("circle",{cx:"12",cy:"12",r:"1"}),u.jsx("circle",{cx:"12",cy:"19",r:"1"})]}),location.pathname.includes("/guide")?u.jsx(ze,{to:"/zh/photo-organizer",className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]}):null]})'
  },
  {
    name: 'P10 指南页反馈卡移除',
    old: 'u.jsxs("section",{className:"rounded-2xl bg-gray-900 dark:bg-gray-800/60 dark:border dark:border-gray-700 p-10 text-center text-white"',
    nw: '!1&&u.jsxs("section",{className:"rounded-2xl bg-gray-900 dark:bg-gray-800/60 dark:border dark:border-gray-700 p-10 text-center text-white"'
  },
  {
    name: 'P11 指南页底部链接容器移除',
    old: 'u.jsxs("footer",{className:"flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400"',
    nw: '!1&&u.jsxs("footer",{className:"flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400"'
  },
  {
    name: 'P12 指南页浏览全部移除',
    old: 'u.jsx(ze,{to:b||"/",className:`inline-flex items-center gap-1.5 px-5 py-3.5',
    nw: '!1&&u.jsx(ze,{to:b||"/",className:`inline-flex items-center gap-1.5 px-5 py-3.5'
  }
];
let failed = [];
for (const p of patches) {
  const count = src.split(p.old).length - 1;
  if (count !== 1) { failed.push(p.name + ' count=' + count); continue; }
  src = src.replace(p.old, p.nw);
}
const renames = [
  ['seo.useFree', ['返回首页', '返回首頁', 'Back to home', 'ホームに戻る', 'Volver al inicio']]
];
for (const [key, vals] of renames) {
  let i = 0;
  src = src.replace(new RegExp('"' + key + '":"[^"]*"', 'g'), function () {
    return '"' + key + '":"' + (vals[i++] || '') + '"';
  });
}
if (failed.length) { console.error('FAILED: ' + failed.join('; ')); process.exit(1); }
fs.writeFileSync(file, src, 'utf8');
console.log('final entry patches applied');
