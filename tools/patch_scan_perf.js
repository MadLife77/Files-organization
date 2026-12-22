/*
 * patch_scan_perf.js — 阶段 N：扫描性能（保持现有算法与结果不变）
 * ---------------------------------------------------------------------------
 * 参数：node patch_scan_perf.js <index-Rt5cYZTs.js> <worker-7Giz_yFW.js>
 *
 *  1. 图片/视频 SHA-256 体积预筛：只有「同类型 + 同体积」≥2 的文件才需要计算
 *     SHA-256（字节完全相同的文件必然同体积；重复分组 Ot 本来就先按 size 分组）。
 *     Worker 与 analyze_video 都支持跳过整文件哈希；跳过时 sha 为空串/缺省。
 *     旧缓存记录若缺少 sha 但本次同体积组 ≥2，会按缓存未命中重算补上。
 *  2. 图片 EXIF 复用同一份整文件 ArrayBuffer：不再先 read_file_range 再整读，
 *     整文件只经 read_file 读取一次；随后把同一个 buffer 转移给 Worker。
 *  3. IndexedDB 分析结果批量写入：攒批（≥200 条或 300 ms）一次事务 put，
 *     扫描结束 await 全部落盘，避免每条一次 open+事务导致慢与重扫不命中。
 *
 * 不改动 dHash、blur、缩略图编码、EXIF 选项或过滤/分组/排序规则。
 */
'use strict';
const fs = require('fs');

function mustRep(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) {
    throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 180)}`);
  }
  return src.replace(from, to);
}

const NEW_TO = `async function To(e,o,a,n){
  const p=e.map(x=>ct(x.path,x.size,x.mtime)),s=await xo(p),i=[];
  const __pudSz=new Map();
  for(const __x of e){const __k=(VIDEO_EXTS.has(__x.ext)?"v|":"p|")+__x.size;__pudSz.set(__k,(__pudSz.get(__k)||0)+1)}
  const __pudNeedSha=__x=>__pudSz.get((VIDEO_EXTS.has(__x.ext)?"v|":"p|")+__x.size)>1;
  e.forEach((x,g)=>{
    const y=s.get(p[g]);
    if(y&&(!__pudNeedSha(x)||y.sha))o(gt(x,y));else i.push(x)
  });
  let c=e.length-i.length;
  if(a(c,e.length),!i.length||n())return;
  const h=new So(Math.min(ht,Math.max(2,navigator.hardwareConcurrency||4)));let D=0;
  const S=async()=>{for(;!n();){
    const x=D++;if(x>=i.length)return;
    const g=i[x];
    try{
      const y=g.file||(g.handle?await g.handle.getFile():null);if(!y)continue;
      const __ns=__pudNeedSha(g);
      if(VIDEO_EXTS.has(g.ext)){
        const vp=g.handle&&g.handle.__poPath||g.file&&g.file.__poPath||g.path,
          wv=await window.__pudVideo.analyze(vp,__ns),
          jv={width:wv.width,height:wv.height,sha:wv.sha||"",dhash:void 0,blur:wv.blur,taken:g.mtime,exif:void 0,thumb:wv.thumb,decodeFailed:!!wv.decodeFailed,video:!0,duration:wv.duration,bitrate:wv.bitrate};
        if(!wv.decodeFailed)bo(ct(g.path,g.size,g.mtime),jv);
        o(gt(g,jv));continue
      }
      const z=await y.arrayBuffer(),v=await Co(z),w=await h.run(g.path,z,__ns),
        j={width:w.width,height:w.height,sha:w.sha||"",dhash:w.dhash,blur:w.blur,taken:v?.taken,exif:v,thumb:w.thumb,decodeFailed:w.decodeFailed};
      bo(ct(g.path,g.size,g.mtime),j),o(gt(g,j))
    }catch{
      o({path:g.path,name:g.name,dir:g.dir,ext:g.ext,size:g.size,mtime:g.mtime,width:0,height:0,blur:-1,taken:g.mtime,done:!0,decodeFailed:!0,handle:g.handle,file:g.file})
    }finally{c++,a(c,e.length)}
  }};
  await Promise.all(Array.from({length:ht},S));
  h.destroy();
  await __pudBflushAll()
}`;

const NEW_BO = `const __pudBq=[];let __pudBfl=null,__pudBtm=0;
function __pudBkick(){if(__pudBfl||!__pudBq.length)return;const b=__pudBq.splice(0),run=ae(je,"readwrite",a=>{for(let i=0;i<b.length;i++)a.put(b[i][1],b[i][0])}).catch(()=>{});__pudBfl=run.then(()=>{__pudBfl=null;if(__pudBq.length>=200)__pudBkick()})}
function bo(e,o){__pudBq.push([e,o]);if(__pudBq.length>=200){if(__pudBtm){clearTimeout(__pudBtm);__pudBtm=0}__pudBkick()}else if(!__pudBtm){__pudBtm=setTimeout(()=>{__pudBtm=0;__pudBkick()},300)}}
async function __pudBflushAll(){if(__pudBtm){clearTimeout(__pudBtm);__pudBtm=0}while(__pudBq.length||__pudBfl){if(!__pudBfl)__pudBkick();if(__pudBfl)await __pudBfl}}`;

function patchTool(s) {
  s = mustRep(s,
    'async function bo(e,o){try{await ae(je,"readwrite",a=>a.put(o,e))}catch{}}',
    NEW_BO, 'bo 批量写入');

  s = mustRep(s,
    'run(o,a){return this.take().then(n=>new Promise(p=>{const s=i=>{i.data.id===o&&(n.removeEventListener("message",s),this.give(n),p(i.data))};n.addEventListener("message",s),n.postMessage({id:o,buf:a,thumbSize:wo},[a])}))}',
    'run(o,a,r){return this.take().then(n=>new Promise(p=>{const s=i=>{i.data.id===o&&(n.removeEventListener("message",s),this.give(n),p(i.data))};n.addEventListener("message",s),n.postMessage({id:o,buf:a,thumbSize:wo,needSha:r!==!1},[a])}))}',
    'Worker 池 needSha');

  const start = s.indexOf('async function To(e,o,a,n){');
  const marker = 'const Do={zh:"zh-CN"';
  const end = marker ? s.indexOf(marker, start) : -1;
  if (start < 0 || end < 0) throw new Error('[To] 找不到函数边界');
  if (s.indexOf('async function To(e,o,a,n){', start + 1) >= 0) throw new Error('[To] 锚点不唯一');
  s = s.slice(0, start) + NEW_TO + s.slice(end);
  return s;
}

function patchWorker(s) {
  return mustRep(s,
    'const{id:n,buf:a,thumbSize:c}=i.data,e={id:n,ok:!0,width:0,height:0,blur:-1};try{e.sha=u(await crypto.subtle.digest("SHA-256",a))}catch{}',
    'const{id:n,buf:a,thumbSize:c,needSha:s}=i.data,e={id:n,ok:!0,width:0,height:0,blur:-1};try{if(s!==!1)e.sha=u(await crypto.subtle.digest("SHA-256",a))}catch{}',
    'worker needSha');
}

function main() {
  const toolFile = process.argv[2];
  const workerFile = process.argv[3];
  if (!toolFile || !workerFile) {
    console.error('用法：node patch_scan_perf.js <index-Rt5cYZTs.js> <worker-7Giz_yFW.js>');
    process.exit(1);
  }
  const tool = patchTool(fs.readFileSync(toolFile, 'utf8'));
  const worker = patchWorker(fs.readFileSync(workerFile, 'utf8'));
  fs.writeFileSync(toolFile, tool, 'utf8');
  fs.writeFileSync(workerFile, worker, 'utf8');
  console.log('scan perf patch applied (tool + worker)');
}

main();
