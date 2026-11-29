/*
 * patch_remove_backup.js — 阶段 H：彻底移除「备份管理」+ 详情面板复用卡片缩略图 + 重复视频组入口
 * ---------------------------------------------------------------------------
 * 全部改动都在 index-Rt5cYZTs.js（工具分片）。
 *
 * 一、移除备份管理（入口 / 抽屉 / IndexedDB 备份库 / 复制到 临时回收 的删除实现）
 *   H1  删除 uo（备份管理抽屉）整个组件
 *   H2  删除 co（备份批次预览）+ 其常量 pt/po
 *   H3  删除「🗂️ 备份管理」按钮
 *   H4  删除 uo 的渲染点
 *   H5  删除 Ae（恢复）/ Dt（彻底清空）两个 useCallback
 *   H6  删除 ft / kt 两个 state（抽屉开关、批次列表）
 *   H7  删除启动时 Re().then(Te)
 *   H8  删除 IndexedDB 的 backups 对象仓
 *   H9  删除 Re / dt / ut（批次读写）
 *   H10 删除 Qt / to / oo / ro（时间戳目录、预览取图、按路径写回、清空目录）
 *   H11 重写 eo：不再复制到 临时回收，直接把每个文件交给 removeEntry
 *       （bridge 侧 removeEntry 传 toTrash:true → Rust 走 SHFileOperationW 进系统回收站）
 *   H12 删除/改写相关 i18n（5 种语言）
 *   H13 删除删除结果横幅里的「已备份到…」「一键撤销恢复」两个元素，
 *       只保留失败清单（成功已由 toast 提示）
 *
 * 二、详情面板缩略图复用卡片那张（截图里的破图）
 *   H14 Zt 里缩略图取值加一路兜底：window.__pudThumbUrl(e.path)
 *       并订阅 bridge 的 'pud-thumb' 事件重新渲染（bridge 侧同一 objectURL 复用）
 *
 * 三、顶部「重复视频组」入口
 *   H15 概览统计 J 增加 vdup
 *   H16 概览磁贴增加一枚「重复视频组」→ H("vdup")
 *
 * 保留（不是备份功能）：
 *   re="临时回收" / TRASH_LEGACY —— 扫描时跳过旧版本留下的回收目录
 *   blurThreshold / po.view.blur —— 照片模糊
 *   Xd / po.view.vdup —— 重复视频视图本身
 */
'use strict';
const fs = require('fs');

function mustCut(s, from, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 150)}`);
  return s.replace(from, '');
}
function mustRep(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 150)}`);
  return s.replace(from, to);
}
/* 按起止标记整段切除（end 标记保留） */
function cutBetween(s, startMark, endMark, label, minLen) {
  const a = s.indexOf(startMark);
  if (a < 0) throw new Error(`[${label}] 未找到起点：${startMark.slice(0, 80)}`);
  const b = s.indexOf(endMark, a + startMark.length);
  if (b < 0) throw new Error(`[${label}] 未找到终点：${endMark.slice(0, 80)}`);
  const len = b - a;
  if (minLen && len < minLen) throw new Error(`[${label}] 片段过短（${len} B），边界可疑`);
  console.log(`OK   ${label}（切除 ${len} B）`);
  return s.slice(0, a) + s.slice(b);
}
/* 删 i18n 键：值可能是双引号串，也可能是单引号串（英文里含 " 的那几条） */
function delI18n(s, key, label) {
  const k = key.replace(/\./g, '\\.');
  const re = new RegExp('"' + k + '":(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'),', 'g');
  let n = 0;
  const out = s.replace(re, () => { n++; return ''; });
  if (n !== 5) throw new Error(`[${label}] ${key} 期望 5 种语言，实际 ${n}`);
  console.log(`OK   ${label} 删除 ${key}（5 种语言）`);
  return out;
}
function setI18n(s, key, vals, label) {
  const k = key.replace(/\./g, '\\.');
  const re = new RegExp('"' + k + '":(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\')', 'g');
  let i = 0;
  const out = s.replace(re, () => `"${key}":"${vals[i++]}"`);
  if (i !== 5) throw new Error(`[${label}] ${key} 期望 5 种语言，实际 ${i}`);
  console.log(`OK   ${label} 改写 ${key}（5 种语言）`);
  return out;
}
function insertI18nAfter(s, key, text, label) {
  const k = key.replace(/\./g, '\\.');
  const re = new RegExp('("' + k + '":(?:"(?:[^"\\\\]|\\\\.)*"|\'(?:[^\'\\\\]|\\\\.)*\'),)', 'g');
  let n = 0;
  const out = s.replace(re, (m) => { n++; return m + text; });
  if (n !== 5) throw new Error(`[${label}] ${key} 期望 5 种语言，实际 ${n}`);
  console.log(`OK   ${label} 在 ${key} 后插入新键（5 种语言）`);
  return out;
}

function main() {
  const tool = process.argv[2];
  const entry = process.argv[3];
  const guide = process.argv[4];
  if (!tool || !entry || !guide) {
    console.error('用法：node patch_remove_backup.js <index-Rt5cYZTs.js> <index-CfLTES7r.js> <photo-organizer-DfUVYpOH.js>');
    process.exit(1);
  }
  for (const f of [tool, entry, guide]) {
    if (!fs.existsSync(f)) { console.error('✗ 文件不存在：' + f); process.exit(1); }
  }
  let s = fs.readFileSync(tool, 'utf8');

  // ======================= 一、移除备份管理 =======================

  // ---- H1：uo 备份管理抽屉 ----
  s = cutBetween(s, 'function uo({open:e,batches:o,', 'function ho({open:e,items:o,', 'H1 删除 uo 备份抽屉', 1000);

  // ---- H2：co 批次预览 + 常量 pt/po ----
  s = cutBetween(s, 'const pt=60,po=4;function co({root:e,batch:o,', 'function ho({open:e,items:o,', 'H2 删除 co 批次预览', 1000);

  // ---- H3：备份管理按钮 ----
  s = cutBetween(s, 't.jsxs("button",{onClick:()=>Je(!0)', 't.jsxs("select",{value:M.density,', 'H3 删除「备份管理」按钮', 100);

  // ---- H4：uo 渲染点 ----
  s = cutBetween(s, 't.jsx(uo,{open:ft,', 't.jsx(ho,{open:yt,', 'H4 删除 uo 渲染点', 100);

  // ---- H5：Ae 恢复 / Dt 彻底清空 ----
  s = cutBetween(s, 'Ae=d.useCallback(async(r,l=null)=>{', 'Mt=d.useCallback(', 'H5 删除 Ae/Dt', 300);

  // ---- H6：抽屉 state ----
  s = mustRep(s,
    '[ft,Je]=d.useState(!1),[yt,ye]=d.useState(!1),[kt,Te]=d.useState([]),',
    '[yt,ye]=d.useState(!1),', 'H6 删除 ft/kt state');

  // ---- H7：启动不再读备份库 ----
  s = mustRep(s, 'fo().then(_),Ne().then(g),Re().then(Te);', 'fo().then(_),Ne().then(g);', 'H7 启动去掉 Re()');

  // ---- H8：IndexedDB 去掉 backups 仓 ----
  s = mustRep(s, 'const go="pudone-photo-organizer",le="meta",je="cache",xe="backups",mo=1;',
    'const go="pudone-photo-organizer",le="meta",je="cache",mo=1;', 'H8a 去掉 xe 常量');
  s = mustRep(s, ',n.objectStoreNames.contains(xe)||n.createObjectStore(xe)',
    '', 'H8b 去掉 backups 对象仓');

  // ---- H9：Re / dt / ut ----
  s = cutBetween(s, 'async function Re(){', 'const wo=256,', 'H9 删除 Re/dt/ut', 200);
  s = mustRep(s, 'l.batch&&(await dt(l.batch),Te(await Re()));', '', 'H9b 删除不再写备份库');

  // ---- H10 + H11：Qt/to/oo/ro 整段替换为「直接进回收站」的 eo ----
  s = cutBetween(s, 'function Qt(e=new Date){', 'async function xt(e,o,a,n){',
    'H10+H11 重写删除实现（直接进回收站）', 1000);
  s = mustRep(s, 'async function xt(e,o,a,n){',
    'async function eo(e,o,a,n){const s=[],i=[];let c=!1;for(let h=0;h<o.length;h++){if(n()){c=!0;break}const D=o[h];a({done:h,total:o.length,current:D.path});try{if(!D.handle)throw new Error("no-handle");const{dirs:x,name:g}=be(D.path);await(await G(e,x)).removeEntry(g),s.push(D.path)}catch(y){i.push({path:D.path,reason:String(y?.message||y)})}}return a({done:o.length,total:o.length,current:""}),{deleted:s,failed:i,stopped:c}}async function xt(e,o,a,n){',
    'H11 新 eo 就位');

  // ---- H13：删除结果横幅只保留失败清单 ----
  s = cutBetween(s, 'Q&&t.jsxs("div",{className:"shrink-0 px-3 py-2 bg-green-50',
    '!z&&J&&t.jsxs(', 'H13 横幅去掉「已备份」「撤销」', 200);
  s = mustRep(s, '!z&&J&&t.jsxs(',
    'Q&&Q.failed.length>0&&t.jsxs("div",{className:"shrink-0 px-3 py-2 bg-red-50 dark:bg-red-900/20 border-b border-red-200 dark:border-red-800 text-xs",children:[t.jsxs("p",{className:"text-red-600 dark:text-red-400",children:["❌ ",e("po.failedList",{n:Q.failed.length}),"：",Q.failed.slice(0,5).map(r=>r.path).join("、")]}),t.jsx("button",{onClick:()=>Me(null),className:"mt-1 px-2 py-0.5 rounded border border-red-400 text-red-700 dark:text-red-300",children:e("po.dismiss")})]}),!z&&J&&t.jsxs(',
    'H13b 红色失败清单就位');
  s = mustRep(s, 'Me({batch:l.batch,deleted:l.deleted.length,failed:l.failed})',
    'Me({failed:l.failed})', 'H13c Q 只留失败清单');

  // ---- H12：i18n ----
  for (const k of [
    'po.backupMgr', 'po.restore', 'po.purge', 'po.restoreDone', 'po.restoreFail',
    'po.purgeTitle', 'po.purgeMsg', 'po.purgeDone', 'po.purgeFail',
    'po.backupTip', 'po.backupEmpty', 'po.bkPreview', 'po.bkHide', 'po.bkLoadMore',
    'po.bkRestoreOne', 'po.bkMissing', 'po.bkNoRoot', 'po.bkOtherTip',
    'po.backedUp', 'po.undo',
  ]) s = delI18n(s, k, 'H12');

  s = setI18n(s, 'po.subtitle', [
    '打开本机照片文件夹，按时间、重复、相似、模糊、体积多维度筛查，勾选一键清理，删除的文件直接进入系统回收站。',
    '開啟本機照片資料夾，依時間、重複、相似、模糊、體積多維度篩查，勾選一鍵清理，刪除的檔案直接進入系統資源回收筒。',
    'Open a local photo folder and sift through it by date, duplicates, similarity, blur and size. Deleted files go straight to the Recycle Bin.',
    'ローカルの写真フォルダを開き、日付・重複・類似・ブレ・容量など複数の切り口で一気に仕分けします。削除したファイルはゴミ箱へ移動します。',
    'Abre una carpeta local de fotos y revísala por fecha, duplicados, similitud, desenfoque y tamaño. Los archivos borrados van directos a la papelera de reciclaje.',
  ], 'H12');
  s = setI18n(s, 'po.step3d', [
    '删除的文件直接进入系统回收站，可随时还原。',
    '刪除的檔案直接進入系統資源回收筒，可隨時還原。',
    'Deleted files go straight to the Recycle Bin and can be restored.',
    '削除したファイルはゴミ箱へ移動し、いつでも復元できます。',
    'Los archivos borrados van a la papelera de reciclaje y se pueden restaurar.',
  ], 'H12');
  s = setI18n(s, 'po.confirmDelMsg', [
    '共 {size}。删除后文件进入系统回收站，可随时还原。',
    '共 {size}。刪除後檔案進入系統資源回收筒，可隨時還原。',
    '{size} in total. Deleted files go to the Recycle Bin and can be restored.',
    '合計 {size}。削除したファイルはゴミ箱へ移動し、いつでも復元できます。',
    '{size} en total. Los archivos borrados van a la papelera de reciclaje y se pueden restaurar.',
  ], 'H12');
  s = setI18n(s, 'po.deleteDone', [
    '已删除 {n} 张', '已刪除 {n} 張', 'Deleted {n} photos',
    '{n} 枚を削除しました', 'Se borraron {n} fotos',
  ], 'H12');
  s = setI18n(s, 'po.failedList', [
    '{n} 张删除失败', '{n} 張刪除失敗', '{n} files could not be deleted',
    '{n} 枚の削除に失敗しました', '{n} archivos no se pudieron borrar',
  ], 'H12');

  // ======================= 二、详情面板缩略图 =======================

  // ---- H14：Zt 加事件订阅 + 缩略图兜底 ----
  s = mustRep(s,
    'function Zt({item:e,blurThreshold:o,onClose:a,onOpen:n,t:p}){if(!e)return null;',
    'function Zt({item:e,blurThreshold:o,onClose:a,onOpen:n,t:p}){const[,__pudTk]=d.useState(0);d.useEffect(()=>{const __f=()=>__pudTk(x=>x+1);return window.addEventListener("pud-thumb",__f),()=>window.removeEventListener("pud-thumb",__f)},[]);if(!e)return null;',
    'H14a Zt 订阅缩略图事件');
  s = mustRep(s, 'const D=We(e.path,e.thumb);',
    'const D=We(e.path,e.thumb)||(window.__pudThumbUrl?window.__pudThumbUrl(e.path):null)||null;',
    'H14b Zt 缩略图兜底');

  // ======================= 三、重复视频组入口 =======================

  // ---- H15：概览统计加 vdup ----
  s = mustRep(s,
    'return{count:O.length,bytes:ve(O),from:r,to:l,dup:X.length,sim:ne.length,low:ie.length}},[O,X.length,ne.length,ie.length])',
    'return{count:O.length,bytes:ve(O),from:r,to:l,dup:X.length,sim:ne.length,low:ie.length,vdup:Xd.length}},[O,X.length,ne.length,ie.length,Xd.length])',
    'H15 概览统计加 vdup');

  // ---- H16：磁贴 ----
  s = mustRep(s,
    't.jsx(we,{label:e("po.ovDup"),value:`${J.dup}`,sub:e("po.groups"),onClick:()=>H("dup")}),',
    't.jsx(we,{label:e("po.ovDup"),value:`${J.dup}`,sub:e("po.groups"),onClick:()=>H("dup")}),t.jsx(we,{label:e("po.ovVDup"),value:`${J.vdup}`,sub:e("po.groups"),onClick:()=>H("vdup")}),',
    'H16 增加「重复视频组」磁贴');
  s = insertI18nAfter(s, 'po.ovDup', '"po.ovVDup":"重复视频组",', 'H16');
  s = setI18n(s, 'po.ovVDup', [
    '重复视频组', '重複影片組', 'Duplicate video groups',
    '重複動画グループ', 'Grupos de vídeos duplicados',
  ], 'H16');

  // ======================= 收尾校验 =======================
  // 只查「唯一且特征明显」的残留，避免 Xdt( / Xft, 这类子串误判
  const gone = [
    ['uo 组件', 'function uo('],
    ['co 组件', 'function co('],
    ['Ae 恢复', 'Ae=d.useCallback'],
    ['Dt 清空', 'Dt=d.useCallback'],
    ['Re 读库', 'async function Re('],
    ['dt 写库', 'async function dt('],
    ['ut 删库', 'async function ut('],
    ['Qt 时间戳目录', 'function Qt(e=new Date)'],
    ['to 预览取图', 'async function to('],
    ['oo 按路径写回', 'async function oo('],
    ['ro 清空目录', 'async function ro('],
    ['backups 对象仓', 'xe="backups"'],
    ['备份管理按钮', 'po.backupMgr'],
    ['备份批次预览', 'po.bkPreview'],
    ['恢复', 'po.restore"'],
    ['彻底清空', 'po.purge"'],
    ['一键撤销', 'po.undo'],
    ['已备份提示', 'po.backedUp'],
    ['备份批次空态', 'po.backupEmpty'],
    ['备份说明', 'po.backupTip'],
    ['复制到临时回收', 'const D=await G(e,[re,p],!0)'],
  ];
  for (const [name, pat] of gone) {
    const n = s.split(pat).length - 1;
    if (n !== 0) throw new Error(`[收尾] ${name} 仍有 ${n} 处残留（${pat}）`);
  }
  // 必须保留的
  for (const keep of [
    'const re="临时回收"',   // 扫描时跳过旧版本留下的回收目录
    'po.view.vdup',          // 重复视频视图本身
    'Xd=d.useMemo',          // 视频重复分组
    'blurThreshold',         // 照片模糊
    'po.ovVDup',             // 新入口
  ]) {
    if (s.indexOf(keep) < 0) throw new Error(`[收尾] 误删了必须保留的 ${keep}`);
  }
  // 新增入口必须真的接上渲染
  if (s.split('onClick:()=>H("vdup")').length - 1 !== 1) throw new Error('[收尾] 重复视频组磁贴未接上');
  if (s.split('window.__pudThumbUrl').length - 1 !== 2) throw new Error('[收尾] 详情面板缩略图兜底未接上');

  fs.writeFileSync(tool, s);
  console.log(`\n✓ 阶段 H 完成，输出 ${s.length} 字节`);

  // ======================= 四、宣传文案同步 =======================
  // 介绍页/工具卡里还写着「删除前自动备份」，与现在的行为不符，一并改掉。
  let en = fs.readFileSync(entry, 'utf8');
  en = mustRep(en, '删除前自动备份到本地目录，可随时一键撤销恢复',
    '删除的文件直接进入系统回收站，可随时还原', 'H17 工具卡描述');
  en = mustRep(en, '删除前自动备份可随时撤销', '删除的文件直接进系统回收站', 'H17 工具卡描述（简）');
  en = mustRep(en, '本地照片一键筛查清理，删前自动备份', '本地照片一键筛查清理，删前不留备份堆', 'H17 口号');
  fs.writeFileSync(entry, en);
  console.log(`✓ 阶段 H 入口分片完成，输出 ${en.length} 字节`);

  let gd = fs.readFileSync(guide, 'utf8');
  gd = mustRep(gd, '删除前自动备份，随时可恢复。', '删除的文件直接进系统回收站，随时可还原。', 'H18 介绍页副标题');
  gd = mustRep(gd, '删除前自动备份到本地目录，可随时撤销恢复。', '删除的文件直接进系统回收站，可随时还原。', 'H18 介绍页 meta');
  gd = mustRep(gd,
    '{title:"删前必备份，随时可撤销",description:"每个文件都会先复制到带时间戳的 _pudone_backup 目录，再删除原文件。一键即可把整批照片按原路径恢复回去。"}',
    '{title:"删前进系统回收站",description:"删除的文件直接移入系统回收站，不额外占用一份磁盘副本。发现误删就在回收站里还原，照片一张都不会丢。"}',
    'H18 介绍页特性');
  gd = mustRep(gd,
    '确认张数与总体积后执行。文件先复制进 _pudone_backup 再删除，随时可用「一键撤销恢复」或备份管理抽屉把任意一批找回来。',
    '确认张数与总体积后执行，文件直接移入系统回收站，随时可在回收站里还原。',
    'H18 介绍页步骤');
  gd = mustRep(gd,
    '每张选中的照片都会先按原相对路径复制到同目录下带时间戳的 _pudone_backup 文件夹，复制成功后才删除原文件；任一文件备份失败就跳过删除并标红提示。任意一批备份都可以一键恢复。',
    '每张选中的照片都会直接移入系统回收站，可以随时还原。删除失败的文件会列出来并标红提示，不会静默丢失。',
    'H18 介绍页 FAQ');
  fs.writeFileSync(guide, gd);
  console.log(`✓ 阶段 H 介绍页完成，输出 ${gd.length} 字节`);
}

main();
