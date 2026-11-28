const fs = require('fs');
const ef = process.argv[2];
let e = fs.readFileSync(ef, 'utf8');
const oe = 'u.jsx("button",{onClick:()=>history.back(),className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]})})';
const c2 = e.split(oe).length - 1;
if (c2 !== 1) { console.error('E1 count=' + c2); process.exit(1); }
e = e.replace(oe, 'location.pathname.includes("/guide")?u.jsx(ze,{to:"/zh/photo-organizer",className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("nav.back"),title:M("nav.back"),children:u.jsxs("svg",{xmlns:"http://www.w3.org/2000/svg",className:"w-4 h-4",viewBox:"0 0 24 24",fill:"none",stroke:"currentColor",strokeWidth:"2",strokeLinecap:"round",strokeLinejoin:"round",children:[u.jsx("path",{d:"M19 12H5"}),u.jsx("path",{d:"M12 19l-7-7 7-7"})]}):null');
fs.writeFileSync(ef, e, 'utf8');
console.log('E1 applied (← 仅指南页 + 点击回首页)');
