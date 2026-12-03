/* 上传 Release 资产（替换同名旧资产）。
 * 用法: node tools/upload_release.js <tag> <file...>
 * 需要环境变量 GITHUB_TOKEN。走 api.github.com 直连（代理对上传不友好）。 */
const fs = require('fs');
const path = require('path');

const token = process.env.GITHUB_TOKEN;
const repo = process.env.GITHUB_REPO || 'MadLife77/Files-organization';
const [tag, ...files] = process.argv.slice(2);
if (!token || !tag || !files.length) {
  console.error('usage: GITHUB_TOKEN=... node upload_release.js <tag> <file...>');
  process.exit(2);
}

const api = `https://api.github.com/repos/${repo}`;
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: 'application/vnd.github+json',
  'User-Agent': 'files-organization-release'
};

async function json(url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { ...headers, ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${r.status} ${url}\n${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : null;
}

(async () => {
  const rel = await json(`${api}/releases/tags/${tag}`);
  console.log(`release ${rel.tag_name} (${rel.id})`);

  for (const f of files) {
    const name = path.basename(f);
    const size = fs.statSync(f).size;

    // 同名资产先删，否则上传会 422
    const old = (rel.assets || []).find((a) => a.name === name);
    if (old) {
      await json(`${api}/releases/assets/${old.id}`, { method: 'DELETE' });
      console.log(`  删除旧资产 ${name}`);
    }

    const uploadUrl = `https://uploads.github.com/repos/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(name)}`;
    const r = await fetch(uploadUrl, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/octet-stream', 'Content-Length': String(size) },
      body: fs.readFileSync(f)
    });
    const body = await r.text();
    if (!r.ok) throw new Error(`上传失败 ${r.status} ${body.slice(0, 400)}`);
    const a = JSON.parse(body);
    console.log(`  上传 ${a.name} ${a.size} B`);
  }

  const after = await json(`${api}/releases/tags/${tag}`);
  console.log('--- 资产清单 ---');
  for (const a of after.assets) console.log(`  ${a.name} ${a.size} B`);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
