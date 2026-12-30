const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

Page({
  data: { total: 0, idx: 0, cur: null, showAnswer: false, correct: 0, wrong: 0, finished: false, nextDue: '' },

  onShow() { this.start(); },

  start() {
    const db = store.load();
    const due = MB.dueMistakes(db.mistakes, MB.todayStr());
    this.queue = due.map(m => m.id);
    this.idx = 0;
    this.correct = 0;
    this.wrong = 0;
    this.setData({
      total: this.queue.length,
      idx: 0,
      finished: false,
      showAnswer: false,
      correct: 0,
      wrong: 0,
      nextDue: store.nextDueDate(),
      cur: null
    });
    if (this.queue.length) this._renderCur();
  },

  _renderCur() {
    while (this.idx < this.queue.length && !store.findMistake(this.queue[this.idx])) this.idx++;
    if (this.idx >= this.queue.length) {
      this.setData({ finished: true, cur: null, correct: this.correct, wrong: this.wrong });
      return;
    }
    const m = store.findMistake(this.queue[this.idx]);
    this.setData({
      idx: this.idx,
      showAnswer: false,
      cur: {
        id: m.id,
        subject: m.subject,
        question_text: m.question_text || '',
        child_answer: m.child_answer || '',
        correct_answer: m.correct_answer || '',
        knowledge_point: m.knowledge_point || '',
        image: m.image_id || ''
      }
    });
  },

  toggleAnswer() { this.setData({ showAnswer: !this.data.showAnswer }); },
  answerYes() { this._answer(true); },
  answerNo() { this._answer(false); },

  _answer(ok) {
    if (!this.data.cur) return;
    const id = this.queue[this.idx];
    if (!store.findMistake(id)) { this.idx++; this._renderCur(); return; }
    store.recordReview(id, ok);
    if (ok) this.correct++; else this.wrong++;
    this.idx++;
    if (this.idx >= this.queue.length) {
      this.setData({ finished: true, cur: null, correct: this.correct, wrong: this.wrong });
    } else {
      this._renderCur();
    }
  },

  previewImage() {
    if (this.data.cur && this.data.cur.image) wx.previewImage({ urls: [this.data.cur.image] });
  },
  goHome() { wx.switchTab({ url: '/pages/home/index' }); },
  goAdd() { wx.navigateTo({ url: '/pages/add/index' }); },
  goStats() { wx.switchTab({ url: '/pages/stats/index' }); }
});
