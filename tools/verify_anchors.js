/* 锚点验证：在纯净入口上核对每个补丁的命中数 */
const fs = require('fs');
const src = fs.readFileSync(process.argv[2], 'utf8');
const anchors = {
  'A-drawer ⋮菜单→右侧抽屉': '"fixed inset-0 z-100 flex items-center justify-center bg-black/40 backdrop-blur-sm",onClick:()=>{ue(!1),Pe(!1)},children:u.jsxs("div",{className:"bg-[var(--color-surface)] rounded-2xl shadow-2xl border border-gray-200 dark:border-gray-700 w-70 p-5 space-y-3"',
  'B-加入我的 移除': 'Q&&u.jsxs("button",{onClick:()=>{d(Q,"menu"),ue(!1)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:`text-lg w-5 text-center shrink-0 font-bold ${Z?"text-red-500":""}`,children:Z?"♥":"♡"}),u.jsx("span",{className:"text-sm font-medium",children:M(Z?"common.inMy":"common.addToMy")})]}),',
  'C-反馈 移除': 'u.jsxs("button",{onClick:()=>{ue(!1),fa(!0)},className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[u.jsx("span",{className:"text-lg w-5 text-center shrink-0",children:"💬"}),u.jsx("span",{className:"text-sm font-medium",children:M("common.feedback")})]}),',
  'D-分享按钮 移除': 'u.jsx("button",{onClick:()=>{Wt("share_open",{tool_id:Q??"home"}),Ht(!0)},className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.share"),title:M("common.share"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("circle",{cx:"18",cy:"5",r:"3"}),u.jsx("circle",{cx:"6",cy:"12",r:"3"}),u.jsx("circle",{cx:"18",cy:"19",r:"3"}),u.jsx("line",{x1:"8.59",y1:"13.51",x2:"15.42",y2:"17.49"}),u.jsx("line",{x1:"15.41",y1:"6.51",x2:"8.59",y2:"10.49"})]})}),',
  'E-全屏按钮 移除': 'u.jsx("button",{onClick:pr,className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.fullscreen"),title:M("common.fullscreen"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M8 3H5a2 2 0 0 0-2 2v3"}),u.jsx("path",{d:"M21 8V5a2 2 0 0 0-2-2h-3"}),u.jsx("path",{d:"M3 16v3a2 2 0 0 0 2 2h3"}),u.jsx("path",{d:"M16 21h3a2 2 0 0 0 2-2v-3"})]})}),',
  'F-胶囊顶栏 移除': 'ie&&oe?u.jsx("header",{',
  'G-logo 移除': 'u.jsx(ze,{to:C("/"),className:"flex items-center shrink-0",children:u.jsx("img",{src:m,alt:"pudone!",className:"h-8 max-w-40 object-contain"})})',
  'H-中心按钮点击 移除': 'onClick:()=>xe(!0),',
  'I-←按钮插入点': 'children:[u.jsx("circle",{cx:"12",cy:"5",r:"1"}),u.jsx("circle",{cx:"12",cy:"12",r:"1"}),u.jsx("circle",{cx:"12",cy:"19",r:"1"})]})})]})',
  'J-反馈卡 移除': 'u.jsxs("section",{className:"rounded-2xl bg-gray-900 dark:bg-gray-800/60 dark:border dark:border-gray-700 p-10 text-center text-white"',
  'K-底部链接容器 移除': 'u.jsxs("footer",{className:"flex flex-col sm:flex-row items-center justify-between gap-4 pt-4 border-t border-gray-200 dark:border-gray-800 text-sm text-gray-500 dark:text-gray-400"',
  'L-浏览全部 移除': 'u.jsx(ze,{to:b||"/",className:`inline-flex items-center gap-1.5 px-5 py-3.5'
};
for (const [name, a] of Object.entries(anchors)) {
  const c = src.split(a).length - 1;
  console.log((c === 1 ? 'OK  ' : 'BAD ') + c + '  ' + name);
}
console.log('--- i18n 计数 ---');
for (const k of ['po.view.large', 'po.view.vlarge', 'po.view.all', 'seo.useFree']) {
  const c = src.split('"' + k + '":"').length - 1;
  console.log(c + '  ' + k);
}
