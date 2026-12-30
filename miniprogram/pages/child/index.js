const store = require('../../utils/store.js');

Page({
  data: { name: '', grade: '一年级', gradeIndex: 0, grades: ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级'] },

  onLoad() {
    const db = store.load();
    const grade = db.child.grade || '一年级';
    const idx = Math.max(0, this.data.grades.indexOf(grade));
    this.setData({ name: db.child.name || '', grade, gradeIndex: idx });
  },

  onName(e) { this.setData({ name: e.detail.value }); },
  onGrade(e) {
    const i = Number(e.detail.value) || 0;
    this.setData({ gradeIndex: i, grade: this.data.grades[i] });
  },

  save() {
    const db = store.load();
    db.child.name = (this.data.name || '').trim();
    db.child.grade = this.data.grade || '一年级';
    store.save();
    wx.showToast({ title: '已保存', icon: 'success' });
    setTimeout(() => wx.navigateBack(), 400);
  }
});
