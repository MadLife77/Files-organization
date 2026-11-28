const fs = require('fs');
const file = process.argv[2];
let src = fs.readFileSync(file, 'utf8');
const step = (name, old, nw) => {
  const count = src.split(old).length - 1;
  if (count !== 1) { console.error(name + ' count=' + count); process.exit(1); }
  src = src.replace(old, nw);
  const tmp = file + '.step';
  fs.writeFileSync(tmp, src, 'utf8');
  console.log(name + ' written');
};
step('B1 隐藏悬浮坞', 'className:"fixed bottom-1 left-1/2 -translate-x-1/2 z-50"', 'className:"hidden"');
step('B2s 常驻帮助按钮（简版）', 'children:[n,!b&&r.jsxs("div",{ref:A,', 'children:[n,!b&&r.jsx(re,{to:c(`/${f}/guide`),className:"fixed bottom-3 right-3 z-50 w-10 h-10 rounded-full bg-gray-600/85 text-white shadow-lg flex items-center justify-center text-xl",title:e("common.help"),"aria-label":e("common.help"),children:"❓"}),!b&&r.jsxs("div",{ref:A,');
