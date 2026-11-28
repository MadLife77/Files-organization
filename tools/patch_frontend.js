/* 前端工具分片补丁：视频四视图 + 大文件改名 + 照片视图过滤
 * 每个补丁校验唯一命中；任一失败则不写文件（原子性）。 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const orig = src;

const VIDEO_EXTS = '["mp4","m4v","mov","mkv","webm","avi","wmv","flv","mpg","mpeg","ts","3gp"]';
const patches = [
  {
    name: 'P1 扩展名白名单+VIDEO_EXTS+视图列表',
    old: 'Jt=["jpg","jpeg","png","webp","gif","avif","heic","heif","bmp","tif","tiff"],it=["timeline","dup","similar","blur","large","all"],',
    nw: 'Jt=["jpg","jpeg","png","webp","gif","avif","heic","heif","bmp","tif","tiff",' + VIDEO_EXTS.slice(1),
    nw2: null
  },
];

// P1 单独处理（两处数组）
{
  const o1 = 'Jt=["jpg","jpeg","png","webp","gif","avif","heic","heif","bmp","tif","tiff"],it=["timeline","dup","similar","blur","large","all"],';
  const n1 = 'Jt=["jpg","jpeg","png","webp","gif","avif","heic","heif","bmp","tif","tiff","mp4","m4v","mov","mkv","webm","avi","wmv","flv","mpg","mpeg","ts","3gp"],VIDEO_EXTS=new Set(["mp4","m4v","mov","mkv","webm","avi","wmv","flv","mpg","mpeg","ts","3gp"]),it=["timeline","dup","vdup","similar","vsim","blur","vblur","large","vlarge","all"],';
  patches.length = 0;
  patches.push({ name: 'P1', old: o1, nw: n1 });
  patches.push(
    { name: 'P2a Ye.tiny 视频感知', old: 'tiny:e.size<qt}}function Kt(', nw: 'tiny:e.video?e.bitrate>0&&e.bitrate<5e5:e.size<qt}}function KbV(e,o){return e.filter(a=>{const n=a.blur>=0&&a.blur<o,s=a.width>0&&Math.max(a.width,a.height)<Ut,r=!!a.video&&a.bitrate>0&&a.bitrate<5e5;return n||s||r}).sort((a,n)=>(a.blur<0?1e9:a.blur)-(n.blur<0?1e9:n.blur))}function Kt(' },
    { name: 'P3 gt 透传视频字段', old: 'thumb:o.thumb,decodeFailed:o.decodeFailed,done:!0,handle:e.handle,file:e.file}}', nw: 'thumb:o.thumb,decodeFailed:o.decodeFailed,video:o.video,frames:o.frames,duration:o.duration,bitrate:o.bitrate,done:!0,handle:e.handle,file:e.file}}' },
    { name: 'P4 To 视频分支', old: 'if(!y)continue;const v=await Co(y),z=await y.arrayBuffer(),', nw: 'if(!y)continue;if(VIDEO_EXTS.has(g.ext)){const wv=await window.__pudVideo.analyze(g.path),jv={width:wv.width,height:wv.height,sha:wv.sha,dhash:void 0,blur:wv.blur,taken:g.mtime,exif:void 0,thumb:wv.thumb,decodeFailed:!!wv.decodeFailed,video:!0,frames:wv.frames,duration:wv.duration,bitrate:wv.bitrate};bo(ct(g.path,g.size,g.mtime),jv),o(gt(g,jv));continue}const v=await Co(y),z=await y.arrayBuffer(),' },
    { name: 'P5 O 过滤器排除视频', old: 'return y.filter($=>{if(r&&!$.path.toLowerCase().includes(r)||$.size<l||$.size>u)return!1;const Y=$.taken??$.mtime;return!(Y<b||Y>N||m.exts.length&&!m.exts.includes($.ext))})', nw: 'return y.filter($=>{if(VIDEO_EXTS.has($.ext))return!1;if(r&&!$.path.toLowerCase().includes(r)||$.size<l||$.size>u)return!1;const Y=$.taken??$.mtime;return!(Y<b||Y>N||m.exts.length&&!m.exts.includes($.ext))})' },
    { name: 'P6 Vv/Xd/Nev/Iev memos', old: 'ie=d.useMemo(()=>Kt(O,M.blurThreshold),[O,M.blurThreshold]),Be=d.useMemo(()=>new Intl.DateTimeFormat', nw: 'ie=d.useMemo(()=>Kt(O,M.blurThreshold),[O,M.blurThreshold]),Vv=d.useMemo(()=>{const r=m.q.trim().toLowerCase(),l=m.minMB?Number(m.minMB)*1024*1024:0,u=m.maxMB?Number(m.maxMB)*1024*1024:1/0,b=m.from?new Date(m.from).getTime():-1/0,N=m.to?new Date(m.to).getTime()+864e5:1/0;return y.filter($=>{if(!VIDEO_EXTS.has($.ext))return!1;if(r&&!$.path.toLowerCase().includes(r)||$.size<l||$.size>u)return!1;const Y=$.taken??$.mtime;return!(Y<b||Y>N||m.exts.length&&!m.exts.includes($.ext))})},[y,m]),Xd=d.useMemo(()=>Ot(Vv),[Vv]),Nev=d.useMemo(()=>GtVideo(Vv,M.similarThreshold),[Vv,M.similarThreshold]),Iev=d.useMemo(()=>KbV(Vv,M.blurThreshold),[Vv,M.blurThreshold]),Be=d.useMemo(()=>new Intl.DateTimeFormat' },
    { name: 'P7 ke 视频分支', old: 'return u.length?[{key:"large",title:e("po.view.large"),sub:r(u),items:u}]:[]}const l=He(O,F.key,F.asc);', nw: 'return u.length?[{key:"large",title:e("po.view.large"),sub:r(u),items:u}]:[]}if(R==="vdup")return Xd.map((u,b)=>({key:`vdup-${u[0].sha}-${b}`,title:e("po.dupGroup",{n:b+1}),sub:r(u),items:u,keepPath:u[0].path,group:!0}));if(R==="vsim")return Nev.map((u,b)=>({key:`vsim-${u[0].path}-${b}`,title:e("po.simGroup",{n:b+1}),sub:r(u),items:u,keepPath:Ht(u).path,group:!0}));if(R==="vblur")return Iev.length?[{key:"vblur",title:e("po.view.vblur"),sub:r(Iev),items:Iev}]:[];if(R==="vlarge"){const u=He(Vv,"size",!1);return u.length?[{key:"vlarge",title:e("po.view.vlarge"),sub:r(u),items:u}]:[]}const l=He(O,F.key,F.asc);' },
    { name: 'P8 ke deps', old: '[R,O,X,ne,ie,F,Be,e]', nw: '[R,O,X,ne,ie,F,Be,e,Vv,Xd,Nev,Iev]' },
    { name: 'P9 vdup 自动预勾选', old: 'd.useEffect(()=>{R!=="dup"||z||!X.length||Qe.current!==T&&(Qe.current=T,B(r=>{const l=new Set(r);return X.forEach(u=>u.slice(1).forEach(b=>l.add(b.path))),l}))},[R,z,X,T]);', nw: 'd.useEffect(()=>{(R!=="dup"&&R!=="vdup")||z||!(R==="dup"?X:Xd).length||Qe.current!==T&&(Qe.current=T,B(r=>{const l=new Set(r);return(R==="dup"?X:Xd).forEach(u=>u.slice(1).forEach(b=>l.add(b.path))),l}))},[R,z,X,Xd,T]);' },
    { name: 'P10 Rt 角标', old: 'Rt={timeline:O.length,dup:X.length,similar:ne.length,blur:ie.length,large:O.length,all:O.length}', nw: 'Rt={timeline:O.length,dup:X.length,similar:ne.length,blur:ie.length,large:O.length,vdup:Xd.length,vsim:Nev.length,vblur:Iev.length,vlarge:Vv.length,all:O.length}' },
    { name: 'P11 Eo 图标', old: 'Eo={timeline:"🗓️",dup:"👯",similar:"🧩",blur:"🌫️",large:"📦",all:"🖼️"}', nw: 'Eo={timeline:"🗓️",dup:"👯",similar:"🧩",blur:"🌫️",large:"📦",vdup:"📼",vsim:"🎞️",vblur:"📽️",vlarge:"🎥",all:"🖼️"}' },
    { name: 'P12a i18n zh', old: '"po.view.large":"大文件",', nw: '"po.view.large":"大文件图片","po.view.vdup":"重复视频","po.view.vsim":"相似视频","po.view.vblur":"模糊/低质视频","po.view.vlarge":"大文件视频",' },
    { name: 'P12b i18n zhHant', old: '"po.view.large":"大檔案",', nw: '"po.view.large":"大檔案圖片","po.view.vdup":"重複影片","po.view.vsim":"相似影片","po.view.vblur":"模糊/低品質影片","po.view.vlarge":"大檔案影片",' },
    { name: 'P12c i18n en', old: '"po.view.large":"Large files",', nw: '"po.view.large":"Large images","po.view.vdup":"Duplicate videos","po.view.vsim":"Similar videos","po.view.vblur":"Blurry / low-quality videos","po.view.vlarge":"Large videos",' },
    { name: 'P12d i18n ja', old: '"po.view.large":"大きいファイル",', nw: '"po.view.large":"大きい画像","po.view.vdup":"重複動画","po.view.vsim":"類似動画","po.view.vblur":"ブレ・低品質動画","po.view.vlarge":"大きい動画",' },
    { name: 'P12e i18n es', old: '"po.view.large":"Archivos grandes",', nw: '"po.view.large":"Imágenes grandes","po.view.vdup":"Vídeos duplicados","po.view.vsim":"Vídeos similares","po.view.vblur":"Vídeos borrosos / baja calidad","po.view.vlarge":"Vídeos grandes",' },
    { name: 'P13a flagLowBitrate zh', old: '"po.flagTiny":"体积异常小",', nw: '"po.flagTiny":"体积异常小","po.flagLowBitrate":"码率过低",' },
    { name: 'P13b flagLowBitrate zhHant', old: '"po.flagTiny":"體積異常小",', nw: '"po.flagTiny":"體積異常小","po.flagLowBitrate":"位元率過低",' },
    { name: 'P13c flagLowBitrate en', old: '"po.flagTiny":"Unusually small",', nw: '"po.flagTiny":"Unusually small","po.flagLowBitrate":"Low bitrate",' },
    { name: 'P13d flagLowBitrate ja', old: '"po.flagTiny":"容量が極端に小さい",', nw: '"po.flagTiny":"容量が極端に小さい","po.flagLowBitrate":"ビットレートが低い",' },
    { name: 'P13e flagLowBitrate es', old: '"po.flagTiny":"Tamaño anormalmente pequeño",', nw: '"po.flagTiny":"Tamaño anormalmente pequeño","po.flagLowBitrate":"Bajo bitrate",' },
    { name: 'P14 tiny 徽章视频条件', old: 'children:p("po.flagTiny")', nw: 'children:e.video?p("po.flagLowBitrate"):p("po.flagTiny")' },
    { name: 'P15 GtVideo 聚类注入', old: 'function Ht(e){', nw: 'function GtVideo(e,o){const a=e.filter(i=>i.frames&&i.frames.length),n=a.map(i=>i.frames.map(f=>At(f))),p=new Uint8Array(a.length),s=[];for(let i=0;i<a.length;i++){if(p[i])continue;const c=[a[i]];p[i]=1;for(let h=i+1;h<a.length;h++){if(p[h])continue;const da=a[i],db=a[h];if(da.duration>0&&db.duration>0&&Math.abs(da.duration-db.duration)/Math.max(da.duration,db.duration)>.35)continue;let sum=0;const B=n[h];for(const ha of n[i]){let min=64;for(const hb of B){const d=It(ha,hb);d<min&&(min=d)}sum+=min}sum/n[i].length<=o&&(p[h]=1,c.push(db))}c.length>1&&s.push(c.sort((h,D)=>(h.taken??h.mtime)-(D.taken??D.mtime)))}return s.sort((i,c)=>c.length-i.length)}function Ht(e){' },
  );
}

let failed = [];
for (const p of patches) {
  const count = src.split(p.old).length - 1;
  if (count !== 1) {
    failed.push(`${p.name}: count=${count}`);
    continue;
  }
  src = src.replace(p.old, p.nw);
}
if (failed.length) {
  console.error('PATCH FAILED (未写入):');
  failed.forEach((f) => console.error('  ' + f));
  process.exit(1);
}
fs.writeFileSync(file, src, 'utf8');
console.log('all ' + patches.length + ' patches applied, bytes ' + orig.length + ' -> ' + src.length);
