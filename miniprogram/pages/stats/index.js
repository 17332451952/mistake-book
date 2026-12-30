const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

function withPct(arr) {
  const max = Math.max.apply(null, arr.map(x => x.count).concat([1]));
  return arr.map(x => ({ name: x.name, count: x.count, pct: Math.max(4, Math.round(x.count / max * 100)) }));
}

Page({
  data: { total: 0, mastered: 0, due: 0, rate: 0, bySubject: [], byReason: [], byKP: [], subjectMastery: [] },

  onShow() { this.refresh(); },

  refresh() {
    const db = store.load();
    const st = MB.stats(db.mistakes, MB.todayStr());
    this.setData({
      total: st.total,
      mastered: st.mastered,
      due: st.due,
      rate: st.masteryRate,
      bySubject: withPct(st.bySubject),
      byReason: withPct(st.byReason),
      byKP: withPct(st.byKP.slice(0, 10)),
      subjectMastery: st.subjectMastery
    });
  },

  goList() { wx.switchTab({ url: '/pages/list/index' }); }
});
