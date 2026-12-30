const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

function dueText(m) {
  if (m.status === 'mastered') return '已掌握，不再自动排期';
  if (!m.due_date) return '';
  const today = MB.todayStr();
  if (m.due_date <= today) return '今天该复习了';
  return '下次复习：' + m.due_date + '（' + MB.daysBetween(today, m.due_date) + ' 天后）';
}

Page({
  data: { m: null, reviews: [] },

  onLoad(options) {
    this.id = (options && options.id) || '';
    wx.setNavigationBarTitle({ title: '错题详情' });
  },

  onShow() { this.refresh(); },

  refresh() {
    const m = store.findMistake(this.id);
    if (!m) {
      this.setData({ m: null, reviews: [] });
      return;
    }
    const db = store.load();
    const reviews = db.reviews
      .filter(r => r.mistake_id === m.id)
      .sort((a, b) => (b.review_date || '').localeCompare(a.review_date || ''))
      .map(r => ({ date: r.review_date, ok: !!r.is_correct, note: r.note || '' }));
    this.setData({
      m: {
        id: m.id,
        subject: m.subject,
        status: m.status,
        statusText: MB.STATUS_LABEL[m.status] || m.status,
        question_text: m.question_text || '',
        correct_answer: m.correct_answer || '',
        child_answer: m.child_answer || '',
        knowledge_point: m.knowledge_point || '',
        error_reason: m.error_reason || '',
        note: m.note || '',
        image: m.image_id || '',
        dueText: dueText(m),
        reviewCount: m.review_count || 0,
        streak: m.streak || 0
      },
      reviews
    });
  },

  previewImage() {
    if (this.data.m && this.data.m.image) wx.previewImage({ urls: [this.data.m.image] });
  },

  tapYes() { this._review(true); },
  tapNo() { this._review(false); },
  _review(ok) {
    const res = store.recordReview(this.id, ok);
    if (!res) return;
    wx.showToast({
      title: ok
        ? (res.mistake.status === 'mastered' ? '做对了，已掌握 🎉' : '做对了，下次 ' + res.mistake.due_date)
        : '做错了，明天再复习',
      icon: 'none'
    });
    this.refresh();
  },

  toggleMastered() {
    const m = store.findMistake(this.id);
    if (!m) return;
    const toMastered = m.status !== 'mastered';
    Object.assign(m, MB.setMastered(m, toMastered, MB.todayStr()));
    store.save();
    wx.showToast({ title: toMastered ? '已标记已掌握' : '已重新加入复习', icon: 'none' });
    this.refresh();
  },

  edit() { wx.navigateTo({ url: '/pages/add/index?id=' + this.id }); },

  remove() {
    wx.showModal({
      title: '删除这道错题？',
      content: '图片和复习记录会一起删掉，不能恢复。',
      confirmText: '删除',
      confirmColor: '#d64545',
      success: (res) => {
        if (!res.confirm) return;
        store.removeMistake(this.id);
        wx.showToast({ title: '已删除', icon: 'none' });
        setTimeout(() => wx.navigateBack(), 450);
      }
    });
  }
});
