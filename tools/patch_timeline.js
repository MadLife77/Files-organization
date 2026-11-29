/*
 * patch_timeline.js — 时间轴显示全部文件（含视频）
 * ---------------------------------------------------------------------------
 * 上游的时间轴视图遍历的是「照片集合」O，而 O 的定义里显式排除了视频：
 *
 *     O = useMemo(() => y.filter($ => { if (VIDEO_EXTS.has($.ext)) return !1; ... }))
 *
 * 于是「时间轴」永远只有照片。用户扫一个含视频的目录时，时间轴看不到视频，
 * 但顶部「全部视频」计数是有值的 —— 明显不一致。
 *
 * 修复两处：
 *
 *   T1  时间轴分组遍历 O 与 Vv 的并集。两者过滤条件完全对称（O 排除视频、
 *       Vv 只留视频，其余筛选条件逐字相同），因此并集 = 筛选后的全部文件，
 *       不需要再写第三份过滤逻辑。
 *
 *   T2  日期分组的副标题文案。计数函数对 timeline 视图会落到 else 分支
 *       （po.nPhotos），分组里混了视频后文案就错了。改为使用 po.nFiles
 *       （「N 个文件」），对照片+视频混合的分组是准确的。
 */
'use strict';
const fs = require('fs');

function mustReplace(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) {
    throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  锚点：${from}`);
  }
  return src.replace(from, to);
}

function main() {
  const tool = process.argv[2];
  if (!tool) {
    console.error('用法：node patch_timeline.js <index-Rt5cYZTs.js 路径>');
    process.exit(1);
  }
  if (!fs.existsSync(tool)) {
    console.error('✗ 文件不存在：' + tool);
    process.exit(1);
  }

  let s = fs.readFileSync(tool, 'utf8');

  // ---- T1：时间轴遍历照片+视频 ----
  s = mustReplace(
    s,
    'if(R==="timeline"){const u=new Map;for(const b of O){',
    'if(R==="timeline"){const u=new Map;for(const b of O.concat(Vv)){',
    'T1 时间轴含视频'
  );
  console.log('OK   T1 时间轴改为遍历 O.concat(Vv)（照片+视频）');

  // ---- T2：日期分组副标题不再写死「张照片」 ----
  s = mustReplace(
    s,
    'r=u=>e(R==="vlarge"?"po.nVideos":R==="all"?"po.nFiles":"po.nPhotos",{n:u.length})',
    'r=u=>e(R==="vlarge"?"po.nVideos":R==="all"||R==="timeline"?"po.nFiles":"po.nPhotos",{n:u.length})',
    'T2 时间轴计数文案'
  );
  console.log('OK   T2 时间轴分组计数改用 po.nFiles（照片+视频混合也准确）');

  // ---- T3：时间轴标签上的计数 ----
  // Rt 是各视图标签的数字角标；timeline 取的是 O.length（只含照片），
  // 与修复后的实际内容（照片+视频）不一致，改为两者之和。
  s = mustReplace(
    s,
    'Rt={timeline:O.length,',
    'Rt={timeline:O.length+Vv.length,',
    'T3 时间轴标签计数'
  );
  console.log('OK   T3 时间轴标签计数改为 O.length+Vv.length');

  fs.writeFileSync(tool, s);
  console.log('✓ patch_timeline.js 完成');
}

main();
