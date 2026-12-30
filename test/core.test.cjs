/* 核心逻辑单测：node test/core.test.cjs */
const MB = require('../core.js');
const assert = require('assert');

let n = 0;
function t(name, fn) { fn(); n++; console.log('ok - ' + name); }

t('日期工具', () => {
  assert.strictEqual(MB.addDays('2026-12-30', 1), '2026-12-31');
  assert.strictEqual(MB.addDays('2026-12-31', 1), '2027-01-01');
  assert.strictEqual(MB.addDays('2026-03-01', -1), '2026-02-28');
  assert.strictEqual(MB.daysBetween('2026-12-30', '2027-01-02'), 3);
});

t('新错题 1 天后复习', () => {
  const m = MB.createMistake({ subject: '数学', question_text: '3+5', correct_answer: '8' }, '2026-12-30');
  assert.strictEqual(m.status, 'new');
  assert.strictEqual(m.due_date, '2026-12-31');
  assert.strictEqual(MB.isDue(m, '2026-12-30'), false);
  assert.strictEqual(MB.isDue(m, '2026-12-31'), true);
  assert.strictEqual(MB.isDue(m, '2027-01-05'), true);
});

t('做对一次 → 3 天后', () => {
  let m = MB.createMistake({ subject: '语文' }, '2026-12-30');
  let r = MB.applyReview(m, true, '2026-12-31');
  assert.strictEqual(r.mistake.streak, 1);
  assert.strictEqual(r.mistake.status, 'review');
  assert.strictEqual(r.mistake.due_date, '2027-01-03');
  assert.strictEqual(r.review.review_date, '2026-12-31');
  assert.strictEqual(r.review.is_correct, true);
  assert.strictEqual(r.review.mistake_id, m.id);
});

t('连续做对两次 → 已掌握，不再进队列', () => {
  let m = MB.createMistake({ subject: '语文' }, '2026-12-30');
  let a = MB.applyReview(m, true, '2026-12-31');
  let b = MB.applyReview(a.mistake, true, '2027-01-03');
  assert.strictEqual(b.mistake.status, 'mastered');
  assert.strictEqual(b.mistake.due_date, null);
  assert.strictEqual(b.mistake.streak, 2);
  assert.strictEqual(MB.isDue(b.mistake, '2030-01-01'), false);
  assert.strictEqual(b.mistake.review_count, 2);
});

t('做错：回 1 天后，连对清零', () => {
  let m = MB.createMistake({ subject: '数学' }, '2026-12-30');
  let a = MB.applyReview(m, true, '2026-12-31');      // streak 1
  let b = MB.applyReview(a.mistake, false, '2027-01-03');
  assert.strictEqual(b.mistake.streak, 0);
  assert.strictEqual(b.mistake.status, 'review');
  assert.strictEqual(b.mistake.due_date, '2027-01-04');
  let c = MB.applyReview(b.mistake, true, '2027-01-04');
  assert.strictEqual(c.mistake.due_date, '2027-01-07');
  assert.strictEqual(c.mistake.status, 'review'); // 需再连续对一次
});

t('dueMistakes 排序与过滤', () => {
  const a = MB.createMistake({ subject: '数学' }, '2026-12-28'); // due 12-29
  const b = MB.createMistake({ subject: '语文' }, '2026-12-29'); // due 12-30
  const c = MB.createMistake({ subject: '英语' }, '2026-12-30'); // due 12-31
  const list = MB.dueMistakes([c, a, b], '2026-12-30');
  assert.deepStrictEqual(list.map(x => x.subject), ['数学', '语文']);
  const mastered = MB.setMastered(a, true, '2026-12-30');
  assert.strictEqual(MB.isDue(mastered, '2027-01-01'), false);
  const back = MB.setMastered(mastered, false, '2026-12-30');
  assert.strictEqual(back.due_date, '2026-12-31');
});

t('列表筛选', () => {
  const a = MB.createMistake({ subject: '数学', knowledge_point: '20以内加减' }, '2026-12-30');
  const b = MB.createMistake({ subject: '语文', knowledge_point: '拼音' }, '2026-12-30');
  let r = MB.updateMistakeFilter([a, b], { subject: '数学' });
  assert.strictEqual(r.length, 1);
  r = MB.updateMistakeFilter([a, b], { status: 'new' });
  assert.strictEqual(r.length, 2);
  r = MB.updateMistakeFilter([a, b], { kp: '拼音' });
  assert.strictEqual(r.length, 1);
});

t('错因：含「不会写字」，可筛选', () => {
  assert.ok(MB.REASONS.indexOf('不会写字') >= 0);
  const a = MB.createMistake({ subject: '语文', error_reason: '不会写字' }, '2026-12-30');
  const b = MB.createMistake({ subject: '语文', error_reason: '粗心' }, '2026-12-30');
  const c = MB.createMistake({ subject: '数学', error_reason: '不会写字' }, '2026-12-30');
  assert.strictEqual(MB.updateMistakeFilter([a, b, c], { reason: '不会写字' }).length, 2);
  assert.strictEqual(MB.updateMistakeFilter([a, b, c], { reason: '粗心' }).length, 1);
  assert.strictEqual(MB.updateMistakeFilter([a, b, c], { reason: '全部' }).length, 3);
  assert.strictEqual(MB.updateMistakeFilter([a, b, c], { subject: '语文', reason: '不会写字' }).length, 1);
  assert.strictEqual(MB.stats([a, b, c], '2026-12-30').byReason[0].name, '不会写字');
});

t('统计', () => {
  let a = MB.createMistake({ subject: '数学', error_reason: '粗心', knowledge_point: '口算' }, '2026-12-28');
  let b = MB.createMistake({ subject: '数学', error_reason: '粗心', knowledge_point: '口算' }, '2026-12-28');
  let c = MB.createMistake({ subject: '语文', error_reason: '记忆不牢', knowledge_point: '拼音' }, '2026-12-30');
  a = MB.setMastered(a, true, '2026-12-29');
  const s = MB.stats([a, b, c], '2026-12-29'); // b due 12-29
  assert.strictEqual(s.total, 3);
  assert.strictEqual(s.mastered, 1);
  assert.strictEqual(s.due, 1);
  assert.strictEqual(s.byReason[0].name, '粗心');
  assert.strictEqual(s.byKP[0].count, 2);
  assert.strictEqual(s.subjectMastery.find(x => x.name === '数学').rate, 50);
});

t('错题卷', () => {
  let a = MB.createMistake({ subject: '数学', question_text: '题A' }, '2026-12-20');
  let b = MB.createMistake({ subject: '数学', question_text: '题B' }, '2026-12-29');
  let c = MB.createMistake({ subject: '语文', question_text: '题C' }, '2026-12-30');
  let r = MB.paperItems([c, b, a], { subject: '数学', limit: 10 }, '2026-12-30');
  assert.strictEqual(r.length, 2);
  assert.strictEqual(r[0].question_text, '题A'); // 组内按创建时间升序
  r = MB.paperItems([c, b, a], { sinceDays: 2 }, '2026-12-30');
  assert.strictEqual(r.length, 2);
  r = MB.paperItems([c, b, a], { limit: 1 }, '2026-12-30');
  assert.strictEqual(r.length, 1);
});

t('图片等比缩放', () => {
  assert.deepStrictEqual(MB.fitSize(4000, 3000, 1200), { w: 1200, h: 900 });
  assert.deepStrictEqual(MB.fitSize(800, 600, 1200), { w: 800, h: 600 });
});

t('录入字段顺序归一化', () => {
  assert.strictEqual(MB.FORM_FIELDS.length, 8);
  assert.deepStrictEqual(MB.normalizeFormOrder(null), MB.FORM_FIELDS.slice());
  const o = MB.normalizeFormOrder(['error_reason', 'image', 'error_reason', 'bogus']);
  assert.strictEqual(o.length, 8);
  assert.strictEqual(o[0], 'error_reason');
  assert.strictEqual(o[1], 'image');
  assert.ok(o.indexOf('note') >= 0);
  const rev = MB.FORM_FIELDS.slice().reverse();
  assert.deepStrictEqual(MB.normalizeFormOrder(rev), rev);
  assert.ok(MB.FORM_LABELS.error_reason === '错因' && MB.FORM_LABELS.image === '题目照片');
});

console.log('\n全部通过：' + n + ' 项');
