#!/usr/bin/env node
/* 一键部署到 GitHub Pages（纯 Node 18+，用 GitHub REST API，不需要本地 git）
 * 用法：
 *   node tools/deploy_github.cjs --token=<GitHub token> [--repo=mistake-book] [--owner=自动]
 * 或 export GITHUB_TOKEN=... 后 node tools/deploy_github.cjs
 * token 需要权限：classic → repo；fine-grained → Contents 读写 + Pages 读写 + Administration 写（新建仓库时）
 */
const fs = require('fs');
const path = require('path');

const API = 'https://api.github.com';
const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
function arg(name, def) {
  const p = args.find(a => a === '--' + name || a.startsWith('--' + name + '='));
  if (!p) return def;
  if (p === '--' + name) return true;
  return p.slice(name.length + 3);
}
const TOKEN = arg('token') || process.env.GITHUB_TOKEN;
const REPO = String(arg('repo', 'mistake-book'));
const DESC = String(arg('desc', '给家长用的错题记录本 PWA：拍照录入、间隔复习、导出打印'));
if (!TOKEN || TOKEN === true) {
  console.error('用法: node tools/deploy_github.cjs --token=<GitHub token> [--repo=mistake-book] [--owner=xxx]');
  process.exit(1);
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function api(method, ep, body) {
  const res = await fetch(API + ep, {
    method,
    headers: {
      'Authorization': 'Bearer ' + TOKEN,
      'Accept': 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'User-Agent': 'mistake-book-deploy'
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { /* ignore */ }
  if (!res.ok) {
    const err = new Error((json && json.message) || ('HTTP ' + res.status));
    err.status = res.status;
    throw err;
  }
  return json;
}

function listFiles(dir, rel) {
  rel = rel || '';
  let out = [];
  for (const name of fs.readdirSync(dir).sort()) {
    if (name === '.git' || name === '.DS_Store' || name === 'node_modules' || name === 'inbox') continue; // inbox 是本机收件箱（含题图），不能传到公开仓库
    const p = path.join(dir, name);
    const r = rel ? rel + '/' + name : name;
    if (fs.statSync(p).isDirectory()) out = out.concat(listFiles(p, r));
    else out.push({ p, r });
  }
  return out;
}

function encPath(r) {
  return r.split('/').map(encodeURIComponent).join('/');
}

(async function main() {
  console.log('token check ...');
  const me = await api('GET', '/user');
  const owner = String(arg('owner') || me.login);
  console.log('owner: ' + owner);

  // 1. 建仓库（已存在就忽略）
  try {
    await api('POST', '/user/repos', { name: REPO, description: DESC, private: false, auto_init: false });
    console.log('repo created: ' + owner + '/' + REPO);
  } catch (e) {
    if (e.status === 422) console.log('repo exists, will update files');
    else throw e;
  }

  const info = await api('GET', '/repos/' + owner + '/' + REPO);
  const branch = info.default_branch || 'main';

  // 2. 上传文件（README.md 优先，空仓库首个提交会建立默认分支）
  // 可选：--dir=<本地目录> 上传别的目录；--prefix=miniprogram 传到仓库子目录；--skip-pages 不动 Pages
  const SRC_DIR = arg('dir') ? path.resolve(String(arg('dir'))) : ROOT;
  const PREFIX = arg('prefix') ? String(arg('prefix')).replace(/^\/+|\/+$/g, '') + '/' : '';
  let files = listFiles(SRC_DIR);
  files.sort((a, b) => {
    const rank = r => (r === 'README.md' ? 0 : r === 'index.html' ? 1 : 2);
    return rank(a.r) - rank(b.r) || a.r.localeCompare(b.r);
  });
  let added = 0, updated = 0;
  for (const f of files) {
    const r = PREFIX + f.r;
    const content = fs.readFileSync(f.p).toString('base64');
    let sha = null;
    try {
      const cur = await api('GET', '/repos/' + owner + '/' + REPO + '/contents/' + encPath(r) + '?ref=' + encodeURIComponent(branch));
      sha = cur.sha;
    } catch (e) {
      if (e.status !== 404) throw e;
    }
    const body = { message: (sha ? 'update ' : 'add ') + r, content };
    if (sha) body.sha = sha;
    await api('PUT', '/repos/' + owner + '/' + REPO + '/contents/' + encPath(r), body);
    if (sha) updated++; else added++;
    console.log((sha ? 'update ' : 'add    ') + ' ' + r);
  }
  console.log('files: +' + added + ' ~' + updated);

  if (arg('skip-pages')) {
    console.log('skip-pages: done, repo = ' + owner + '/' + REPO);
    return;
  }

  // 3. 开启 GitHub Pages（branch / root）
  let pages = null;
  try {
    pages = await api('POST', '/repos/' + owner + '/' + REPO + '/pages', { source: { branch: branch, path: '/' } });
    console.log('pages enabled');
  } catch (e) {
    if (e.status === 409 || e.status === 422) {
      try {
        pages = await api('PUT', '/repos/' + owner + '/' + REPO + '/pages', { source: { branch: branch, path: '/' } });
        console.log('pages updated');
      } catch (e2) {
        console.log('pages update failed: ' + e2.message + ' (到仓库 Settings → Pages 手动把 Source 设为 ' + branch + ' /(root) 即可)');
      }
    } else {
      console.log('pages enable failed: ' + e.message);
    }
  }
  const url = (pages && pages.html_url) || ('https://' + owner.toLowerCase() + '.github.io/' + REPO + '/');
  console.log('PAGES URL: ' + url);

  // 4. 等首次构建完成并确认可访问
  for (let i = 0; i < 30; i++) {
    try {
      const b = await api('GET', '/repos/' + owner + '/' + REPO + '/pages/builds/latest');
      if (b.status === 'built') { console.log('build: built'); break; }
      if (b.status === 'errored') { console.log('build errored: ' + (b.error && b.error.message)); break; }
    } catch (e) { /* 首次构建记录可能还没生成 */ }
    await sleep(4000);
  }
  for (let i = 0; i < 10; i++) {
    try {
      const r = await fetch(url + (i === 0 ? '' : '?t=' + Date.now()), { method: 'GET' });
      if (r.status === 200) { console.log('LIVE: ' + url + ' (HTTP 200)'); return; }
      console.log('waiting ... HTTP ' + r.status);
    } catch (e) { console.log('waiting ... ' + e.message); }
    await sleep(5000);
  }
  console.log('已部署，链接可能还要一两分钟生效：' + url);
})().catch(e => {
  console.error('DEPLOY FAILED: ' + e.message + (e.body ? ' ' + JSON.stringify(e.body) : ''));
  process.exit(1);
});
