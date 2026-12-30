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

http.createServer(function (req, res) {
  var p = decodeURIComponent((req.url || '/').split('?')[0]);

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
