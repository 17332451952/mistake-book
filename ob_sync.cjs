/* 把错题本数据同步到 Obsidian 库（OB）——只同步「记录文档」，不同步图片等原件
 * 由 serve.cjs 的 POST /api/sync 调用；也可以 node -e 里 require 后手动调 syncToOB。
 *
 * 目标目录：/data/media/0/Obsidian Vault/项目/错题本/
 *   README.md            说明（每次覆盖）
 *   错题本.md            总览（每次覆盖）
 *   题目/<file>.md       每道错题一篇笔记（文字记录：题目、答案、错因、知识点、复习记录）
 * 原件（项目代码 / 题目照片）在云端 GitHub 仓库与本地错题本，这里不复制。
 * 同步状态（id → 文件名，用于删题时软删到回收站）存在本机：cb/ob_sync_state_<dest>.json，不放进 OB。
 * App 用户（u0_a437）不能直接写 OB 库，写入通过 su -c 执行 apply.sh 批量完成。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const MB = require('./core.js');

const VAULT = '/data/media/0/Obsidian Vault';
const DEST_DEFAULT = '项目/错题本';
const TMP = '/data/data/io.codebuddy.mobile/files/cb/tmp/ob_sync';
const STATE_DIR = '/data/data/io.codebuddy.mobile/files/cb';
const OWNER = 'u0_a264:media_rw';

function shQuote(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function dqEscape(s) { return String(s).replace(/(["\\$`])/g, '\\$1'); }
function yq(v) { return JSON.stringify(v == null ? '' : String(v)); }
function pad2(n) { return n < 10 ? '0' + n : '' + n; }
function stamp(d) {
  return d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes()) + pad2(d.getSeconds());
}

function stateFileFor(destRel) {
  return STATE_DIR + '/ob_sync_state_' + String(destRel).replace(/[^a-zA-Z0-9_\u4e00-\u9fa5]/g, '_') + '.json';
}

/* 文件名安全化：去非法字符，截断 */
function safeName(s, maxLen) {
  var x = String(s == null ? '' : s).replace(/[\r\n\t]+/g, ' ').replace(/[\\/:*?"<>|#^\[\]`$';]/g, '').replace(/\s+/g, '').trim();
  var lim = maxLen || 14;
  if (x.length > lim) x = x.slice(0, lim);
  return x || '错题';
}

function escCell(s) {
  return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function buildNote(m, reviews, today) {
  var st = MB.STATUS_LABEL[m.status] || m.status || '新错题';
  var title = String(m.question_text || '').split('\n')[0].trim() || '（图片题）';
  if (title.length > 40) title = title.slice(0, 40) + '…';
  var L = [];
  L.push('---');
  L.push('schema_version: 1');
  L.push('type: note');
  L.push('created: ' + (m.created_date || today));
  L.push('updated: ' + today);
  L.push('owner: tao');
  L.push('tags:');
  L.push('  - 错题');
  L.push('  - ' + yq('错题/' + (m.subject || '其他')));
  L.push('  - ' + yq('错题/状态/' + st));
  L.push('source: 错题本自动同步');
  L.push('mistake_id: ' + yq(m.id));
  L.push('subject: ' + yq(m.subject || ''));
  L.push('status: ' + yq(m.status || ''));
  L.push('error_reason: ' + yq(m.error_reason || ''));
  L.push('knowledge_point: ' + yq(m.knowledge_point || ''));
  L.push('child_answer: ' + yq(m.child_answer || ''));
  L.push('correct_answer: ' + yq(m.correct_answer || ''));
  L.push('due_date: ' + (m.due_date ? m.due_date : 'null'));
  L.push('review_count: ' + (m.review_count || 0));
  L.push('streak: ' + (m.streak || 0));
  L.push('---');
  L.push('');
  L.push('# ' + title);
  L.push('');
  if (m.image_id) {
    L.push('> 有题目照片（原件在云端/本地错题本，本笔记只同步文字记录）');
    L.push('');
  }
  var meta = [];
  if (m.error_reason) meta.push('错因：' + m.error_reason);
  if (m.knowledge_point) meta.push('知识点：' + m.knowledge_point);
  if (meta.length) { L.push(meta.join(' · ')); L.push(''); }
  if (m.question_text) { L.push('## 题目'); L.push(''); L.push(m.question_text); L.push(''); }
  L.push('## 正确答案'); L.push(''); L.push(m.correct_answer || '（未填）'); L.push('');
  L.push('## 孩子的答案'); L.push(''); L.push(m.child_answer || '（未填）'); L.push('');
  if (m.note) { L.push('## 备注'); L.push(''); L.push(m.note); L.push(''); }
  L.push('## 复习记录'); L.push('');
  if (!reviews.length) L.push('（暂无）');
  reviews.forEach(function (r) {
    L.push('- ' + r.review_date + ' ' + (r.is_correct ? '做对 ✓' : '做错 ✗') + (r.note ? ' · ' + r.note : ''));
  });
  return L.join('\n') + '\n';
}

function buildOverview(db, today, files, timeStr) {
  var mistakes = (db.mistakes || []).slice();
  var st = MB.stats(mistakes, today);
  var child = db.child || {};
  var L = [];
  L.push('---');
  L.push('schema_version: 1');
  L.push('type: note');
  L.push('created: ' + today);
  L.push('updated: ' + today);
  L.push('owner: tao');
  L.push('tags: ["错题", "错题/总览"]');
  L.push('source: 错题本自动同步');
  L.push('---');
  L.push('');
  L.push('# 错题本' + (child.name ? '（' + child.name + '）' : ''));
  L.push('');
  L.push('- 同步时间：' + timeStr + '（错题本自动同步，勿手工编辑）');
  if (child.grade) L.push('- 年级：' + child.grade);
  L.push('- 共 ' + st.total + ' 题 · 已掌握 ' + st.mastered + ' 题 · 掌握率 ' + st.masteryRate + '% · 今日待复习 ' + st.due + ' 题');
  L.push('');
  if (!mistakes.length) {
    L.push('（还没有错题）');
    return L.join('\n') + '\n';
  }
  var subs = [];
  mistakes.forEach(function (m) { if (subs.indexOf(m.subject) < 0) subs.push(m.subject); });
  var order = MB.SUBJECTS;
  subs.sort(function (a, b) {
    var ia = order.indexOf(a), ib = order.indexOf(b);
    return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  });
  subs.forEach(function (s) {
    var arr = mistakes.filter(function (m) { return m.subject === s; })
      .sort(function (a, b) { return (a.created_date || '').localeCompare(b.created_date || '') || (a.id < b.id ? -1 : 1); });
    L.push('## ' + s + '（' + arr.length + '）');
    L.push('');
    L.push('| 题目 | 错因 | 知识点 | 状态 | 下次复习 | 对/错 |');
    L.push('| --- | --- | --- | --- | --- | --- |');
    arr.forEach(function (m) {
      var label = escCell(String(m.question_text || '（图片题）').split('\n')[0].slice(0, 30)) || '（图片题）';
      var fn = files[m.id].replace(/\.md$/, '');
      L.push('| [[题目/' + fn + '\\|' + label + ']] | ' + escCell(m.error_reason || '—') + ' | ' + escCell(m.knowledge_point || '—') + ' | ' + (MB.STATUS_LABEL[m.status] || m.status) + ' | ' + (m.due_date || '—') + ' | ' + (m.correct_count || 0) + '/' + Math.max(0, (m.review_count || 0) - (m.correct_count || 0)) + ' |');
    });
    L.push('');
  });
  if (st.byReason.length) {
    L.push('## 错因分布');
    L.push('');
    st.byReason.forEach(function (x) { L.push('- ' + x.name + '：' + x.count + ' 题'); });
    L.push('');
  }
  if (st.byKP.length) {
    L.push('## 知识点');
    L.push('');
    st.byKP.slice(0, 15).forEach(function (x) { L.push('- ' + x.name + '：' + x.count + ' 题'); });
    L.push('');
  }
  return L.join('\n') + '\n';
}

function buildReadme() {
  return [
    '---',
    'schema_version: 1',
    'type: guide',
    'created: 2026-12-31',
    'updated: 2026-12-31',
    'owner: tao',
    'tags: ["错题", "系统/文档"]',
    '---',
    '',
    '# 错题本（记录文档 · 自动同步）',
    '',
    '本目录只放**错题的文字记录文档**，由手机上的「错题本」PWA 通过本地服务（`http://127.0.0.1:8899/api/sync`）自动同步；',
    '每次在错题本里录入 / 复习 / 修改 / 删除，都会实时重写这里的文档。',
    '',
    '| 文件 | 说明 |',
    '| --- | --- |',
    '| [[错题本]] | 总览：按学科分组的错题表（题目、错因、知识点、状态、下次复习） |',
    '| `题目/` | 每道错题一篇笔记（题目文字、正确答案、孩子答案、错因、知识点、复习记录） |',
    '',
    '说明：',
    '- 项目原件（错题本 PWA / 小程序源码、题目照片）在云端 GitHub 仓库与本地错题本，**不复制到这里**；这里只同步记录文档。',
    '- 同步会覆盖 `题目/` 下本工具生成的笔记，手工修改会被下次同步覆盖。',
    '- 在错题本里删除的题，对应笔记会**软删到 `回收站/`**（不会直接删掉）。',
    '- 复习规则：新题 1 天后；做对 3 天；连续做对 2 次 → 已掌握；做错 → 回 1 天后。',
    ''
  ].join('\n');
}

function readState(file) {
  try {
    var out = fs.readFileSync(file, 'utf8');
    return JSON.parse(out) || {};
  } catch (e) { return {}; }
}

/* 主入口：同步记录文档到 OB
 * db: { child, mistakes, reviews, reasons, knowledge_points }
 * images: 保留参数但**不再处理**（不同步图片原件）
 * opts: { dest: '项目/错题本', vault: '/data/media/0/Obsidian Vault' }（测试可改）
 * 返回 { ok, count, removed, at }（同步函数，会阻塞 100~500ms 执行 su）
 */
function syncToOB(db, images, opts) {
  opts = opts || {};
  var vault = opts.vault || VAULT;
  var destRel = opts.dest || DEST_DEFAULT;
  var destAbs = vault + '/' + destRel;
  var today = MB.todayStr();
  var now = new Date();
  var ts = stamp(now);
  var timeStr = today + ' ' + pad2(now.getHours()) + ':' + pad2(now.getMinutes());

  var stateFile = stateFileFor(destRel);
  var oldState = readState(stateFile);
  var oldFiles = oldState.files || {};
  var files = {};

  fs.rmSync(TMP, { recursive: true, force: true });
  fs.mkdirSync(TMP + '/out', { recursive: true });

  var writes = [];
  var n = 0;

  (db.mistakes || []).forEach(function (m) {
    var fileName = oldFiles[m.id];
    if (!fileName) {
      fileName = (m.created_date || today) + '-' + safeName(m.subject, 4) + '-' +
        safeName(m.question_text || m.knowledge_point || m.error_reason || '图片题', 14) + '-' +
        String(m.id).slice(-6) + '.md';
    }
    files[m.id] = fileName;
    var rv = (db.reviews || []).filter(function (r) { return r.mistake_id === m.id; })
      .sort(function (a, b) { return (a.review_date || '').localeCompare(b.review_date || '') || ((a.id || '') < (b.id || '') ? -1 : 1); });
    var local = TMP + '/out/f' + (n++);
    fs.writeFileSync(local, buildNote(m, rv, today));
    writes.push({ local: local, remote: destAbs + '/题目/' + fileName });
  });

  fs.writeFileSync(TMP + '/out/overview', buildOverview(db, today, files, timeStr));
  writes.push({ local: TMP + '/out/overview', remote: destAbs + '/错题本.md' });
  fs.writeFileSync(TMP + '/out/readme', buildReadme());
  writes.push({ local: TMP + '/out/readme', remote: destAbs + '/README.md' });

  var removedFiles = [];
  Object.keys(oldFiles).forEach(function (id) {
    if (!files[id]) removedFiles.push(oldFiles[id]);
  });

  var newState = { updatedAt: now.toISOString(), timeStr: timeStr, files: files };
  try { fs.writeFileSync(stateFile, JSON.stringify(newState, null, 2)); } catch (e) { /* 状态写失败不影响本次同步 */ }

  var sh = ['set -e'];
  sh.push('D=' + shQuote(destAbs));
  sh.push('V=' + shQuote(vault));
  sh.push('R="$V/回收站"');
  sh.push('mkdir -p "$D/题目"');
  writes.forEach(function (w) {
    sh.push('cp ' + shQuote(w.local) + ' ' + shQuote(w.remote));
  });
  removedFiles.forEach(function (fn) {
    sh.push('if [ -f "$D/题目/' + dqEscape(fn) + '" ]; then mkdir -p "$R"; mv "$D/题目/' + dqEscape(fn) + '" "$R/' + ts + '_' + dqEscape(fn) + '"; fi');
  });
  sh.push('chown -R ' + OWNER + ' "$D" 2>/dev/null || true');
  sh.push('chmod 2770 "$D" "$D/题目" 2>/dev/null || true');
  sh.push('find "$D" -type f -exec chmod 660 {} + 2>/dev/null || true');
  fs.writeFileSync(TMP + '/apply.sh', sh.join('\n') + '\n');

  execFileSync('su', ['-c', 'sh ' + shQuote(TMP + '/apply.sh')], { timeout: 20000, stdio: 'pipe' });

  return { ok: true, count: Object.keys(files).length, removed: removedFiles.length, at: timeStr };
}

module.exports = {
  syncToOB: syncToOB, buildNote: buildNote, buildOverview: buildOverview,
  safeName: safeName, stateFileFor: stateFileFor, VAULT: VAULT, DEST_DEFAULT: DEST_DEFAULT
};
