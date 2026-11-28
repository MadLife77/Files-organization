/* 补丁第六轮：双击与详情预览对所有类型（图片+视频）接入系统默认应用 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'F1 单元格双击全类型→系统应用',
    old: 'onOpen:r=>{const vr=Pe.get(r);if(vr&&vr.video&&window.__pudOpen){window.__pudOpen.open(vr.handle&&vr.handle.__poPath||vr.file&&vr.file.__poPath||r);return}L(r),V(Math.max(0,A.indexOf(r)))},',
    nw: 'onOpen:r=>{const vr=Pe.get(r);const vp=vr&&(vr.handle&&vr.handle.__poPath||vr.file&&vr.file.__poPath)||r;window.__pudOpen&&window.__pudOpen.open(vp)},'
  },
  {
    name: 'F2 详情预览按钮全类型→系统应用',
    old: 'onOpen:()=>{const vr=Ie;if(vr&&vr.video&&window.__pudOpen){window.__pudOpen.open(vr.handle&&vr.handle.__poPath||vr.file&&vr.file.__poPath||vr.path);return}V(Math.max(0,A.indexOf(Ie.path)))},',
    nw: 'onOpen:()=>{const vr=Ie;const vp=vr&&(vr.handle&&vr.handle.__poPath||vr.file&&vr.file.__poPath)||vr.path;window.__pudOpen&&window.__pudOpen.open(vp)},'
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
console.log('round6 applied');
