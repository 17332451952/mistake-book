/* app.js 冒烟测试（无浏览器，用最小 DOM stub）：node test/app.smoke.cjs */
const fs = require('fs');
const path = require('path');
const assert = require('assert');

// ---- 最小浏览器环境 stub ----
const listeners = {};
const store = {};
const appEl = { innerHTML: '', querySelectorAll: () => [] };
const toastEl = { textContent: '', classList: { add() {}, remove() {} } };
global.window = global;
global.location = { hash: '', protocol: 'file:' };
global.history = { length: 1, back() {} };
global.navigator = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
let newReasonValue = '';
global.document = {
  getElementById(id) {
    if (id === 'app') return appEl;
    if (id === 'toast') return toastEl;
    if (id === 'new-reason') return { value: newReasonValue };
    if (id === 'child-name') return { value: '乐乐' };
    if (id === 'child-grade') return { value: '一年级' };
    return null;
  },
  addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  createElement() { return { style: {}, dataset: {}, classList: { add() {}, remove() {} }, addEventListener() {}, appendChild() {}, removeChild() {} }; },
  body: { appendChild() {}, removeChild() {} }
};
global.addEventListener = (type, fn) => { (listeners['w_' + type] = listeners['w_' + type] || []).push(fn); };
global.scrollTo = () => {};

require(path.join(__dirname, '..', 'core.js'));
global.MB = require(path.join(__dirname, '..', 'core.js'));
require(path.join(__dirname, '..', 'app.js'));

const App = global.MBApp;
const tick = () => new Promise(r => setTimeout(r, 5));

function click(attrs) {
  const el = {
    getAttribute: k => (k in attrs ? attrs[k] : null),
    closest: () => el,
    classList: { toggle() {} },
    querySelectorAll: () => []
  };
  (listeners.click || []).forEach(fn => fn({ target: el }));
}
function input(name, value) {
  const t = { name, value, closest: () => ({}), getAttribute: () => null };
  (listeners.input || []).forEach(fn => fn({ target: t }));
}
function html() { return appEl.innerHTML; }
let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; console.log('ok - ' + msg); }

(async function main() {
  const today = global.MB.todayStr();
  const db = App._db();
  
  ok(html().includes('今天复习完成') && html().includes('录入新错题'), '空库首页渲染');

  // 录入字段顺序：默认为 8 项；可自定义（如错因排第一），按顺序渲染
  ok(Array.isArray(db.formOrder) && db.formOrder.length === 8 && db.formOrder[0] === 'image', '默认录入字段顺序');
  db.formOrder = global.MB.normalizeFormOrder(['error_reason', 'subject', 'question_text', 'correct_answer', 'child_answer', 'knowledge_point', 'image', 'note']);
  global.location.hash = '#/add';
  App.render();
  var posReason = html().indexOf('data-field-block="error_reason"');
  var posImage = html().indexOf('data-field-block="image"');
  ok(posReason >= 0 && posReason < posImage, '错因字段排在图片之前（按自定义顺序渲染）');
  ok((html().match(/class="form-block"/g) || []).length === 8, '8 个字段块都可拖动');
  ok((html().match(/drag-handle/g) || []).length >= 8, '每个字段块有拖拽把手');
  global.location.hash = '#/';
  App.render();

  // 录入页
  global.location.hash = '#/add';
  App.render();
  ok(html().includes('photo-picker') && html().includes('subject-chips'), '进入录入页');
  let form = App._form();
  ok(form && form.subject === '语文' && form.id === null, '新建表单初始化');
  input('question_text', '3 + 5 = ?');
  input('correct_answer', '8');
  input('child_answer', '7');
  input('knowledge_point', '10以内加法');
  click({ 'data-action': 'set-field', 'data-field': 'subject', 'data-val': '数学', 'data-group': 'subject-chips' });
  ok(form.subject === '数学' && form.question_text === '3 + 5 = ?', '输入与学科选择写入表单');
  click({ 'data-action': 'save-mistake', 'data-continue': '0' });
  await tick();
  ok(db.mistakes.length === 1, '保存后错题 +1');
  const m1 = db.mistakes[0];
  ok(m1.subject === '数学' && m1.question_text === '3 + 5 = ?' && m1.correct_answer === '8' && m1.knowledge_point === '10以内加法', '错题字段正确');
  ok(m1.status === 'new' && m1.due_date === global.MB.addDays(today, 1), '新错题明天复习');
  ok(db.knowledge_points.length === 1 && db.knowledge_points[0].name === '10以内加法', '知识点入库');
  ok(store.mbook_v1 && JSON.parse(store.mbook_v1).mistakes.length === 1, '已写入 localStorage');

  // 带图保存
  global.location.hash = '#/add';
  App.render();
  form = App._form();
  input('question_text', '看图说话');
  form.imageData = 'data:image/jpeg;base64,AAAA';
  App.render();
  ok(html().includes('data-action="rotate-photo"') && html().includes('data-action="flip-photo"'), '照片预览有旋转/翻转按钮');
  ok(html().includes('data-action="start-crop"'), '照片预览有框选区域按钮');
  ok(html().includes('data-action="start-paint"'), '照片预览有涂抹答案按钮');
  click({ 'data-action': 'start-paint' }); // stub 无 Image：不应抛错
  click({ 'data-action': 'start-crop' }); // stub 无 Image：不应抛错
  click({ 'data-action': 'flip-photo' }); // 测试环境无 Image/canvas：会走 catch 弹 toast，不应抛错
  click({ 'data-action': 'save-mistake', 'data-continue': '1' });
  await tick();
  ok(db.mistakes.length === 2 && !!db.mistakes[1].image_id, '带图错题保存并生成 image_id');
  ok(store['mbook_img_' + db.mistakes[1].image_id] === form.imageData, '图片存入本地（IndexedDB 不可用时回退 localStorage）');
  ok(App._form().id === null && App._form().question_text === '', '保存并继续后表单清空');

  // 造一道今天到期的题
  db.mistakes.push(global.MB.createMistake({ subject: '语文', question_text: '写反义词：大', correct_answer: '小', child_answer: '多' }, global.MB.addDays(today, -2)));
  global.location.hash = '#/';
  App.render();
  ok(html().includes('1 <span') && html().includes('题待复习'), '首页显示今日待复习 1 题');

  // 复习
  global.location.hash = '#/review';
  App.render();
  ok(html().includes('第 1 / 1 题') && html().includes('做对了') && html().includes('做错了'), '复习页显示题目与按钮');
  ok(!html().includes('正确答案</div>'), '默认不显示答案');
  click({ 'data-action': 'review-show' });
  ok(html().includes('正确答案'), '点“看正确答案”后显示答案');
  click({ 'data-action': 'review-ok' });
  const rv = App._review();
  ok(rv.finished && rv.correct === 1 && rv.wrong === 0, '答对后本轮完成');
  ok(html().includes('本轮复习完成'), '显示完成页');
  const revM = db.mistakes.find(x => x.question_text === '写反义词：大');
  ok(revM.streak === 1 && revM.status === 'review' && revM.due_date === global.MB.addDays(today, 3), '答对一次 → 3 天后');
  ok(db.reviews.length === 1 && db.reviews[0].is_correct === true && db.reviews[0].mistake_id === revM.id, '复习记录写入');

  // 再进入复习：今天没有到期题
  global.location.hash = '#/';
  App.render();
  global.location.hash = '#/review';
  App.render();
  ok(html().includes('今天没有要复习的题'), '无到期题时提示');

  // 详情页
  global.location.hash = '#/mistakes/' + revM.id;
  App.render();
  ok(html().includes('错题详情') && html().includes('写反义词：大') && html().includes('复习记录') && html().includes('做对了 ✓'), '详情页渲染');
  // 详情页直接做错 → 回退 1 天
  click({ 'data-action': 'detail-review', 'data-id': revM.id, 'data-correct': '0' });
  ok(revM.streak === 0 && revM.due_date === global.MB.addDays(today, 1) && revM.review_count === 2, '详情页做错 → 回归 1 天后');
  click({ 'data-action': 'toggle-mastered', 'data-id': revM.id });
  ok(revM.status === 'mastered' && revM.due_date === null, '标记已掌握');
  click({ 'data-action': 'toggle-mastered', 'data-id': revM.id });
  ok(revM.status === 'review' && revM.due_date === global.MB.addDays(today, 1), '重新加入复习');

  // 列表页
  global.location.hash = '#/mistakes';
  App.render();
  ok(html().includes('全部错题') && html().includes('search') === false && html().includes('搜索题目'), '列表页渲染');
  click({ 'data-action': 'set-filter', 'data-field': 'subject', 'data-val': '语文' });
  ok(App._db().mistakes.length === 3 && html().includes('写反义词') && !html().includes('3 + 5 = ?'), '筛选后只显示语文题');
  // 错因「不会写字」：录入页可选、列表页可按错因筛选
  ok(html().includes('data-field="reason"') && html().includes('data-val="不会写字"'), '列表页有错因筛选 chips，含「不会写字」');
  global.location.hash = '#/add';
  App.render();
  ok(html().includes('data-val="不会写字"'), '录入页错因可选「不会写字」');
  revM.error_reason = '不会写字';
  global.location.hash = '#/mistakes';
  App.render();
  click({ 'data-action': 'set-filter', 'data-field': 'subject', 'data-val': '全部' });
  click({ 'data-action': 'set-filter', 'data-field': 'reason', 'data-val': '不会写字' });
  ok(html().includes('共 1 题') && html().includes('写反义词') && !html().includes('3 + 5 = ?'), '按错因筛选只显示「不会写字」的错题');
  click({ 'data-action': 'set-filter', 'data-field': 'reason', 'data-val': '粗心' });
  ok(html().includes('没有符合筛选条件的错题'), '错因无匹配时显示空态');
  click({ 'data-action': 'set-filter', 'data-field': 'reason', 'data-val': '全部' });
  ok(html().includes('共 3 题'), '错因筛选恢复全部');

  // 自定义错因：可加可删，持久化
  ok(db.reasons.join(',') === global.MB.REASONS.join(','), '初始错因来自默认列表');
  global.location.hash = '#/add';
  App.render();
  ok(html().includes('data-action="manage-reasons"'), '录入页有「管理错因」入口');
  click({ 'data-action': 'manage-reasons' });
  newReasonValue = '笔顺错';
  click({ 'data-action': 'add-reason' });
  ok(db.reasons.indexOf('笔顺错') >= 0, '添加自定义错因');
  ok(JSON.parse(store.mbook_v1).reasons.indexOf('笔顺错') >= 0, '自定义错因已持久化');
  newReasonValue = '笔顺错';
  click({ 'data-action': 'add-reason' });
  ok(db.reasons.filter(x => x === '笔顺错').length === 1, '重复错因不会重复添加');
  newReasonValue = '   ';
  click({ 'data-action': 'add-reason' });
  ok(db.reasons.length === global.MB.REASONS.length + 1, '空错因不添加');
  ok(html().includes('data-val="笔顺错"'), '录入页选项出现新错因');
  // 删掉「笔顺错」但历史题还用它
  revM.error_reason = '笔顺错';
  click({ 'data-action': 'del-reason', 'data-val': '笔顺错' });
  ok(db.reasons.indexOf('笔顺错') === -1, '删除自定义错因');
  global.location.hash = '#/add';
  App.render();
  ok(!html().includes('data-val="笔顺错"'), '删除后录入页不再出现该错因');
  global.location.hash = '#/mistakes';
  App.render();
  ok(html().includes('data-val="笔顺错"'), '历史题用过的错因仍在筛选里');
  click({ 'data-action': 'set-filter', 'data-field': 'reason', 'data-val': '笔顺错' });
  ok(html().includes('共 1 题') && html().includes('写反义词'), '按已删除错因仍能筛出历史错题');
  click({ 'data-action': 'set-filter', 'data-field': 'reason', 'data-val': '全部' });

  // 统计页
  global.location.hash = '#/stats';
  App.render();
  ok(html().includes('错题总数') && html().includes('错因分布') === false || html().includes('知识点 TOP'), '统计页渲染');

  // 打印页
  global.location.hash = '#/print';
  App.render();
  ok(html().includes('生成错题卷') && !html().includes('paper-preview'), '打印页初始未生成');
  App._setPaperOpts({ generated: true, withAnswer: true, limit: 0 });
  App.render();
  ok(html().includes('paper-preview') && html().includes('错题卷') && html().includes('参考答案') && html().includes('3 + 5 = ?'), '生成错题卷：题目 + 答案页');
  App._setPaperOpts({ generated: true, withAnswer: false });
  App.render();
  ok(!html().includes('参考答案'), '关闭答案页');
  App._setPaperOpts({ withAnswer: true, subject: '语文', generated: true });
  App.render();
  ok(html().includes('写反义词') && !html().includes('3 + 5 = ?'), '按学科筛选错题卷');

  // 孩子信息保存
  global.location.hash = '#/child';
  App.render();
  ok(html().includes('孩子姓名') && html().includes('一年级'), '孩子信息页');
  click({ 'data-action': 'save-child' });
  ok(db.child.name === '乐乐' && global.location.hash === '#/', '保存孩子信息');
  App.render();
  ok(html().includes('乐乐的今日复习'), '首页显示孩子姓名');

  // 快速删除按钮（列表项右侧）
  global.location.hash = '#/mistakes';
  App.render();
  ok((html().match(/class="item-del"/g) || []).length === 3, '列表每项有快速删除按钮');
  var victimId = db.mistakes.find(function (x) { return x.question_text === '看图说话'; }).id;
  click({ 'data-action': 'delete-mistake', 'data-id': victimId });
  ok(db.mistakes.length === 3, '点删除先弹确认（未直接删）');
  click({ 'data-action': 'confirm-delete', 'data-id': victimId });
  ok(db.mistakes.length === 2 && !db.mistakes.some(function (x) { return x.id === victimId; }), '确认后快速删除生效');
  ok((html().match(/class="item-del"/g) || []).length === 2, '删除后列表刷新为 2 项');
  ok(!html().includes('看图说话'), '已删错题从列表消失');

  console.log('\n全部通过：' + n + ' 项');
  process.exit(0);
})().catch(err => { console.error('FAIL:', err.message); console.error(err.stack); process.exit(1); });
