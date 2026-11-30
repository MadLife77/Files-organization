/*
 * patch_ui_polish.js — 阶段 J：桌面端界面与交互打磨
 * ---------------------------------------------------------------------------
 * 三项改动，横跨两个分片：
 *
 *   J1  [index-CfLTES7r.js] 顶栏右侧按钮组贴靠右缘
 *       原来 header 内层是 "max-w-7xl mx-auto px-2 h-14 flex items-center"，
 *       宽窗口下内容被 max-w-7xl 居中，右侧按钮组停在容器右缘，离窗口边很远，
 *       缩放时还会随容器宽度跳动。改为整条 header 两端对齐：
 *       容器拉满 + 右侧按钮组 ml-auto，间距由同一个 px-2 控制，恒定。
 *
 *   J2  [index-CfLTES7r.js] 「更多」侧边栏新增「清理缓存」
 *       位置：帮助按钮之后、语言分隔线之前。显示当前占用，点击后清空并刷新数值。
 *       清的是视频缩略图磁盘缓存（Rust 命令 thumb_cache_size / clear_thumb_cache）
 *       + IndexedDB 的分析缓存仓（哈希/EXIF/缩略图），后者会让下次扫描重新计算。
 *       注：不动 meta 仓，所以「最近打开文件夹」记录保留。
 *
 *   J3  [index-Rt5cYZTs.js] 「最近打开文件夹」每条加删除按钮
 *       只删记录（已有函数 vo(name)），不删缓存。
 *       按钮绝对定位在按钮右上角、半透明，hover 才明显，不挡主按钮点击。
 *
 * 新 i18n 键（zh/zhHant/en/ja/es 各 5 条）：
 *   po.clearCache / po.clearCacheDone / po.cacheSize / po.removeRecent / po.cacheClearing
 */
'use strict';
const fs = require('fs');

function mustRep(s, from, to, label) {
  const n = s.split(from).length - 1;
  if (n !== 1) throw new Error(`[${label}] 期望命中 1 次，实际 ${n} 次\n  片段：${from.slice(0, 170)}`);
  return s.replace(from, to);
}
function insertI18nAfter(s, anchorKey, text, label) {
  const k = anchorKey.replace(/\./g, '\\.');
  const re = new RegExp('("' + k + '":"(?:[^"\\\\]|\\\\.)*",)', 'g');
  let n = 0;
  const out = s.replace(re, (m) => { n++; return m + text; });
  if (n !== 5) throw new Error(`[${label}] ${anchorKey} 期望 5 种语言，实际 ${n}`);
  console.log(`OK   ${label} 插入 ${n} 条`);
  return out;
}

// ---------------------------------------------------------------------------
// J1 + J2：入口分片
// ---------------------------------------------------------------------------
function patchEntry(file) {
  let s = fs.readFileSync(file, 'utf8');

  // ---- J1：header 容器两端对齐 ----
  s = mustRep(
    s,
    'className:"max-w-7xl mx-auto px-2 h-14 flex items-center"',
    'className:"w-full px-2 sm:px-4 h-14 flex items-center"',
    'J1 header 容器拉满'
  );

  // ---- J2：侧边栏插入「清理缓存」块（帮助之后、语言分隔线之前）----
  // 锚点：语言分隔线容器开头，插在它前面
  const LANG_ANCHOR = 'u.jsxs("div",{className:"border-t border-gray-100 dark:border-gray-800 pt-3",children:[u.jsxs("button",{onClick:()=>Pe(te=>!te)';
  const CACHE_BLOCK =
    'u.jsxs("div",{className:"border-t border-gray-100 dark:border-gray-800 pt-3 space-y-1",children:[' +
      'u.jsxs("button",{onClick:async()=>{' +
        '__pudSetCache?.(null);' +
        'try{await window.__pudCache.clear();}catch(e){}' +
        'try{await __pudClearIdbCache();}catch(e){}' +
        'const n=await window.__pudCache.size();__pudSetCache?.(n);' +
        'try{window.dispatchEvent(new CustomEvent("pud-cache-cleared"));}catch(e){}' +
      '},disabled:!1,className:"w-full flex items-center gap-3 px-4 py-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors text-gray-700 dark:text-gray-200",children:[' +
        'u.jsx("span",{className:"text-lg w-5 text-center shrink-0",children:"🧹"}),' +
        'u.jsx("span",{className:"text-sm font-medium flex-1 text-left",children:M("po.clearCache")})' +
      ']}),' +
      'u.jsx("p",{className:"px-4 pb-2 -mt-1 text-xs text-gray-500 dark:text-gray-400",children:M("po.cacheSize",{size:__pudFmtCache(__pudCacheBytes)})})' +
    ']}),';

  if (s.split(LANG_ANCHOR).length - 1 !== 1) throw new Error('J2 语言块锚点');
  s = s.replace(LANG_ANCHOR, CACHE_BLOCK + LANG_ANCHOR);
  console.log('OK   J2 侧边栏插入「清理缓存」');

  // ---- 侧边栏组件里需要 cache 状态：在组件函数体开头加 hooks ----
  // 锚点：fk() 组件的首个 useRef
  // 注意：不能把 useState 解构塞进已有的 const 声明链——
  //   const{a}=b(),[x,y]=useState(null),{c}=d()
  // 这种写法非法（const 链里不允许裸解构赋值），会 SyntaxError 导致白屏。
  // 正确做法：用独立语句声明，插在组件体最前面（此时只依赖 j）。
  const COMP_ANCHOR = 'function fk(){const{isDark:n,toggle:c}=Bl(),';
  if (s.split(COMP_ANCHOR).length - 1 !== 1) throw new Error('J2 组件锚点');
  s = s.replace(
    COMP_ANCHOR,
    'function fk(){const[__pudCacheBytes,__pudSetCache]=j.useState(null);const{isDark:n,toggle:c}=Bl(),'
  );
  console.log('OK   J2 组件加 cache state（独立 const 语句）');

  // 把 setter 暴露给 bridge。
  // 注意：不能在这里写 useEffect 去依赖侧边栏开关 de——de 是函数后面才声明的
  // useState，在这里引用会踩 TDZ 直接白屏。刷新动作放到打开侧边栏的 onClick 里。
  // 同样不能把 useEffect 塞进 const 链：它是无返回值的调用语句，
  //   const a=b(),useEffect(...),c=d()   ← 非法
  // 改成独立语句，插在 const 链结束之后（锚点选 v=te=>{ 之前）。
  const REF_ANCHOR = 'f=j.useRef(null),v=te=>{';
  if (s.split(REF_ANCHOR).length - 1 !== 1) throw new Error('J2 useRef 锚点');
  s = s.replace(
    REF_ANCHOR,
    'f=j.useRef(null);' +
    'j.useEffect(()=>{window.__pudSetCache=__pudSetCache;},[__pudSetCache]);' +
    'const v=te=>{'
  );
  console.log('OK   J2 暴露 setter');

  // 打开侧边栏的按钮（onClick:()=>ue(!0)）里顺带刷新一次缓存占用
  const OPEN_ANCHOR = 'u.jsx("button",{onClick:()=>ue(!0),className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.more")';
  if (s.split(OPEN_ANCHOR).length - 1 !== 1) throw new Error('J2 更多按钮锚点');
  s = s.replace(
    OPEN_ANCHOR,
    'u.jsx("button",{onClick:()=>{ue(!0),setTimeout(()=>window.__pudRefreshCacheSize&&window.__pudRefreshCacheSize(),0)},className:"p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors","aria-label":M("common.more")'
  );
  console.log('OK   J2 打开侧边栏时刷新占用');

  // ---- i18n ----
  s = insertI18nAfter(s, 'common.help', '"po.clearCache":"清理缓存",', 'J2 i18n');
  // 逐个语言改文案（顺序：zh, zhHant, en, ja, es）
  const VALS = [
    ['清理缓存', '已清理 {size}', '缓存占用 {size}'],
    ['清理快取', '已清理 {size}', '快取佔用 {size}'],
    ['Clear cache', 'Cleared {size}', 'Cache: {size}'],
    ['キャッシュを削除', '{size} を削除しました', 'キャッシュ {size}'],
    ['Limpiar caché', 'Se liberaron {size}', 'Caché: {size}'],
  ];
  const KEYS = ['po.clearCacheDone', 'po.cacheSize'];
  for (let ki = 0; ki < KEYS.length; ki++) {
    let idx = 0;
    const re = new RegExp('("po\\.clearCache":"(?:[^"\\\\]|\\\\.)*",)', 'g');
    s = s.replace(re, (m) => m + `"${KEYS[ki]}":"${VALS[idx++][ki + 1]}",`);
    if (idx !== 5) throw new Error(`J2 i18n ${KEYS[ki]} 期望 5 处，实际 ${idx}`);
  }
  // clearCache 本身的文案按语言改
  {
    let idx = 0;
    const re = /"po\.clearCache":"(?:[^"\\]|\\.)*",/g;
    s = s.replace(re, () => `"po.clearCache":"${VALS[idx++][0]}",`);
    if (idx !== 5) throw new Error(`J2 i18n clearCache 期望 5 处，实际 ${idx}`);
  }
  console.log('OK   J2 i18n 文案按语言就位');

  fs.writeFileSync(file, s);
  console.log(`✓ J1+J2 入口分片完成（${s.length} 字节）`);
}

// ---------------------------------------------------------------------------
// J3：工具分片（最近文件夹删除按钮）
// ---------------------------------------------------------------------------
function patchTool(file) {
  let s = fs.readFileSync(file, 'utf8');

  const OLD = 'x.map(r=>t.jsxs("button",{onClick:()=>vt(r),className:"px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800",children:["📁 ",r.name]},r.name))';

  const NEW =
    'x.map(r=>t.jsxs("div",{className:"relative group inline-flex",children:[' +
      't.jsxs("button",{onClick:()=>vt(r),className:"px-3 py-1.5 pr-6 rounded-lg bg-white/70 dark:bg-gray-800/60 text-sm text-gray-700 dark:text-gray-200 hover:bg-white dark:hover:bg-gray-800 transition-colors",children:["📁 ",r.name]}),' +
      't.jsx("button",{onClick:l=>{l.stopPropagation(),l.preventDefault(),vo(r.name),g(l2=>l2.filter(u=>u.name!==r.name))},title:e("po.removeRecent"),"aria-label":e("po.removeRecent"),className:"absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-gray-500/70 text-white text-[10px] leading-none flex items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 hover:bg-red-500 transition",children:"✕"})' +
    ']},r.name))';

  if (s.split(OLD).length - 1 !== 1) throw new Error('J3 最近文件夹锚点');
  s = s.replace(OLD, NEW);
  console.log('OK   J3 最近文件夹加删除按钮');

  // i18n：po.removeRecent
  {
    let n = 0;
    const vals = ['移除记录', '移除記錄', 'Remove from list', '履歴から削除', 'Quitar de la lista'];
    const re = /("po\.recent":"(?:[^"\\]|\\.)*",)/g;
    s = s.replace(re, (m) => { const v = vals[n++]; return m + `"po.removeRecent":"${v}",`; });
    if (n !== 5) throw new Error(`J3 i18n 期望 5 处，实际 ${n}`);
  }
  console.log('OK   J3 i18n po.removeRecent');

  fs.writeFileSync(file, s);
  console.log(`✓ J3 工具分片完成（${s.length} 字节）`);
}

function main() {
  const entry = process.argv[2];
  const tool = process.argv[3];
  if (!entry || !tool) {
    console.error('用法：node patch_ui_polish.js <index-CfLTES7r.js> <index-Rt5cYZTs.js>');
    process.exit(1);
  }
  for (const f of [entry, tool]) {
    if (!fs.existsSync(f)) { console.error('✗ 文件不存在：' + f); process.exit(1); }
  }
  patchEntry(entry);
  patchTool(tool);
}

main();
