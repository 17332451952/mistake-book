const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

Page({
  data: {
    id: '',
    subjects: MB.SUBJECTS,
    reasons: [],
    subject: '语文',
    question_text: '',
    correct_answer: '',
    child_answer: '',
    knowledge_point: '',
    error_reason: '',
    note: '',
    imagePath: '',
    oldImage: '',
    pendingImage: '',
    showReasonMgr: false,
    newReason: ''
  },

  onLoad(options) {
    this.setData({ reasons: store.load().reasons.slice() });
    if (options && options.id) {
      const m = store.findMistake(options.id);
      if (m) {
        wx.setNavigationBarTitle({ title: '编辑错题' });
        this.setData({
          id: m.id,
          subject: m.subject || '语文',
          question_text: m.question_text || '',
          correct_answer: m.correct_answer || '',
          child_answer: m.child_answer || '',
          knowledge_point: m.knowledge_point || '',
          error_reason: m.error_reason || '',
          note: m.note || '',
          imagePath: m.image_id || '',
          oldImage: m.image_id || ''
        });
      }
    } else {
      wx.setNavigationBarTitle({ title: '录入错题' });
    }
  },

  onShow() {
    this.setData({ reasons: store.load().reasons.slice() });
  },

  noop() {},

  onInput(e) {
    const field = e.currentTarget.dataset.field;
    this.setData({ [field]: e.detail.value });
  },
  pickSubject(e) { this.setData({ subject: e.currentTarget.dataset.v }); },
  pickReason(e) { this.setData({ error_reason: e.currentTarget.dataset.v }); },

  previewImage() {
    if (this.data.imagePath) wx.previewImage({ urls: [this.data.imagePath] });
  },
  chooseFrom(sourceType) {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      sourceType: [sourceType],
      sizeType: ['compressed'],
      success: (res) => {
        const p = res.tempFiles && res.tempFiles[0] && res.tempFiles[0].tempFilePath;
        if (p) this.setData({ imagePath: p, pendingImage: p });
      }
    });
  },
  takePhoto() { this.chooseFrom('camera'); },
  pickPhoto() { this.chooseFrom('album'); },
  choosePhoto() { this.chooseFrom('album'); },
  removePhoto() { this.setData({ imagePath: '', pendingImage: '' }); },

  // ---------- 错因管理 ----------
  toggleReasonMgr() {
    this.setData({ showReasonMgr: true, newReason: '', reasons: store.load().reasons.slice() });
  },
  closeReasonMgr() { this.setData({ showReasonMgr: false }); },
  onNewReason(e) { this.setData({ newReason: e.detail.value }); },
  addReason() {
    const v = (this.data.newReason || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!v) { wx.showToast({ title: '先输入错因名称', icon: 'none' }); return; }
    const db = store.load();
    if (db.reasons.indexOf(v) >= 0) { wx.showToast({ title: '这个错因已经有啦', icon: 'none' }); return; }
    db.reasons.push(v);
    store.save();
    this.setData({ reasons: db.reasons.slice(), newReason: '' });
    wx.showToast({ title: '已添加', icon: 'success' });
  },
  delReason(e) {
    const v = e.currentTarget.dataset.v;
    const db = store.load();
    db.reasons = db.reasons.filter(x => x !== v);
    store.save();
    this.setData({
      reasons: db.reasons.slice(),
      error_reason: this.data.error_reason === v ? '' : this.data.error_reason
    });
    wx.showToast({ title: '已删除', icon: 'none' });
  },

  // ---------- 保存 ----------
  saveOnly() { this._save(false); },
  saveContinue() { this._save(true); },

  _save(cont) {
    const d = this.data;
    if (!d.question_text.trim() && !d.imagePath) {
      wx.showToast({ title: '先拍张照，或者填一下题目文字', icon: 'none' });
      return;
    }
    const db = store.load();
    const finish = (imageId) => {
      const input = {
        child_id: db.child.id,
        subject: d.subject || '其他',
        image_id: imageId || null,
        question_text: d.question_text,
        correct_answer: d.correct_answer,
        child_answer: d.child_answer,
        knowledge_point: d.knowledge_point,
        error_reason: d.error_reason,
        note: d.note
      };
      const kp = (d.knowledge_point || '').trim();
      if (kp && !db.knowledge_points.some(k => k.name === kp)) {
        db.knowledge_points.push({ id: MB.uid('kp'), subject: d.subject, name: kp, grade: db.child.grade });
      }
      if (d.id) {
        const m = store.findMistake(d.id);
        if (m) Object.assign(m, input);
        if (d.oldImage && d.oldImage !== imageId) store.deleteImage(d.oldImage);
        store.save();
        wx.showToast({ title: '已保存修改', icon: 'success' });
        setTimeout(() => wx.navigateBack(), 450);
      } else {
        db.mistakes.push(MB.createMistake(input, MB.todayStr()));
        store.save();
        if (cont) {
          this.setData({
            question_text: '', correct_answer: '', child_answer: '',
            knowledge_point: '', error_reason: '', note: '',
            imagePath: '', pendingImage: '', oldImage: ''
          });
          wx.showToast({ title: '已保存，继续下一题', icon: 'none' });
        } else {
          wx.showToast({ title: '已保存，明天复习', icon: 'success' });
          setTimeout(() => wx.navigateBack(), 450);
        }
      }
    };
    if (d.pendingImage) {
      wx.showLoading({ title: '保存图片中' });
      store.saveImage(d.pendingImage).then(p => {
        wx.hideLoading();
        finish(p);
      }).catch(() => {
        wx.hideLoading();
        finish(d.imagePath || '');
      });
    } else {
      finish(d.imagePath || '');
    }
  }
});
