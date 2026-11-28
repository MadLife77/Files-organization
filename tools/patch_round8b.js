/* 前端补丁第八轮 B：帮助按钮改为白底黑字 + 3px 黑轮廓 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'B1 帮助按钮白底黑字+3px黑轮廓',
    old: 'className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-gray-600/85 text-white shadow-lg flex items-center justify-center text-xl"',
    nw: 'className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-white text-black shadow-lg flex items-center justify-center text-xl",style:{outline:"3px solid #000",outlineOffset:"2px"}'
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
console.log('round8B applied');
