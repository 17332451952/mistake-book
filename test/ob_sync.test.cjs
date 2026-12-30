/* OB 同步测试（只同步记录文档）：会真的写进 OB 库的临时目录 项目/.__ob_sync_test，跑完清理 */
const assert = require('assert');
const fs = require('fs');
const { execFileSync } = require('child_process');
const MB = require('../core.js');
const OB = require('../ob_sync.cjs');

const VAULT = OB.VAULT;
const DEST = '项目/.__ob_sync_test';
const ABS = VAULT + '/' + DEST;
const STATE = OB.stateFileFor(DEST);

function su(cmd) { return execFileSync('su', ['-c', cmd], { encoding: 'utf8' }); }
function q(s) { return "'" + String(s).replace(/'/g, "'\\''") + "'"; }
function read(rel) { return su('cat ' + q(ABS + '/' + rel) + ' 2>/dev/null || true'); }
function exists(rel) { try { return su('[ -f ' + q(ABS + '/' + rel) + ' ] && echo 1 || echo 0').trim() === '1'; } catch (e) { return false; } }
function dirExists(rel) { try { return su('[ -d ' + q(ABS + '/' + rel) + ' ] && echo 1 || echo 0').trim() === '1'; } catch (e) { return false; } }

let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; console.log('ok - ' + msg); }

const today = MB.todayStr();
const IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

const m1 = MB.createMistake({ subject: '语文', question_text: '看拼音写词：苹', correct_answer: '苹果', child_answer: '平果', knowledge_point: '生字', error_reason: '不会写字', image_id: 'img_test1' }, today);
const m2 = MB.createMistake({ subject: '数学', question_text: '2 + 3 = ?', correct_answer: '5', error_reason: '粗心' }, today);
const db = {
  child: { id: 'child_1', name: '乐乐', grade: '一年级' },
  mistakes: [m1, m2],
  reviews: [
    { id: 'r1', mistake_id: m1.id, review_date: MB.addDays(today, 1), is_correct: true, note: '' },
    { id: 'r2', mistake_id: m1.id, review_date: MB.addDays(today, 2), is_correct: false, note: '还是写错' }
  ],
  reasons: MB.REASONS.slice(),
  knowledge_points: []
};
const images = { img_test1: IMG };

// 清理上次残留
try { su('rm -rf ' + q(ABS)); } catch (e) {}
try { fs.unlinkSync(STATE); } catch (e) {}

const res = OB.syncToOB(db, images, { dest: DEST });
ok(res.ok && res.count === 2 && res.removed === 0, '首次同步：2 题');

const overview = read('错题本.md');
ok(overview.includes('# 错题本（乐乐）') && overview.includes('- 年级：一年级'), '总览：标题/孩子信息');
ok(overview.includes('## 语文（1）') && overview.includes('## 数学（1）'), '总览：按学科分组');
ok(overview.includes('不会写字') && overview.includes('[[题目/'), '总览：错因与 wikilink');

ok(exists('README.md') && read('README.md').includes('记录文档'), 'README 说明已写入（只记录文档）');
ok(!exists('.sync-state.json'), '不往 OB 写 .sync-state.json（状态在本机）');
ok(!dirExists('附件'), '不同步图片：OB 里没有 附件/ 目录');
ok(fs.existsSync(STATE), '同步状态存在本机');

const state = JSON.parse(fs.readFileSync(STATE, 'utf8'));
ok(Object.keys(state.files).length === 2, 'state 记录 2 个文件名');
const f1 = state.files[m1.id];
ok(f1 && f1.startsWith(today + '-语文-') && f1.endsWith('.md'), '笔记文件名：日期-学科-题目-id.md → ' + f1);

const note = read('题目/' + f1);
ok(note.includes('schema_version: 1') && note.includes('type: note') && note.includes('owner: tao'), '笔记 frontmatter 符合 OB 规范');
ok(note.includes('tags:') && note.includes('错题/语文') && note.includes('错题/状态/新错题'), '笔记 tags 含 错题/学科/状态');
ok(note.includes('mistake_id: "' + m1.id + '"'), '笔记记 mistake_id');
ok(!note.includes('![[') && !note.includes('.jpg'), '笔记不内嵌图片附件');
ok(note.includes('有题目照片'), '笔记只提示有照片（不复制原件）');
ok(note.includes('## 题目') && note.includes('看拼音写词：苹') && note.includes('苹果') && note.includes('平果'), '笔记包含题目/答案');
ok(note.includes('做对 ✓') && note.includes('做错 ✗') && note.includes('还是写错'), '笔记含复习记录');

// 第二次同步：删除数学题 → 软删到回收站
const db2 = Object.assign({}, db, { mistakes: [m1] });
const res2 = OB.syncToOB(db2, images, { dest: DEST });
ok(res2.ok && res2.count === 1 && res2.removed === 1, '删题后同步：removed=1');
const f2 = state.files[m2.id];
ok(!exists('题目/' + f2), '被删错题的笔记已移出 题目/');
const rec = su('ls ' + q(VAULT + '/回收站') + ' | grep -F ' + q('_' + f2));
ok(rec.trim().length > 0, '被删笔记已软删到 回收站/');
ok(exists('题目/' + f1), '剩下错题的笔记还在');
ok(read('错题本.md').includes('共 1 题'), '总览已更新为 1 题');

// 第三次同步：复习一次 → 笔记更新
const m1b = MB.applyReview(m1, true, MB.addDays(today, 1)).mistake;
const db3 = Object.assign({}, db2, { mistakes: [m1b] });
OB.syncToOB(db3, images, { dest: DEST });
ok(read('题目/' + f1).includes('review_count: 1') || read('题目/' + f1).includes('streak: 1'), '复习后笔记更新');

// 清理测试残留
su('rm -rf ' + q(ABS));
try { su('rm -f ' + q(VAULT + '/回收站') + '/*' + q(f2)); } catch (e) {}
try { fs.unlinkSync(STATE); } catch (e) {}

console.log('\n全部通过：' + n + ' 项');
