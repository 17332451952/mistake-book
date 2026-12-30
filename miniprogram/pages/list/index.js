const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

Page({
  data: {
    filter: { subject: '全部', status: '全部', reason: '全部', kp: '' },
    subjects: [],
    statusOptions: [],
    reasonList: [],
    list: [],
    count: 0,
    hasAny: false
  },

  onLoad() {
    this.filter = { subject: '全部', status: '全部', reason: '全部', kp: '' };
    this.setData({
      subjects: ['全部'].concat(MB.SUBJECTS),
      statusOptions: [
        { v: '全部', l: '全部' },
        { v: 'new', l: '新错题' },
        { v: 'review', l: '复习中' },
        { v: 'mastered', l: '已掌握' }
      ]
    });
  },

  onShow() {
    this.setData({ reasonList: ['全部'].concat(store.reasonOptions()) });
    this.refresh();
  },

  refresh() {
    const db = store.load();
    const today = MB.todayStr();
    const list = MB.updateMistakeFilter(db.mistakes, this.filter).map(m => ({
      id: m.id,
      title: m.question_text || '（图片题）',
      subject: m.subject,
      statusText: MB.STATUS_LABEL[m.status] || m.status,
      status: m.status,
      errorReason: m.error_reason || '',
      knowledge: m.knowledge_point || '',
      image: m.image_id || '',
      due: MB.isDue(m, today)
    }));
    this.setData({ list, count: list.length, hasAny: db.mistakes.length > 0 });
  },

  pickSubject(e) {
    this.filter.subject = e.currentTarget.dataset.v;
    this.setData({ 'filter.subject': this.filter.subject });
    this.refresh();
  },
  pickStatus(e) {
    this.filter.status = e.currentTarget.dataset.v;
    this.setData({ 'filter.status': this.filter.status });
    this.refresh();
  },
  pickReason(e) {
    this.filter.reason = e.currentTarget.dataset.v;
    this.setData({ 'filter.reason': this.filter.reason });
    this.refresh();
  },
  onSearch(e) {
    this.filter.kp = e.detail.value;
    this.setData({ 'filter.kp': this.filter.kp });
    this.refresh();
  },

  goDetail(e) { wx.navigateTo({ url: '/pages/detail/index?id=' + e.currentTarget.dataset.id }); },
  goAdd() { wx.navigateTo({ url: '/pages/add/index' }); },
  goPaper() { wx.navigateTo({ url: '/pages/paper/index' }); }
});
