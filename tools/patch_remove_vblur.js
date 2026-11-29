/*
 * patch_remove_vblur.js — 彻底移除「视频低质/模糊」功能
 * ---------------------------------------------------------------------------
 * 只删视频侧，照片低质/模糊（Kt / po.view.blur / blurThreshold）保持不动。
 *
 * 改 7 处（均在 index-Rt5cYZTs.js = tool 分片）：
 *
 *   B1  i18n：删 5 种语言的 po.view.vblur
 *   B2  视图键数组 it：移除 "vblur"
 *   B3  图标表 Eo：移除 vblur 的 📽️
 *   B4  KbV() 函数整体删除（视频清晰度分档 + 分辨率/码率标记）
 *   B5  Iev 这个 useMemo（KbV 的唯一调用方）
 *   B6  视图分发分支：删 R==="vblur" 那一支
 *   B7  标签计数 Rt：移除 vblur:Iev.length
 *   B8  分组 useMemo 依赖数组：移除 Iev
 *
 * 注意：blurThreshold 是「照片模糊」和「视频模糊」共用的，不能删。
 *       它的 UI 滑杆与 CSV 导出继续为照片模糊服务。
 */
'use strict';
const fs = require('fs');

function mustCut(src, from, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 150)}`);
  return src.replace(from, '');
}
function mustRep(src, from, to, label) {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 150)}`);
  return src.replace(from, to);
}

function main() {
  const tool = process.argv[2];
  if (!tool) { console.error('用法：node patch_remove_vblur.js <index-Rt5cYZTs.js>'); process.exit(1); }
  if (!fs.existsSync(tool)) { console.error('✗ 文件不存在：' + tool); process.exit(1); }
  let s = fs.readFileSync(tool, 'utf8');

  // ---- B1：i18n 5 种语言 ----
  let n1 = 0;
  s = s.replace(/"po\.view\.vblur":"(?:[^"\\]|\\.)*?",/g, () => { n1++; return ''; });
  if (n1 !== 5) throw new Error(`[B1] i18n 期望 5 次，实际 ${n1}`);
  console.log(`OK   B1 删除 ${n1} 条 po.view.vblur（5 种语言）`);

  // ---- B2：视图键 ----
  s = mustRep(s, '"blur","vblur","large"', '"blur","large"', 'B2 视图键');
  console.log('OK   B2 视图键 it 移除 "vblur"');

  // ---- B3：图标表 ----
  s = mustRep(s, 'vdup:"📼",vblur:"📽️",vlarge:"🎥"', 'vdup:"📼",vlarge:"🎥"', 'B3 图标表');
  console.log('OK   B3 图标表 Eo 移除 vblur');

  // ---- B4：KbV 函数整体删除 ----
  const kStart = s.indexOf('function KbV(');
  if (kStart < 0) throw new Error('[B4] 未找到 KbV');
  // 函数体到下一个顶层 function 之前
  const nextFn = s.indexOf('function ', kStart + 10);
  if (nextFn < 0) throw new Error('[B4] 未找到 KbV 结束边界');
  const removed = s.slice(kStart, nextFn);
  if (removed.length < 200) throw new Error('[B4] KbV 片段过短，边界可疑');
  s = s.slice(0, kStart) + s.slice(nextFn);
  console.log(`OK   B4 删除 KbV()（${removed.length} 字节）`);

  // ---- B5：Iev useMemo ----
  s = mustCut(s, 'Iev=d.useMemo(()=>KbV(Vv,M.blurThreshold),[Vv,M.blurThreshold]),', 'B5 Iev');
  console.log('OK   B5 删除 Iev（KbV 唯一调用方）');

  // ---- B6：视图分发分支 ----
  const vStart = s.indexOf('if(R==="vblur")return Iev.length?');
  if (vStart < 0) throw new Error('[B6] 未找到 vblur 分支');
  const vEnd = s.indexOf('if(R==="vlarge")', vStart);
  if (vEnd < 0) throw new Error('[B6] 未找到分支结束');
  s = s.slice(0, vStart) + s.slice(vEnd);
  console.log('OK   B6 删除 R==="vblur" 视图分支');

  // ---- B7：标签计数 ----
  s = mustRep(s, 'vdup:Xd.length,vblur:Iev.length,vlarge:Vv.length', 'vdup:Xd.length,vlarge:Vv.length', 'B7 标签计数');
  console.log('OK   B7 标签计数 Rt 移除 vblur');

  // ---- B8：分组 useMemo 依赖 ----
  s = mustRep(s, ',Xd,Iev])', ',Xd])', 'B8 依赖数组');
  console.log('OK   B8 分组 useMemo 依赖移除 Iev');

  fs.writeFileSync(tool, s);

  const left = {
    vblur: (s.match(/vblur/g) || []).length,
    KbV: (s.match(/KbV/g) || []).length,
    Iev: (s.match(/\bIev\b/g) || []).length,
  };
  console.log(`\n自检：vblur=${left.vblur}  KbV=${left.KbV}  Iev=${left.Iev}`);
  if (left.vblur || left.KbV || left.Iev) throw new Error('仍有残留');
  // 照片侧必须保留
  const keep = {
    'po.view.blur': (s.match(/po\.view\.blur"/g) || []).length,
    'Kt(': (s.match(/Kt\(O,/g) || []).length,
    blurThreshold: (s.match(/blurThreshold/g) || []).length,
  };
  console.log(`保留检查：po.view.blur=${keep['po.view.blur']}  Kt(O,=${keep['Kt(']}  blurThreshold=${keep.blurThreshold}`);
  if (keep['po.view.blur'] < 5 || keep['Kt('] < 1 || keep.blurThreshold < 10) {
    throw new Error('照片侧模糊功能被误删');
  }
  console.log('✓ patch_remove_vblur.js 完成');
}

main();
