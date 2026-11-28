/* 补丁第三轮：相似视频度量切换为 32×32 灰度 SAD（VDF 验证过的主度量） */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'F3 记录字段 frames→grayFrames',
    old: 'video:!0,frames:wv.frames,duration:wv.duration,bitrate:wv.bitrate',
    nw: 'video:!0,grayFrames:wv.grayFrames,duration:wv.duration,bitrate:wv.bitrate'
  },
  {
    name: 'F4 GtVideo 切换为 SAD 度量',
    old: 'function GtVideo(e,o){const a=e.filter(i=>i.frames&&i.frames.length),n=a.map(i=>i.frames.map(f=>At(f))),p=new Uint8Array(a.length),s=[];for(let i=0;i<a.length;i++){if(p[i])continue;const c=[a[i]];p[i]=1;for(let h=i+1;h<a.length;h++){if(p[h])continue;const da=a[i],db=a[h];if(da.duration>0&&db.duration>0&&Math.abs(da.duration-db.duration)/Math.max(da.duration,db.duration)>.35)continue;let sum=0;const B=n[h];for(const ha of n[i]){let min=64;for(const hb of B){const d=It(ha,hb);d<min&&(min=d)}sum+=min}sum/n[i].length<=o&&(p[h]=1,c.push(db))}c.length>1&&s.push(c.sort((h,D)=>(h.taken??h.mtime)-(D.taken??D.mtime)))}return s.sort((i,c)=>c.length-i.length)}',
    nw: 'function GtVideo(e,o){const lim=o/100,a=e.filter(i=>i.grayFrames&&i.grayFrames.length),p=new Uint8Array(a.length),s=[];const sad=(g1,g2)=>{let d=0;for(let k=0;k<g1.length;k++)d+=Math.abs(g1[k]-g2[k]);return d/g1.length/256};for(let i=0;i<a.length;i++){if(p[i])continue;const c=[a[i]];p[i]=1;for(let h=i+1;h<a.length;h++){if(p[h])continue;const da=a[i],db=a[h];if(da.duration>0&&db.duration>0&&Math.abs(da.duration-db.duration)/Math.max(da.duration,db.duration)>.35)continue;const ga=a[i].grayFrames,gb=a[h].grayFrames,sc=Math.min(ga.length,gb.length);let sum=0;for(let k=0;k<sc;k++)sum+=sad(ga[k],gb[k]);sum/sc<=lim&&(p[h]=1,c.push(db))}c.length>1&&s.push(c.sort((h,D)=>(h.taken??h.mtime)-(D.taken??D.mtime)))}return s.sort((i,c)=>c.length-i.length)}'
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
console.log('followup2 applied');
