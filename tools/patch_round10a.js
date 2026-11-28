/* 前端补丁第十轮 A：工具分片 —— 标签重组 + 落地页❓恢复 */
const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
function renameAll(s, key, vals) {
  let i = 0;
  return s.replace(new RegExp('"' + key + '":"[^"]*"', 'g'), function () {
    const v = vals[i++] || '';
    return '"' + key + '":"' + v + '"';
  });
}
const patches = [
  {
    name: 'T1 全部照片视图（原大文件图片位）',
    old: 'if(R==="large"){const u=He(O,"size",!1);return',
    nw: 'if(R==="large"){const u=He(O,F.key,F.asc);return'
  },
  {
    name: 'T2 全部视频视图（原大文件视频位）',
    old: 'if(R==="vlarge"){const u=He(Vv,"size",!1);return',
    nw: 'if(R==="vlarge"){const u=He(Vv,F.key,F.asc);return'
  },
  {
    name: 'T3 全部文件视图（原全部照片位）',
    old: 'const l=He(O,F.key,F.asc);return l.length?[{key:"all"',
    nw: 'const l=He([...O,...Vv],F.key,F.asc);return l.length?[{key:"all"'
  },
  {
    name: 'T4 排序控件扩展到三个新视图',
    old: 'R==="all"&&t.jsxs("div",{className:"flex items-center gap-1 ml-1 shrink-0"',
    nw: '(R==="all"||R==="large"||R==="vlarge")&&t.jsxs("div",{className:"flex items-center gap-1 ml-1 shrink-0"'
  },
  {
    name: 'T8 落地页恢复❓帮助按钮（白底黑字+1px轮廓）',
    old: 'px-4 pt-20 pb-12 text-center",children:[',
    nw: 'px-4 pt-20 pb-12 text-center",children:[t.jsx("a",{href:"/zh/photo-organizer/guide",className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-white text-black shadow-lg flex items-center justify-center text-xl",style:{outline:"1px solid #000",outlineOffset:"2px"},title:"帮助","aria-label":"帮助",children:"❓"}),'
  },
  {
    name: 'T9 全部文件计数',
    old: 'vlarge:Vv.length,all:O.length}',
    nw: 'vlarge:Vv.length,all:O.length+Vv.length}'
  }
];
let failed = [];
for (const p of patches) {
  const count = src.split(p.old).length - 1;
  if (count !== 1) { failed.push(p.name + ' count=' + count); continue; }
  src = src.replace(p.old, p.nw);
}
const before = src;
src = renameAll(src, 'po.view.large', ['全部照片', '全部照片', 'All photos', 'すべての写真', 'Todas las fotos']);
src = renameAll(src, 'po.view.vlarge', ['全部视频', '全部影片', 'All videos', 'すべての動画', 'Todos los vídeos']);
src = renameAll(src, 'po.view.all', ['全部文件', '全部檔案', 'All files', 'すべてのファイル', 'Todos los archivos']);
if (failed.length) { console.error('FAILED: ' + failed.join('; ')); process.exit(1); }
fs.writeFileSync(file, src, 'utf8');
console.log('round10A applied (+3×5 i18n renames)');
