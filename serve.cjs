#!/usr/bin/env node
/* 零依赖静态服务器（只用于本机预览）：node serve.cjs [端口] */
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const PORT = Number(process.argv[2] || 8899);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.md': 'text/plain; charset=utf-8'
};

const obSync = require('./ob_sync.cjs');
let lastSync = null;
const JSON_HEAD = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const INBOX_DIR = path.join(ROOT, 'inbox');

function readBody(req, limit, cb) {
  var chunks = [], size = 0, tooBig = false;
  req.on('data', function (c) {
    size += c.length;
    if (size > limit) { tooBig = true; req.destroy(); return; }
    chunks.push(c);
  });
  req.on('end', function () {
    if (tooBig) return cb('too big', null);
    try { cb(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
    catch (e) { cb('bad json', null); }
  });
}
function listInbox() {
  var out = [];
  try {
    fs.mkdirSync(INBOX_DIR, { recursive: true });
    fs.readdirSync(INBOX_DIR).forEach(function (f) {
      if (!/\.json$/.test(f)) return;
      try {
        var j = JSON.parse(fs.readFileSync(path.join(INBOX_DIR, f), 'utf8'));
        if (j && j.id) out.push(j);
      } catch (e) { /* 忽略坏文件 */ }
    });
  } catch (e) { /* 目录不可用 */ }
  out.sort(function (a, b) { return (a.at || '') < (b.at || '') ? -1 : 1; });
  return out;
}

http.createServer(function (req, res) {
  // 允许跨源（试卷浏览页面在 8901/8910，向本服务 8899 上传圈题）
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  var p = decodeURIComponent((req.url || '/').split('?')[0]);

  // POST /api/inbox { subject, question_text, ..., image } → 收件箱（圈题工具上传，错题本打开时自动导入）
  if (req.method === 'POST' && p === '/api/inbox') {
    readBody(req, 40 * 1024 * 1024, function (err, payload) {
      if (err) { res.writeHead(err === 'too big' ? 413 : 400, JSON_HEAD); res.end(JSON.stringify({ ok: false, error: err })); return; }
      var id = 'q_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
      var item = Object.assign({}, payload || {}, { id: id, at: new Date().toISOString() });
      try {
        fs.mkdirSync(INBOX_DIR, { recursive: true });
        fs.writeFileSync(path.join(INBOX_DIR, id + '.json'), JSON.stringify(item));
        res.writeHead(200, JSON_HEAD);
        res.end(JSON.stringify({ ok: true, id: id }));
        console.log('[' + new Date().toISOString() + '] inbox +1: ' + id + ' ' + (item.subject || '') + ' ' + String(item.question_text || '').slice(0, 30));
      } catch (e) {
        res.writeHead(500, JSON_HEAD);
        res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
      }
    });
    return;
  }
  if (req.method === 'GET' && p === '/api/inbox') {
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify({ ok: true, items: listInbox() }));
    return;
  }
  if (req.method === 'POST' && p === '/api/inbox/ack') {
    readBody(req, 1024 * 1024, function (err, payload) {
      if (err) { res.writeHead(400, JSON_HEAD); res.end(JSON.stringify({ ok: false, error: err })); return; }
      var id = String((payload && payload.id) || '');
      if (!/^[A-Za-z0-9_]+$/.test(id)) { res.writeHead(400, JSON_HEAD); res.end(JSON.stringify({ ok: false, error: 'bad id' })); return; }
      try { fs.unlinkSync(path.join(INBOX_DIR, id + '.json')); } catch (e) { /* 已不存在 */ }
      res.writeHead(200, JSON_HEAD);
      res.end(JSON.stringify({ ok: true }));
    });
    return;
  }

  // POST /api/sync { db, images } → 实时写入 Obsidian 库（项目/错题本/）
  if (req.method === 'POST' && p === '/api/sync') {
    var chunks = [], size = 0, tooBig = false;
    req.on('data', function (c) {
      size += c.length;
      if (size > 80 * 1024 * 1024) { tooBig = true; req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      if (tooBig) { res.writeHead(413, JSON_HEAD); res.end(JSON.stringify({ ok: false, error: 'too big' })); return; }
      var payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
      catch (e) { res.writeHead(400, JSON_HEAD); res.end(JSON.stringify({ ok: false, error: 'bad json' })); return; }
      try {
        var r = obSync.syncToOB(payload.db || {}, payload.images || {});
        lastSync = r;
        res.writeHead(200, JSON_HEAD);
        res.end(JSON.stringify(r));
        console.log('[' + new Date().toISOString() + '] OB sync ok: ' + r.count + ' 题' + (r.removed ? '，软删 ' + r.removed + ' 篇' : ''));
      } catch (e) {
        res.writeHead(500, JSON_HEAD);
        res.end(JSON.stringify({ ok: false, error: String((e && e.message) || e) }));
        console.log('[OB sync error] ' + ((e && e.message) || e));
      }
    });
    return;
  }
  if (req.method === 'GET' && p === '/api/sync/status') {
    res.writeHead(200, JSON_HEAD);
    res.end(JSON.stringify(lastSync || { ok: false, at: null }));
    return;
  }

  if (p === '/') p = '/index.html';
  var f = path.join(ROOT, path.normalize(p).replace(/^[/\\]+/, ''));
  if (f.indexOf(ROOT) !== 0) { res.writeHead(403); res.end('forbidden'); return; }
  fs.readFile(f, function (err, buf) {
    if (err) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(f).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(buf);
  });
}).listen(PORT, '127.0.0.1', function () {
  console.log('错题本已启动: http://127.0.0.1:' + PORT + '/');
});
