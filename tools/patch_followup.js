/* 补丁第二轮：视频分析路径修正 + 统计口径修正 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const patches = [
  {
    name: 'F1 绝对路径+失败不缓存',
    old: 'if(!y)continue;if(VIDEO_EXTS.has(g.ext)){const wv=await window.__pudVideo.analyze(g.path),jv={width:wv.width,height:wv.height,sha:wv.sha,dhash:void 0,blur:wv.blur,taken:g.mtime,exif:void 0,thumb:wv.thumb,decodeFailed:!!wv.decodeFailed,video:!0,frames:wv.frames,duration:wv.duration,bitrate:wv.bitrate};bo(ct(g.path,g.size,g.mtime),jv),o(gt(g,jv));continue}',
    nw: 'if(!y)continue;if(VIDEO_EXTS.has(g.ext)){const vp=g.handle&&g.handle.__poPath||g.file&&g.file.__poPath||g.path,wv=await window.__pudVideo.analyze(vp),jv={width:wv.width,height:wv.height,sha:wv.sha,dhash:void 0,blur:wv.blur,taken:g.mtime,exif:void 0,thumb:wv.thumb,decodeFailed:!!wv.decodeFailed,video:!0,frames:wv.frames,duration:wv.duration,bitrate:wv.bitrate};if(!wv.decodeFailed)bo(ct(g.path,g.size,g.mtime),jv);o(gt(g,jv));continue}'
  },
  {
    name: 'F2 统计口径（总照片/跨度按照片计）',
    old: 'if(!y.length)return null;let r=1/0,l=-1/0;for(const u of y){const b=u.taken??u.mtime;b<r&&(r=b),b>l&&(l=b)}return{count:y.length,bytes:ve(y),from:r,to:l,dup:X.length,sim:ne.length,low:ie.length}},[y,X.length,ne.length,ie.length])',
    nw: 'if(!O.length)return null;let r=1/0,l=-1/0;for(const u of O){const b=u.taken??u.mtime;b<r&&(r=b),b>l&&(l=b)}return{count:O.length,bytes:ve(O),from:r,to:l,dup:X.length,sim:ne.length,low:ie.length}},[O,X.length,ne.length,ie.length])'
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
console.log('followup patches applied');
