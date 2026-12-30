/* 小程序逻辑冒烟测试（无微信环境，用 wx/Page stub）：node test/smoke.cjs */
const path = require('path');
const assert = require('assert');
const ROOT = path.join(__dirname, '..');

const storage = {};
const events = { toasts: [], modals: [], clipboard: '', navigations: [], titles: [] };

global.wx = {
  getStorageSync: (k) => (k in storage ? JSON.parse(JSON.stringify(storage[k])) : ''),
  setStorageSync: (k, v) => { storage[k] = JSON.parse(JSON.stringify(v)); },
  showToast: (o) => events.toasts.push(o.title),
  showLoading() {},
  hideLoading() {},
  showModal: (o) => { events.modals.push(o.title); if (o.success) o.success({ confirm: true }); },
  setNavigationBarTitle: (o) => events.titles.push(o.title),
  navigateTo: (o) => events.navigations.push('to:' + o.url),
  navigateBack: () => events.navigations.push('back'),
  switchTab: (o) => events.navigations.push('tab:' + o.url),
  previewImage() {},
  setClipboardData: (o) => { events.clipboard = o.data; },
  openSetting() {},
  chooseMedia: (o) => { o.success({ tempFiles: [{ tempFilePath: 'tmp://photo.jpg' }] }); },
  compressImage: (o) => { o.success({ tempFilePath: o.src + '.compressed' }); },
  getFileSystemManager: () => ({
    saveFile: (o) => { o.success({ savedFilePath: 'wxfile://saved/' + o.tempFilePath.split('/').pop() }); },
    unlink: () => {}
  })
};

let captured = null;
global.Page = (cfg) => { captured = cfg; };

function loadPage(rel) {
  const p = path.join(ROOT, rel);
  delete require.cache[require.resolve(p)];
  captured = null;
  require(p);
  return captured;
}
function inst(cfg) {
  const o = Object.assign({}, cfg);
  o.data = JSON.parse(JSON.stringify(cfg.data || {}));
  o.setData = function (patch, cb) {
    Object.keys(patch).forEach((k) => {
      const v = patch[k];
      if (k.indexOf('.') >= 0) {
        const parts = k.split('.');
        o.data[parts[0]] = o.data[parts[0]] || {};
        o.data[parts[0]][parts[1]] = v;
      } else {
        o.data[k] = v;
      }
    });
    if (cb) cb();
  };
  return o;
}
const tick = () => new Promise(r => setTimeout(r, 15));
const store = require(path.join(ROOT, 'utils/store.js'));
const MB = require(path.join(ROOT, 'utils/core.js'));

let n = 0;
function ok(cond, msg) { assert.ok(cond, msg); n++; console.log('ok - ' + msg); }

(async function main() {
  const today = MB.todayStr();

  ok(store.load().mistakes.length === 0 && store.load().reasons.length === MB.REASONS.length, '空库初始化（默认错因）');

  // ---- 录入页 ----
  let add = inst(loadPage('pages/add/index.js'));
  add.onLoad({});
  ok(add.data.subject === '语文' && add.data.reasons.indexOf('不会写字') >= 0, '录入页初始化，错因含「不会写字」');
  add.onInput({ currentTarget: { dataset: { field: 'question_text' } }, detail: { value: '看拼音写词：苹' } });
  add.onInput({ currentTarget: { dataset: { field: 'correct_answer' } }, detail: { value: '苹果' } });
  add.onInput({ currentTarget: { dataset: { field: 'child_answer' } }, detail: { value: '平果' } });
  add.onInput({ currentTarget: { dataset: { field: 'knowledge_point' } }, detail: { value: '生字' } });
  add.pickReason({ currentTarget: { dataset: { v: '不会写字' } } });
  add.takePhoto();
  ok(add.data.imagePath === 'tmp://photo.jpg' && add.data.pendingImage === 'tmp://photo.jpg', '拍照后显示临时图片');
  add.saveOnly();
  await tick();
  let db = store.load();
  ok(db.mistakes.length === 1, '保存错题 +1');
  const m1 = db.mistakes[0];
  ok(m1.question_text === '看拼音写词：苹' && m1.error_reason === '不会写字' && m1.image_id === 'wxfile://saved/photo.jpg.compressed', '错题字段与图片持久化路径正确');
  ok(m1.due_date === MB.addDays(today, 1) && m1.status === 'new', '新错题明天复习');
  ok(storage.mbook_v1.mistakes.length === 1, '已写入 wx storage');

  // ---- 管理错因 ----
  add.toggleReasonMgr();
  add.onNewReason({ detail: { value: '笔顺错' } });
  add.addReason();
  ok(store.load().reasons.indexOf('笔顺错') >= 0 && add.data.reasons.indexOf('笔顺错') >= 0, '添加自定义错因');
  add.onNewReason({ detail: { value: '笔顺错' } });
  add.addReason();
  ok(store.load().reasons.filter(x => x === '笔顺错').length === 1, '重复错因不重复添加');
  add.onNewReason({ detail: { value: '   ' } });
  add.addReason();
  ok(store.load().reasons.length === MB.REASONS.length + 1, '空错因不添加');
  add.delReason({ currentTarget: { dataset: { v: '笔顺错' } } });
  ok(store.load().reasons.indexOf('笔顺错') === -1, '删除自定义错因');

  // ---- 列表页 ----
  let list = inst(loadPage('pages/list/index.js'));
  list.onLoad(); list.onShow();
  ok(list.data.list.length === 1 && list.data.reasonList.indexOf('不会写字') >= 0, '列表页加载');
  list.pickSubject({ currentTarget: { dataset: { v: '数学' } } });
  ok(list.data.list.length === 0 && list.data.hasAny, '按学科筛选为空');
  list.pickSubject({ currentTarget: { dataset: { v: '全部' } } });
  list.pickReason({ currentTarget: { dataset: { v: '不会写字' } } });
  ok(list.data.list.length === 1, '按错因筛选命中');
  list.pickReason({ currentTarget: { dataset: { v: '粗心' } } });
  ok(list.data.list.length === 0, '按错因筛选无匹配');
  list.pickReason({ currentTarget: { dataset: { v: '全部' } } });
  list.onSearch({ detail: { value: '拼音' } });
  ok(list.data.list.length === 1, '搜索命中');
  list.onSearch({ detail: { value: '不存在的关键词' } });
  ok(list.data.list.length === 0, '搜索无结果');
  list.onSearch({ detail: { value: '' } });

  // ---- 首页 ----
  let home = inst(loadPage('pages/home/index.js'));
  home.onShow();
  ok(home.data.total === 1 && home.data.dueCount === 0 && home.data.recent.length === 1, '首页统计与最近录入');

  // ---- 详情页 ----
  let detail = inst(loadPage('pages/detail/index.js'));
  detail.onLoad({ id: m1.id });
  detail.onShow();
  ok(detail.data.m && detail.data.m.error_reason === '不会写字' && detail.data.m.statusText === '新错题', '详情页渲染数据');
  detail.tapYes();
  ok(store.findMistake(m1.id).streak === 1 && store.findMistake(m1.id).due_date === MB.addDays(today, 3), '详情页做对 → 3 天后');
  detail.tapYes();
  ok(store.findMistake(m1.id).status === 'mastered' && detail.data.m.status === 'mastered', '连续做对两次 → 已掌握');
  detail.toggleMastered();
  ok(store.findMistake(m1.id).status === 'review', '重新加入复习');
  ok(detail.data.reviews.length === 2, '复习记录时间线');

  // ---- 复习页 ----
  db.mistakes.push(MB.createMistake({ subject: '数学', question_text: '2+3=?', correct_answer: '5' }, MB.addDays(today, -2)));
  store.save();
  let review = inst(loadPage('pages/review/index.js'));
  review.onShow();
  ok(review.data.total === 1 && review.data.cur && review.data.cur.question_text === '2+3=?', '复习页显示到期题');
  ok(review.data.showAnswer === false, '默认不显示答案');
  review.toggleAnswer();
  ok(review.data.showAnswer === true && review.data.cur.correct_answer === '5', '看正确答案');
  review.answerNo();
  ok(review.data.finished === true && review.data.wrong === 1, '做错 → 本轮完成');
  const rvM = store.load().mistakes.find(x => x.question_text === '2+3=?');
  ok(rvM.streak === 0 && rvM.due_date === MB.addDays(today, 1), '做错 → 回退 1 天后');
  review.onShow();
  ok(review.data.total === 0, '再次进入无到期题');

  // ---- 统计页 ----
  let stats = inst(loadPage('pages/stats/index.js'));
  stats.onShow();
  ok(stats.data.total === 2 && stats.data.byReason.length > 0 && stats.data.byKP.length > 0, '统计页数据');

  // ---- 错题卷 ----
  let paper = inst(loadPage('pages/paper/index.js'));
  paper.onLoad();
  paper.generate();
  ok(paper.data.generated === true && paper.data.items.length === 2 && paper.data.ansList.length === 2, '生成错题卷预览');
  paper.copyText();
  ok(events.clipboard.indexOf('错题卷') >= 0 && events.clipboard.indexOf('参考答案') >= 0, '复制文字版（含答案）');
  paper.toggleWithAnswer();
  ok(paper.data.withAnswer === false && paper.data.generated === false, '切换答案页会清空预览');
  paper.generate();
  paper.copyText();
  ok(events.clipboard.indexOf('参考答案') === -1, '不附答案时文字版无答案');
  paper.pickOpt({ currentTarget: { dataset: { field: 'subject', v: '语文' } } });
  paper.generate();
  ok(paper.data.items.length === 1 && paper.data.items[0].subject === '语文', '错题卷按学科筛选');
  paper.pickOpt({ currentTarget: { dataset: { field: 'limit', v: 10 } } });
  paper.generate();
  ok(paper.data.items.length === 1, '题数上限生效');

  // ---- 孩子信息 ----
  let child = inst(loadPage('pages/child/index.js'));
  child.onLoad();
  ok(child.data.grade === '一年级', '孩子信息默认一年级');
  child.onName({ detail: { value: '乐乐' } });
  child.save();
  ok(store.load().child.name === '乐乐', '保存孩子姓名');
  home.onShow();
  ok(home.data.name === '乐乐' && home.data.hasName === true, '首页显示孩子姓名');

  // ---- 删除 ----
  let detail2 = inst(loadPage('pages/detail/index.js'));
  detail2.onLoad({ id: m1.id });
  detail2.remove();
  ok(store.load().mistakes.length === 1 && events.modals.indexOf('删除这道错题？') >= 0, '删除错题（带确认弹窗）');

  // ---- 编辑 ----
  const target = store.load().mistakes[0];
  let edit = inst(loadPage('pages/add/index.js'));
  edit.onLoad({ id: target.id });
  ok(edit.data.id === target.id && edit.data.question_text === '2+3=?', '编辑页回填');
  edit.onInput({ currentTarget: { dataset: { field: 'correct_answer' } }, detail: { value: '5（已改）' } });
  edit.saveOnly();
  ok(store.findMistake(target.id).correct_answer === '5（已改）', '编辑保存生效');

  console.log('\n全部通过：' + n + ' 项');
  process.exit(0);
})().catch(err => { console.error('FAIL:', err.message); console.error(err.stack); process.exit(1); });
