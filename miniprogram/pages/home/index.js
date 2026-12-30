const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

Page({
  data: { hasName: false, name: '', dueCount: 0, total: 0, mastered: 0, rate: 0, nextDue: '', recent: [] },

  onShow() { this.refresh(); },

  refresh() {
    const db = store.load();
    const today = MB.todayStr();
    const due = MB.dueMistakes(db.mistakes, today);
    const st = MB.stats(db.mistakes, today);
    const recent = db.mistakes.slice().sort((a, b) => {
      return (b.created_date || '').localeCompare(a.created_date || '') ||
        (b.created_at || '').localeCompare(a.created_at || '');
    }).slice(0, 3).map(m => ({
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
    this.setData({
      hasName: !!db.child.name,
      name: db.child.name || '小朋友',
      dueCount: due.length,
      total: st.total,
      mastered: st.mastered,
      rate: st.masteryRate,
      nextDue: store.nextDueDate(),
      recent
    });
  },

  goReview() { wx.switchTab({ url: '/pages/review/index' }); },
  goAdd() { wx.navigateTo({ url: '/pages/add/index' }); },
  goPaper() { wx.navigateTo({ url: '/pages/paper/index' }); },
  goList() { wx.switchTab({ url: '/pages/list/index' }); },
  goChild() { wx.navigateTo({ url: '/pages/child/index' }); },
  goDetail(e) { wx.navigateTo({ url: '/pages/detail/index?id=' + e.currentTarget.dataset.id }); }
});
