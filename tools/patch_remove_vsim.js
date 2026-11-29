/*
 * patch_remove_vsim.js — 彻底移除「相似视频」功能
 * ---------------------------------------------------------------------------
 * 只删视频相似这一条链路，其它一概不动：
 *   保留：相同视频（SHA-256 + 体积预筛）、相似照片（Gt，同样用 similarThreshold）、
 *         模糊/低质视频（128×128）、缩略图、时间轴。
 *
 * 改 7 处（均在 index-Rt5cYZTs.js = tool 分片）：
 *
 *   V1  i18n：删 5 种语言的 po.view.vsim 条目
 *   V2  视图键数组 it：移除 "vsim"
 *   V3  图标表 Eo：移除 vsim 的 🎞️
 *   V4  GtVideo() 函数整体删除（SAD + 时长差阈值算法）
 *   V5  Nev 这个 useMemo（GtVideo 的唯一调用方）
 *   V6  视图分发分支：删 R==="vsim" 那一支
 *   V7  标签计数 Rt：移除 vsim:Nev.length
 *
 * 注意：similarThreshold 是「相似照片」和「相似视频」共用的，不能删。
 *       它的 UI 滑杆继续为照片相似服务。
 */
'use strict';
const fs = require('fs');

function mustCut(src, from, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 140)}`);
  return src.replace(from, '');
}

function mustRep(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 140)}`);
  return src.replace(from, to);
}

function main() {
  const tool = process.argv[2];
  if (!tool) {
    console.error('用法：node patch_remove_vsim.js <index-Rt5cYZTs.js 路径>');
    process.exit(1);
  }
  if (!fs.existsSync(tool)) {
    console.error('✗ 文件不存在：' + tool);
    process.exit(1);
  }
  let s = fs.readFileSync(tool, 'utf8');

  // ---- V1：i18n 里 5 种语言的 po.view.vsim ----
  let i18nHits = 0;
  s = s.replace(/"po\.view\.vsim":"(?:[^"\\]|\\.)*?",/g, () => { i18nHits++; return ''; });
  if (i18nHits !== 5) throw new Error(`[V1] i18n 期望命中 5 次，实际 ${i18nHits}`);
  console.log(`OK   V1 删除 ${i18nHits} 条 po.view.vsim（5 种语言）`);

  // ---- V2：视图键数组 ----
  s = mustRep(s, '"vdup","similar","vsim","blur"', '"vdup","similar","blur"', 'V2 视图键数组');
  console.log('OK   V2 视图键 it 移除 "vsim"');

  // ---- V3：图标表 ----
  s = mustRep(s, 'vdup:"📼",vsim:"🎞️",vblur:"📽️"', 'vdup:"📼",vblur:"📽️"', 'V3 图标表');
  console.log('OK   V3 图标表 Eo 移除 vsim');

  // ---- V4：GtVideo 函数整体删除 ----
  const gStart = s.indexOf('function GtVideo(');
  if (gStart < 0) throw new Error('[V4] 未找到 GtVideo');
  const gEndMark = 'function Ht(';
  const gEnd = s.indexOf(gEndMark, gStart);
  if (gEnd < 0) throw new Error('[V4] 未找到 GtVideo 结束边界');
  const removed = s.slice(gStart, gEnd);
  if (removed.length < 500) throw new Error('[V4] GtVideo 片段过短，疑似边界错误');
  s = s.slice(0, gStart) + s.slice(gEnd);
  console.log(`OK   V4 删除 GtVideo()（${removed.length} 字节）`);

  // ---- V5：Nev useMemo ----
  s = mustCut(s, 'Nev=d.useMemo(()=>GtVideo(Vv,M.similarThreshold),[Vv,M.similarThreshold]),', 'V5 Nev');
  console.log('OK   V5 删除 Nev（GtVideo 唯一调用方）');

  // ---- V6：视图分发分支 ----
  const vStart = s.indexOf('if(R==="vsim")return Nev.map(');
  if (vStart < 0) throw new Error('[V6] 未找到 vsim 分发分支');
  const vEndMark = 'if(R==="vblur")';
  const vEnd = s.indexOf(vEndMark, vStart);
  if (vEnd < 0) throw new Error('[V6] 未找到分支结束边界');
  s = s.slice(0, vStart) + s.slice(vEnd);
  console.log('OK   V6 删除 R==="vsim" 视图分支');

  // ---- V7：标签计数 ----
  s = mustRep(s, 'vdup:Xd.length,vsim:Nev.length,vblur:Iev.length', 'vdup:Xd.length,vblur:Iev.length', 'V7 标签计数');
  console.log('OK   V7 标签计数 Rt 移除 vsim');

  // ---- V8：grayFrames 透传（只被 GtVideo 消费）----
  // 缓存恢复路径与视频分析结果构造路径各一处
  let gHits = 0;
  s = s.replace(/,grayFrames:o\.grayFrames,/g, (m) => { gHits++; return ','; });
  if (gHits !== 1) throw new Error(`[V8a] 缓存路径期望 1 次，实际 ${gHits}`);
  let gHits2 = 0;
  s = s.replace(/,grayFrames:wv\.grayFrames,/g, (m) => { gHits2++; return ','; });
  if (gHits2 !== 1) throw new Error(`[V8b] 分析路径期望 1 次，实际 ${gHits2}`);
  console.log(`OK   V8 移除 grayFrames 两处透传`);

  // ---- V9：视图分组 useMemo 的依赖数组 ----
  // ke 的 deps 里还挂着 Nev，删掉定义后这里会 ReferenceError
  s = mustRep(s, ',Xd,Nev,Iev])', ',Xd,Iev])', 'V9 分组 useMemo 依赖');
  console.log('OK   V9 分组 useMemo 依赖数组移除 Nev');

  fs.writeFileSync(tool, s);

  // 自检：vsim / GtVideo / grayFrames / Nev 必须归零
  const leftVsim = (s.match(/vsim/g) || []).length;
  const leftGt = (s.match(/GtVideo/g) || []).length;
  const leftGray = (s.match(/grayFrames/g) || []).length;
  const leftNev = (s.match(/\bNev\b/g) || []).length;
  console.log(`\n自检：残留 vsim=${leftVsim}  GtVideo=${leftGt}  grayFrames=${leftGray}  Nev=${leftNev}`);
  if (leftVsim || leftGt || leftGray || leftNev) throw new Error('仍有残留');
  console.log('✓ patch_remove_vsim.js 完成');
}

main();
