/* 修复入口分片：整体重建 ⋮ 按钮区域（⋮ + ← 三元 + 容器闭合） */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const startAnchor = 'u.jsx("button",{onClick:()=>ue(!0),';
const endAnchor = ']})]},K&&';
const si = src.indexOf(startAnchor);
const ei = src.indexOf(endAnchor, si);
if (si < 0 || ei < 0) { console.error('anchors not found', si, ei); process.exit(1); }
const correct = 'u.jsx("button",{onClick:()=>ue(!0),className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.more"),title:M("common.more"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("circle",{cx:"12",cy:"5",r:"1"}),u.jsx("circle",{cx:"12",cy:"12",r:"1"}),u.jsx("circle",{cx:"12",cy:"19",r:"1"})]})}),location.pathname.includes("/guide")?u.jsx(ze,{to:"/zh/photo-organizer",className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]}):null]})]},K&&';
src = src.slice(0, si) + correct + src.slice(ei + endAnchor.length);
fs.writeFileSync(file, src, 'utf8');
console.log('region rebuilt, bytes:', src.length);
