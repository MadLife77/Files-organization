/*
 * patch_blur_groups.js — 阶段 O：模糊/低质视图新增按标签划分的分组
 * ---------------------------------------------------------------------------
 * 参数：node patch_blur_groups.js <index-Rt5cYZTs.js>
 *
 * 保留原有分组（模糊/低质：ie = Kt(O, blurThreshold)，数量/排序/展示不变），
 * 在后面追加三个按详情面板标签判定（Ye(item, blurThreshold)）的分组：
 *   1) 模糊            → flag.blurry
 *   2) 分辨率过小      → flag.small
 *   3) 体积异常小/码率过低 → flag.tiny（图片按体积、视频按码率）
 * 新分组从当前筛选后的全部图片+视频（O + Vv）中筛选，允许同一项同时出现在多个
 * 分组；不去重、不移动已有分组条目。空目录/无低质项时仍沿用原有空态（返回 []）。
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

const OLD_BLUR = 'if(R==="blur")return ie.length?[{key:"blur",title:e("po.view.blur"),sub:r(ie),items:ie}]:[];';
const NEW_BLUR = 'if(R==="blur"){if(!ie.length)return[];const __af=O.concat(Vv),__tag=__x=>Ye(__x,M.blurThreshold),__mk=(__items,__key,__title)=>({key:__key,title:__title,sub:e("po.nFiles",{n:__items.length})+" · "+I(ve(__items)),items:__items});return[{key:"blur",title:e("po.view.blur"),sub:r(ie),items:ie},__mk(__af.filter(__x=>__tag(__x).blurry),"blur-tag-blur",e("po.flagBlur")),__mk(__af.filter(__x=>__tag(__x).small),"blur-tag-small",e("po.flagSmall")),__mk(__af.filter(__x=>__tag(__x).tiny),"blur-tag-tiny",e("po.flagTiny")+"/"+e("po.flagLowBitrate"))]}';

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('用法：node patch_blur_groups.js <index-Rt5cYZTs.js>');
    process.exit(1);
  }
  let s = fs.readFileSync(file, 'utf8');
  s = mustRep(s, OLD_BLUR, NEW_BLUR, '模糊视图分组');
  // blurThreshold 变化时，新分组也要重算（原 ie 已依赖 M.blurThreshold）
  s = mustRep(s, '},[R,O,X,ne,ie,F,Be,e,Vv,Xd])', '},[R,O,X,ne,ie,F,Be,e,Vv,Xd,M.blurThreshold])', '分组依赖数组');
  fs.writeFileSync(file, s, 'utf8');
  console.log('blur tag groups patch applied');
}

main();
