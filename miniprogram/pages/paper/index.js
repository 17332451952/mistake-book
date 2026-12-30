const store = require('../../utils/store.js');
const MB = require('../../utils/core.js');

function wrapLines(ctx, text, maxWidth) {
  const lines = [];
  String(text == null ? '' : text).split('\n').forEach(par => {
    let line = '';
    for (const ch of par) {
      if (ctx.measureText(line + ch).width > maxWidth && line) {
        lines.push(line);
        line = ch;
      } else {
        line += ch;
      }
    }
    lines.push(line);
  });
  return lines;
}

Page({
  data: {
    subject: '全部',
    status: '全部',
    sinceDays: 0,
    limit: 20,
    withAnswer: true,
    subjects: [],
    statusOptions: [],
    sinceOptions: [],
    limitOptions: [],
    generated: false,
    exporting: false,
    items: [],
    ansList: [],
    meta: { date: '', count: 0 },
    childName: ''
  },

  onLoad() {
    this.opts = { subject: '全部', status: '全部', sinceDays: 0, limit: 20, withAnswer: true };
    this._items = [];
    this.setData({
      subjects: ['全部'].concat(MB.SUBJECTS),
      statusOptions: [
        { v: '全部', l: '全部' },
        { v: 'new', l: '新错题' },
        { v: 'review', l: '复习中' },
        { v: 'mastered', l: '已掌握' }
      ],
      sinceOptions: [
        { v: 0, l: '全部' },
        { v: 7, l: '近 7 天' },
        { v: 30, l: '近 30 天' }
      ],
      limitOptions: [
        { v: 10, l: '10 题' },
        { v: 20, l: '20 题' },
        { v: 30, l: '30 题' },
        { v: 0, l: '全部' }
      ]
    });
    wx.setNavigationBarTitle({ title: '导出错题卷' });
  },

  pickOpt(e) {
    const f = e.currentTarget.dataset.field;
    const v = e.currentTarget.dataset.v;
    if (f === 'sinceDays' || f === 'limit') this.opts[f] = Number(v);
    else this.opts[f] = v;
    this._items = [];
    this.setData({ [f]: this.opts[f], generated: false, items: [], ansList: [] });
  },

  toggleWithAnswer() {
    this.opts.withAnswer = !this.opts.withAnswer;
    this._items = [];
    this.setData({ withAnswer: this.opts.withAnswer, generated: false, items: [], ansList: [] });
  },

  generate() {
    const db = store.load();
    const items = MB.paperItems(db.mistakes, this.opts, MB.todayStr());
    this._items = items;
    this.childName = db.child.name || '';
    this.setData({
      generated: true,
      childName: this.childName,
      meta: { date: MB.todayStr(), count: items.length },
      items: items.map((m, i) => ({ no: i + 1, subject: m.subject, text: m.question_text || '', image: m.image_id || '' })),
      ansList: items.map((m, i) => ({ no: i + 1, answer: m.correct_answer || '（未填）' }))
    });
  },

  copyText() {
    const items = this._items || [];
    if (!items.length) { wx.showToast({ title: '先点生成错题卷', icon: 'none' }); return; }
    let s = (this.childName ? this.childName + ' ' : '') + '错题卷 ' + MB.todayStr() + '\n\n';
    items.forEach((m, i) => {
      s += (i + 1) + '. [' + m.subject + '] ' + (m.question_text || '（见图片）') + '\n';
    });
    if (this.opts.withAnswer) {
      s += '\n参考答案：\n';
      items.forEach((m, i) => {
        s += (i + 1) + '. ' + (m.correct_answer || '（未填）') + '\n';
      });
    }
    wx.setClipboardData({ data: s });
  },

  // ---------- 导出 A4 图片到相册 ----------
  getCanvas() {
    return new Promise((resolve, reject) => {
      wx.createSelectorQuery().in(this).select('#paperCanvas').fields({ node: true, size: true }).exec((res) => {
        const node = res && res[0] && res[0].node;
        if (!node) { reject(new Error('canvas 未找到')); return; }
        node.width = 1240;
        node.height = 1754;
        resolve(node);
      });
    });
  },

  toTempFile(canvas) {
    return new Promise((resolve, reject) => {
      wx.canvasToTempFilePath({
        canvas,
        fileType: 'png',
        destWidth: 1240,
        destHeight: 1754,
        success: (res) => resolve(res.tempFilePath),
        fail: reject
      }, this);
    });
  },

  saveAlbum(filePath) {
    return new Promise((resolve, reject) => {
      wx.saveImageToPhotosAlbum({
        filePath,
        success: () => resolve(true),
        fail: (err) => {
          if (err && err.errMsg && err.errMsg.indexOf('auth') >= 0) {
            wx.showModal({
              title: '需要相册权限',
              content: '导出错题卷需要保存图片到相册，请打开相册权限',
              confirmText: '去设置',
              success: (r) => { if (r.confirm) wx.openSetting(); }
            });
          }
          reject(err);
        }
      });
    });
  },

  async exportImages() {
    if (this.data.exporting) return;
    const items = this._items || [];
    if (!items.length) { wx.showToast({ title: '没有可导出的题', icon: 'none' }); return; }
    this.setData({ exporting: true });
    const FONT = '"PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif';
    const W = 1240, H = 1754, M = 90;
    let canvas, ctx;
    let imgCache = {};
    let pages = 0;
    try {
      canvas = await this.getCanvas();
      ctx = canvas.getContext('2d');
    } catch (e) {
      this.setData({ exporting: false });
      wx.showToast({ title: '画布初始化失败', icon: 'none' });
      return;
    }

    const loadImg = (src) => new Promise((resolve) => {
      if (!src) { resolve(null); return; }
      if (imgCache[src]) { resolve(imgCache[src]); return; }
      const img = canvas.createImage();
      img.onload = () => { imgCache[src] = img; resolve(img); };
      img.onerror = () => resolve(null);
      img.src = src;
    });

    const state = { y: 0 };
    const startPage = (isAnswer) => {
      pages++;
      wx.showLoading({ title: '排版第 ' + pages + ' 页', mask: true });
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, W, H);
      let y = M + 20;
      ctx.textAlign = 'center';
      ctx.fillStyle = '#111111';
      if (!isAnswer) {
        ctx.font = '700 52px ' + FONT;
        ctx.fillText(this.childName ? this.childName + ' 错题卷' : '错题卷', W / 2, y + 36);
        y += 66;
        ctx.font = '400 26px ' + FONT;
        ctx.fillStyle = '#666666';
        ctx.fillText(MB.todayStr() + ' · 共 ' + items.length + ' 题', W / 2, y + 8);
        y += 46;
        ctx.textAlign = 'left';
        ctx.font = '400 28px ' + FONT;
        ctx.fillStyle = '#444444';
        ctx.fillText('姓名：' + (this.childName || '________') + '　　　日期：____ 月 ____ 日', M, y + 6);
        y += 38;
        ctx.strokeStyle = '#cccccc';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(M, y);
        ctx.lineTo(W - M, y);
        ctx.stroke();
        y += 22;
      } else {
        ctx.font = '700 44px ' + FONT;
        ctx.fillText('参考答案', W / 2, y + 26);
        y += 64;
        ctx.textAlign = 'left';
      }
      state.y = y;
    };

    const endPage = async () => {
      const tmp = await this.toTempFile(canvas);
      await this.saveAlbum(tmp);
    };

    try {
      startPage(false);
      for (let i = 0; i < items.length; i++) {
        const m = items[i];
        const img = m.image_id ? await loadImg(m.image_id) : null;
        let draw = null;
        if (img) {
          const maxW = W - 2 * M, maxH = 560;
          const scale = Math.min(1, maxW / img.width, maxH / img.height);
          draw = { w: img.width * scale, h: img.height * scale };
        }
        ctx.font = '400 30px ' + FONT;
        const lines = m.question_text ? wrapLines(ctx, m.question_text, W - 2 * M) : [];
        const need = 44 + (draw ? draw.h + 16 : 0) + lines.length * 42 + (lines.length ? 10 : 0) + 230 + 26;
        if (state.y + need > H - M) {
          await endPage();
          startPage(false);
        }
        ctx.fillStyle = '#111111';
        ctx.font = '700 30px ' + FONT;
        ctx.textAlign = 'left';
        ctx.fillText((i + 1) + '. [' + m.subject + ']', M, state.y + 30);
        state.y += 44;
        if (draw) {
          ctx.drawImage(img, M, state.y, draw.w, draw.h);
          state.y += draw.h + 16;
        }
        if (lines.length) {
          ctx.fillStyle = '#111111';
          ctx.font = '400 30px ' + FONT;
          for (let k = 0; k < lines.length; k++) {
            ctx.fillText(lines[k], M, state.y + 28);
            state.y += 42;
          }
          state.y += 10;
        }
        // 答题空白（虚线）
        ctx.strokeStyle = '#bbbbbb';
        ctx.lineWidth = 2;
        ctx.setLineDash([8, 8]);
        ctx.beginPath();
        ctx.moveTo(M, state.y + 230);
        ctx.lineTo(W - M, state.y + 230);
        ctx.stroke();
        ctx.setLineDash([]);
        state.y += 230 + 26;
      }
      await endPage();

      if (this.opts.withAnswer) {
        startPage(true);
        for (let i = 0; i < items.length; i++) {
          const m = items[i];
          ctx.font = '400 30px ' + FONT;
          const lines = wrapLines(ctx, (i + 1) + '. ' + (m.correct_answer || '（未填）'), W - 2 * M);
          const need = lines.length * 44 + 14;
          if (state.y + need > H - M) {
            await endPage();
            startPage(true);
          }
          ctx.fillStyle = '#111111';
          ctx.font = '400 30px ' + FONT;
          for (let k = 0; k < lines.length; k++) {
            ctx.fillText(lines[k], M, state.y + 30);
            state.y += 44;
          }
          state.y += 14;
        }
        await endPage();
      }
      wx.hideLoading();
      this.setData({ exporting: false });
      wx.showModal({
        title: '导出完成',
        content: '已保存 ' + pages + ' 张 A4 比例图片到相册，可在相册里查看并打印。',
        showCancel: false
      });
    } catch (e) {
      wx.hideLoading();
      this.setData({ exporting: false });
      wx.showToast({ title: '导出中断，请重试', icon: 'none' });
    }
  }
});
