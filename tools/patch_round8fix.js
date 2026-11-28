const fs = require('fs');
const ef = process.argv[2], tp = process.argv[3];
let s1 = fs.readFileSync(ef, 'utf8');
const p1 = { name: 'A1-fix 胶囊顶栏条件中性化（保留三元结构）', old: '!1&&u.jsx("header",{', nw: '!1?u.jsx("header",{' };
const c1 = s1.split(p1.old).length - 1;
if (c1 !== 1) { console.error('A1-fix count=' + c1); process.exit(1); }
s1 = s1.replace(p1.old, p1.nw);
fs.writeFileSync(ef, s1, 'utf8');
console.log('A1-fix applied');
let s2 = fs.readFileSync(tp, 'utf8');
const p2 = { name: 'B1 帮助按钮白底黑字+3px黑轮廓', old: 'className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-gray-600/85 text-white shadow-lg flex items-center justify-center text-xl"', nw: 'className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-white text-black shadow-lg flex items-center justify-center text-xl",style:{outline:"3px solid #000",outlineOffset:"2px"}' };
const c2 = s2.split(p2.old).length - 1;
if (c2 !== 1) { console.error('B1 count=' + c2); process.exit(1); }
s2 = s2.replace(p2.old, p2.nw);
fs.writeFileSync(tp, s2, 'utf8');
console.log('B1 applied');
