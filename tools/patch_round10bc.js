const fs = require('fs');
const tp = process.argv[2], ef = process.argv[3];
let s = fs.readFileSync(tp, 'utf8');
const old = 'children:[n,!b&&r.jsx(re,{to:c(`/${f}/guide`),className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-white text-black shadow-lg flex items-center justify-center text-xl",style:{outline:"3px solid #000",outlineOffset:"2px"},title:e("common.help"),"aria-label":e("common.help"),children:"❓"}),!b&&r.jsxs("div",{ref:A,';
const count = s.split(old).length - 1;
if (count !== 1) { console.error('W1 count=' + count); process.exit(1); }
s = s.replace(old, 'children:[n,!b&&r.jsxs("div",{ref:A,');
fs.writeFileSync(tp, s, 'utf8');
console.log('W1 applied (❓ 从外壳移除)');
let e = fs.readFileSync(ef, 'utf8');
const oe = 'u.jsx("button",{onClick:()=>history.back(),className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]})})';
const c2 = e.split(oe).length - 1;
if (c2 !== 1) { console.error('E1 count=' + c2); process.exit(1); }
e = e.replace(oe, 'location.pathname.includes("/guide")?u.jsx(ze,{to:"/zh/photo-organizer",className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]}):null');
fs.writeFileSync(ef, e, 'utf8');
console.log('E1 applied (← 仅指南页显示，点击回首页)');
