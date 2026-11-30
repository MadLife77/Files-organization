/*
 * patch_ui_compact.js — 阶段 K：徽标常显 + 「照片整理」按钮切紧凑胶囊
 * ---------------------------------------------------------------------------
 * K1  [index-Rt5cYZTs.js] 「最近打开文件夹」的 ✕ 徽标改为常显、✕ 为黑色
 *     原来 opacity-0 group-hover:opacity-100，未悬停时几乎看不见按钮位置。
 *     现在默认不透明、✕ 用 text-gray-900；悬停时恢复红底白字（保持原样式）。
 *
 * K2  [index-CfLTES7r.js] 顶栏「照片整理」标题按钮点击 → 切紧凑胶囊
 *     紧凑胶囊（深棕底 + 黄色文件夹 + 文字 + 下拉箭头）的代码在站点里本来就有，
 *     只是被硬编码的 `!1?` 挡住了，正常永远走不到。这里把那个分支接成 state：
 *       点标题按钮 → 隐藏完整顶栏、显示胶囊
 *       点胶囊       → 恢复完整顶栏（胶囊已有 onClick:()=>xe(!1)）
 *     只改判定条件与标题按钮的 onClick，不动工具栏其它按钮。
 */
'use strict';
const fs = require('fs');

function mustRep(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 170)}`);
  return s.replace(from, to);
}

// ---------------------------------------------------------------------------
// K1：工具分片
// ---------------------------------------------------------------------------
function patchTool(file) {
  let s = fs.readFileSync(file, 'utf8');

  // 原样式：bg-gray-500/70 text-white ... opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500
  const OLD = 'className:"absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-500/70 text-white text-[10px] leading-none flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500 transition",children:"✕"';

  // 新样式：常显；✕ 黑色；悬停时才变红底白字（原有红色圆形样式不变）
  const NEW = 'className:"absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-200 text-gray-900 text-[10px] leading-none flex items-center justify-center shadow-sm ring-1 ring-gray-300/70 opacity-100 hover:bg-red-500 hover:text-white hover:ring-red-500 transition",children:"✕"';

  s = mustRep(s, OLD, NEW, 'K1 徽标常显 + ✕ 黑色');
  console.log('OK   K1 徽标常显、✕ 改黑、悬停恢复红色');

  // 收尾：不应再有 opacity-0 的删除徽标
  if (s.includes('opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500')) {
    throw new Error('[收尾] K1 旧样式残留');
  }

  fs.writeFileSync(file, s);
  console.log(`✓ K1 完成（${s.length} 字节）`);
}

// ---------------------------------------------------------------------------
// K2：入口分片
// ---------------------------------------------------------------------------
function patchEntry(file) {
  let s = fs.readFileSync(file, 'utf8');

  // ---- 1) 把硬编码的 !1 换成 state ie ----
  // 渲染分支：return je||w&&!K?null:!1?u.jsx("header",{...紧凑胶囊...}):<完整顶栏>
  const OLD_COND = 'return je||w&&!K?null:!1?u.jsx("header",{className:`fixed top-0 left-0 right-0 z-50 flex justify-center py-2 pointer-events-none';
  const NEW_COND = 'return je||w&&!K?null:ie?u.jsx("header",{className:`fixed top-0 left-0 right-0 z-50 flex justify-center py-2 pointer-events-none';

  s = mustRep(s, OLD_COND, NEW_COND, 'K2 紧凑分支接上 state');
  console.log('OK   K2 紧凑胶囊分支由 !1 改为 state ie');

  // ---- 2) 标题按钮点击 → 进入紧凑模式 ----
  const OLD_BTN = 'children:"✕"})]}):oe?u.jsx("button",{className:`font-semibold text-sm sm:text-base truncate max-w-full min-w-0 text-center';
  const NEW_BTN = 'children:"✕"})]}):oe?u.jsx("button",{onClick:()=>xe(!0),className:`font-semibold text-sm sm:text-base truncate max-w-full min-w-0 text-center';

  s = mustRep(s, OLD_BTN, NEW_BTN, 'K2 标题按钮 onClick');
  console.log('OK   K2 「照片整理」按钮点击进入紧凑模式');

  // ---- 3) 工具配置：默认不要一进来就是紧凑模式 ----
  // photo-organizer 的 compactHeader:!0 会让首屏直接渲染胶囊，完整顶栏永远不出现。
  // 改成 !1 后：进页面 = 完整顶栏；点「照片整理」→ 胶囊；点胶囊 → 恢复。
  const OLD_COMPACT = 'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!0';
  const NEW_COMPACT = 'icon:"🗂️",scenes:["general","designer","content-creator"],compactHeader:!1';
  s = mustRep(s, OLD_COMPACT, NEW_COMPACT, 'K3 工具默认非紧凑');
  console.log('OK   K3 photo-organizer 默认显示完整顶栏');

  // ---- 4) 收尾校验 ----
  // 胶囊的切回回调必须还在（xe(!1)）
  if (s.split('onClick:()=>xe(!1)').length - 1 !== 1) {
    throw new Error('[收尾] 胶囊的切回回调丢失');
  }
  // 紧凑分支必须真的接上 ie
  if (s.split('?null:ie?u.jsx("header"').length - 1 !== 1) {
    throw new Error('[收尾] 紧凑分支未接上');
  }
  // 标题按钮必须能进紧凑
  if (s.split('onClick:()=>xe(!0)').length - 1 !== 1) {
    throw new Error('[收尾] 标题按钮未接上');
  }
  // 工具栏其它按钮仍在（更多 / 返回）
  for (const keep of ['aria-label":M("common.more")', 'aria-label":M("nav.back")']) {
    if (s.indexOf(keep) < 0) throw new Error(`[收尾] 误删了工具栏按钮 ${keep}`);
  }
  // photo-organizer 不能再默认紧凑
  if (s.indexOf('scenes:["general","designer","content-creator"],compactHeader:!0') >= 0) {
    throw new Error('[收尾] photo-organizer 仍是默认紧凑');
  }

  fs.writeFileSync(file, s);
  console.log(`✓ K2 完成（${s.length} 字节）`);
}

function main() {
  const entry = process.argv[2];
  const tool = process.argv[3];
  if (!entry || !tool) {
    console.error('用法：node patch_ui_compact.js <index-CfLTES7r.js> <index-Rt5cYZTs.js>');
    process.exit(1);
  }
  for (const f of [entry, tool]) {
    if (!fs.existsSync(f)) { console.error('✗ 文件不存在：' + f); process.exit(1); }
  }
  patchEntry(entry);
  patchTool(tool);
}

main();
