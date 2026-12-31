/* 错题本 UI 逻辑（依赖 core.js 的 window.MB） */
(function () {
  'use strict';

  var MB = window.MB;
  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');
  var STORE_KEY = 'mbook_v1';
  var IDB_NAME = 'mbook_images';
  var IDB_STORE = 'images';

  var db = loadDB();
  var imgCache = {};
  var listFilter = { subject: '全部', status: '全部', reason: '全部', kp: '' };
  var paperOpts = { subject: '全部', status: '全部', sinceDays: 0, limit: 20, withAnswer: true, generated: false };
  var form = null;
  var reviewObj = null;
  var lastRouteKey = '';
  var syncStatus = { state: 'idle', at: '' };
  var syncTimer = null;
  var syncing = false;
  var syncAgain = false;
  var cropState = null;   // { dataUrl, imgW, imgH, rect:{x,y,w,h} }（图片自然像素坐标）
  var cropDrag = null;
  var paintState = null;  // { img, imgW, imgH, size, strokes:[{size, points}], ctx }
  var paintDrag = false;

  // ---------- 存储 ----------
  function loadDB() {
    try {
      var raw = localStorage.getItem(STORE_KEY);
      if (raw) {
        var d = JSON.parse(raw);
        d.child = d.child || { id: 'child_1', name: '', grade: '一年级' };
        d.mistakes = d.mistakes || [];
        d.reviews = d.reviews || [];
        d.knowledge_points = d.knowledge_points || [];
        d.reasons = Array.isArray(d.reasons) ? d.reasons : MB.REASONS.slice();
        d.formOrder = MB.normalizeFormOrder(d.formOrder);
        return d;
      }
    } catch (e) { /* 损坏就从空开始 */ }
    return { child: { id: 'child_1', name: '', grade: '一年级' }, mistakes: [], reviews: [], knowledge_points: [], reasons: MB.REASONS.slice(), formOrder: MB.FORM_FIELDS.slice() };
  }
  function saveDB() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(db));
    } catch (e) {
      toast('保存失败：手机存储空间不足');
    }
    scheduleSync();
  }

  // ---------- 实时同步到 Obsidian（走本地 serve.cjs 的 POST /api/sync） ----------
  function scheduleSync() {
    if (!/^https?:$/.test(location.protocol)) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(doSync, 600);
  }
  function doSync() {
    if (syncing) { syncAgain = true; return; }
    syncing = true;
    var snap = JSON.parse(JSON.stringify(db));
    // 只同步文字记录（不同步图片原件；项目原件在云端/本地）
    fetch('api/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ db: snap })
    }).then(function (res) {
      if (res.status === 404) { setSyncStatus('none', ''); return; }
      return res.json().then(function (j) {
        if (j && j.ok) setSyncStatus('ok', j.at || '');
        else setSyncStatus('fail', '');
      });
    }).catch(function () {
      setSyncStatus('fail', '');
    }).then(function () {
      syncing = false;
      if (syncAgain) { syncAgain = false; doSync(); }
    });
  }
  // ---------- 收件箱：圈题工具（POST /api/inbox）上传的题目，自动导入错题本 ----------
  var inboxBusy = false;
  function pollInbox() {
    if (!/^https?:$/.test(location.protocol)) return;
    if (inboxBusy) return;
    inboxBusy = true;
    fetch('api/inbox').then(function (r) { return r.ok ? r.json() : null; }).then(function (j) {
      var items = (j && j.items) || [];
      if (!items.length) return null;
      var p = Promise.resolve(), n = 0;
      items.forEach(function (it) {
        p = p.then(function () {
          var imageId = it.image ? MB.uid('img') : null;
          var save = imageId ? putImage(imageId, it.image) : Promise.resolve();
          return save.then(function () {
            var kp = (it.knowledge_point || '').trim();
            if (kp && !db.knowledge_points.some(function (k) { return k.name === kp; })) {
              db.knowledge_points.push({ id: MB.uid('kp'), subject: it.subject || '其他', name: kp, grade: db.child.grade });
            }
            db.mistakes.push(MB.createMistake({
              child_id: db.child.id, subject: it.subject || '其他', image_id: imageId,
              question_text: it.question_text || '', correct_answer: it.correct_answer || '',
              child_answer: it.child_answer || '', knowledge_point: kp,
              error_reason: it.error_reason || '', note: it.note || ''
            }, MB.todayStr()));
            n++;
            return fetch('api/inbox/ack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: it.id }) }).catch(function () {});
          });
        });
      });
      return p.then(function () {
        if (n) { saveDB(); toast('已导入 ' + n + ' 道新题目'); render(); }
      });
    }).catch(function () {}).then(function () { inboxBusy = false; });
  }

  function setSyncStatus(state, at) {
    if (syncStatus.state === state && syncStatus.at === (at || '')) return;
    syncStatus.state = state;
    syncStatus.at = at || '';
    if (lastRouteKey === 'home' && parseRoute().name === 'home') render();
  }
  function syncStatusText() {
    if (!/^https?:$/.test(location.protocol)) return '本地文件模式，不会同步到 OB（用 http://127.0.0.1:8899 打开可自动同步）';
    if (syncStatus.state === 'idle') return 'Obsidian 同步：连接中…';
    if (syncStatus.state === 'ok') return '已同步到 Obsidian（' + syncStatus.at + '）';
    if (syncStatus.state === 'none') return '';
    return 'Obsidian 同步：本地服务未连接';
  }

  var idbPromise = null;
  function idb() {
    if (!idbPromise) {
      idbPromise = new Promise(function (resolve, reject) {
        if (!window.indexedDB) { reject(new Error('no idb')); return; }
        var r = indexedDB.open(IDB_NAME, 1);
        r.onupgradeneeded = function () {
          if (!r.result.objectStoreNames.contains(IDB_STORE)) r.result.createObjectStore(IDB_STORE);
        };
        r.onsuccess = function () { resolve(r.result); };
        r.onerror = function () { reject(r.error); };
      });
    }
    return idbPromise;
  }
  function lsImgKey(id) { return 'mbook_img_' + id; }

  function putImage(id, dataUrl) {
    imgCache[id] = dataUrl;
    return idb().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(dataUrl, id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    }).catch(function () {
      try { localStorage.setItem(lsImgKey(id), dataUrl); } catch (e) { /* 忽略 */ }
    });
  }
  function getImage(id) {
    if (imgCache[id]) return Promise.resolve(imgCache[id]);
    return idb().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(IDB_STORE, 'readonly');
        var q = tx.objectStore(IDB_STORE).get(id);
        q.onsuccess = function () { resolve(q.result || null); };
        q.onerror = function () { reject(q.error); };
      });
    }).catch(function () { return null; }).then(function (v) {
      if (v) { imgCache[id] = v; return v; }
      var ls = null;
      try { ls = localStorage.getItem(lsImgKey(id)); } catch (e) { /* 忽略 */ }
      if (ls) imgCache[id] = ls;
      return ls;
    });
  }
  function deleteImage(id) {
    delete imgCache[id];
    try { localStorage.removeItem(lsImgKey(id)); } catch (e) { /* 忽略 */ }
    idb().then(function (d) {
      var tx = d.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
    }).catch(function () { /* 忽略 */ });
  }

  // ---------- 小工具 ----------
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }
  function findMistake(id) {
    for (var i = 0; i < db.mistakes.length; i++) if (db.mistakes[i].id === id) return db.mistakes[i];
    return null;
  }
  function hydrateImages(root) {
    var jobs = [];
    var els = root.querySelectorAll('img[data-img]');
    for (var i = 0; i < els.length; i++) {
      (function (el) {
        if (el.dataset.loaded) return;
        el.dataset.loaded = '1';
        jobs.push(getImage(el.dataset.img).then(function (src) { if (src) el.src = src; }));
      })(els[i]);
    }
    return Promise.all(jobs);
  }
  function compressImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var s = MB.fitSize(w, h, 1200);
          var c = document.createElement('canvas');
          c.width = s.w; c.height = s.h;
          var ctx = c.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, s.w, s.h);
          ctx.drawImage(img, 0, 0, s.w, s.h);
          URL.revokeObjectURL(url);
          resolve(c.toDataURL('image/jpeg', 0.72));
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('图片读取失败')); };
      img.src = url;
    });
  }

  // ---------- 路由 ----------
  function parseRoute() {
    var raw = (location.hash || '').replace(/^#/, '') || '/';
    var query = {};
    var qi = raw.indexOf('?');
    if (qi >= 0) {
      raw.slice(qi + 1).split('&').forEach(function (p) {
        if (!p) return;
        var kv = p.split('=');
        query[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
      });
      raw = raw.slice(0, qi);
    }
    var parts = raw.split('/').filter(Boolean).map(decodeURIComponent);
    if (!parts.length) return { name: 'home', query: query };
    var p0 = parts[0];
    if (p0 === 'add') return { name: 'add', query: query };
    if (p0 === 'edit' && parts[1]) return { name: 'edit', id: parts[1], query: query };
    if (p0 === 'mistakes' && parts[1]) return { name: 'detail', id: parts[1], query: query };
    if (p0 === 'mistakes') return { name: 'list', query: query };
    if (p0 === 'review') return { name: 'review', query: query };
    if (p0 === 'print') return { name: 'print', query: query };
    if (p0 === 'stats') return { name: 'stats', query: query };
    if (p0 === 'child') return { name: 'child', query: query };
    return { name: 'home', query: query };
  }

  // ---------- 图标 ----------
  var ICON = {
    home: '<svg viewBox="0 0 24 24"><path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/></svg>',
    book: '<svg viewBox="0 0 24 24"><path d="M4 5a2 2 0 012-2h13v16H6a2 2 0 00-2 2z"/><path d="M6 19h13"/><path d="M8 8h7M8 12h5"/></svg>',
    review: '<svg viewBox="0 0 24 24"><path d="M20 12a8 8 0 11-2.3-5.6"/><path d="M20 4v4h-4"/><path d="M9 12l2 2 4-4"/></svg>',
    stats: '<svg viewBox="0 0 24 24"><path d="M4 20v-8"/><path d="M10 20V4"/><path d="M16 20v-5"/><path d="M2 20h20"/></svg>'
  };

  function tabbar(active) {
    function link(key, href, label, svg) {
      return '<a href="' + href + '" class="' + (active === key ? 'on' : '') + '">' + svg + '<span>' + label + '</span></a>';
    }
    return '<nav class="tabbar">'
      + link('home', '#/', '首页', ICON.home)
      + link('list', '#/mistakes', '错题', ICON.book)
      + '<a href="#/add" class="add-btn' + (active === 'add' ? ' on' : '') + '"><span class="plus">+</span><span>录入</span></a>'
      + link('review', '#/review', '复习', ICON.review)
      + link('stats', '#/stats', '统计', ICON.stats)
      + '</nav>';
  }

  // ---------- 公共片段 ----------
  function itemHTML(m) {
    var due = MB.isDue(m, MB.todayStr());
    var thumb = m.image_id ? '<div class="thumb"><img data-img="' + esc(m.image_id) + '" alt=""></div>' : '<div class="thumb">📝</div>';
    return '<div class="item-row">'
      + '<a class="item" href="#/mistakes/' + encodeURIComponent(m.id) + '">' + thumb
      + '<div class="grow"><div class="title">' + esc(m.question_text || '（图片题）') + '</div>'
      + '<div class="meta"><span class="tag subject">' + esc(m.subject) + '</span>'
      + '<span class="tag st-' + m.status + '">' + (MB.STATUS_LABEL[m.status] || m.status) + '</span>'
      + (due ? '<span class="tag due">今天复习</span>' : '')
      + (m.error_reason ? '<span class="tag plain">' + esc(m.error_reason) + '</span>' : '')
      + (m.knowledge_point ? '<span>' + esc(m.knowledge_point) + '</span>' : '')
      + '</div></div></a>'
      + '<button type="button" class="item-del" data-action="delete-mistake" data-id="' + esc(m.id) + '" aria-label="删除这道错题" title="快速删除">🗑</button>'
      + '</div>';
  }
  function nextDueDate() {
    var today = MB.todayStr();
    var ds = db.mistakes.filter(function (m) { return m.status !== 'mastered' && m.due_date && m.due_date > today; })
      .map(function (m) { return m.due_date; }).sort();
    return ds[0] || '';
  }
  function dueText(m) {
    if (m.status === 'mastered') return '已掌握，不再自动排期';
    if (!m.due_date) return '';
    var t = MB.todayStr();
    if (m.due_date <= t) return '今天该复习了';
    return '下次复习：' + m.due_date + '（' + MB.daysBetween(t, m.due_date) + ' 天后）';
  }

  // ---------- 首页 ----------
  function viewHome() {
    var today = MB.todayStr();
    var due = MB.dueMistakes(db.mistakes, today);
    var st = MB.stats(db.mistakes, today);
    var name = db.child.name || '小朋友';
    var h = '';
    if (!db.child.name) {
      h += '<div class="card tight row between" style="cursor:pointer" data-action="go" data-href="#/child">'
        + '<span>✏️ 还没填孩子姓名，点这里设置</span><span class="muted">修改 ›</span></div>';
    }
    if (due.length > 0) {
      h += '<div class="hero"><div class="label">' + esc(name) + '的今日复习</div>'
        + '<div class="big">' + due.length + ' <span style="font-size:18px;font-weight:600">题待复习</span></div>'
        + '<div class="sub">做对两次就算掌握，做错明天再来</div>'
        + '<a class="btn block" href="#/review">开始复习</a></div>';
    } else {
      var nd = nextDueDate();
      h += '<div class="hero done"><div class="label">' + esc(name) + '的今日复习</div>'
        + '<div class="big" style="font-size:28px">今天复习完成 ✓</div>'
        + '<div class="sub">' + (nd ? '下次复习：' + nd : (st.total ? '现在没有排期的错题了' : '拍下今天作业里的错题吧')) + '</div>'
        + '<a class="btn block" href="#/add">＋ 录入新错题</a></div>';
    }
    h += '<div class="quick">'
      + '<a href="#/add"><span class="ico">📷</span>拍照录入</a>'
      + '<a href="#/print"><span class="ico">🖨️</span>导出错题卷</a>'
      + '<a href="#/mistakes"><span class="ico">📚</span>全部错题</a>'
      + '</div>';
    if (st.total > 0) {
      h += '<div class="card"><div class="row between"><div><div class="muted small">已掌握</div>'
        + '<div style="font-size:22px;font-weight:700">' + st.mastered + ' / ' + st.total + ' 题</div></div>'
        + '<div style="font-size:26px;font-weight:800;color:var(--green)">' + st.masteryRate + '%</div></div>'
        + '<div class="progress" style="margin-top:10px"><i style="width:' + st.masteryRate + '%"></i></div></div>';
      var recent = db.mistakes.slice().sort(function (a, b) {
        if (a.created_date !== b.created_date) return a.created_date < b.created_date ? 1 : -1;
        return a.created_at < b.created_at ? 1 : -1;
      }).slice(0, 3);
      h += '<div class="section-title">最近录入</div>' + recent.map(itemHTML).join('');
    }
    var syncTxt = syncStatusText();
    if (syncTxt) h += '<div class="muted small" style="text-align:center;margin:12px 6px 0">' + esc(syncTxt) + '</div>';
    return h;
  }

  // ---------- 录入 / 编辑 ----------
  function initNewForm() {
    form = { id: null, subject: '语文', question_text: '', correct_answer: '', child_answer: '',
      knowledge_point: '', error_reason: '', note: '', image_id: null, imageData: null, replace: false };
  }
  function initEditForm(id) {
    var m = findMistake(id);
    if (!m) { initNewForm(); return; }
    form = { id: m.id, subject: m.subject, question_text: m.question_text || '', correct_answer: m.correct_answer || '',
      child_answer: m.child_answer || '', knowledge_point: m.knowledge_point || '', error_reason: m.error_reason || '',
      note: m.note || '', image_id: m.image_id || null, imageData: null, replace: false };
  }
  function photoEditBar() {
    return '<div class="photo-edit-bar">'
      + '<button type="button" class="btn ghost xs" data-action="start-paint">✎ 涂抹答案</button>'
      + '<button type="button" class="btn ghost xs" data-action="start-crop">✂ 框选区域</button>'
      + '<button type="button" class="btn ghost xs" data-action="rotate-photo">⟳ 旋转</button>'
      + '<button type="button" class="btn ghost xs" data-action="flip-photo">⇄ 左右翻转</button>'
      + '</div>';
  }
  function transformImage(dataUrl, op) {
    return new Promise(function (resolve, reject) {
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var c = document.createElement('canvas');
          var ctx = c.getContext('2d');
          if (op === 'rotate') {
            c.width = h; c.height = w;
            ctx.translate(h, 0);
            ctx.rotate(Math.PI / 2);
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0);
          } else {
            c.width = w; c.height = h;
            ctx.translate(w, 0);
            ctx.scale(-1, 1);
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0);
          }
          resolve(c.toDataURL('image/jpeg', 0.8));
        } catch (e) { reject(e); }
      };
      img.onerror = function () { reject(new Error('图片读取失败')); };
      img.src = dataUrl;
    });
  }
  function transformCurrentPhoto(op) {
    if (!form) return;
    var doIt = function (dataUrl) {
      if (!dataUrl) { toast('没有可处理的图片'); return; }
      transformImage(dataUrl, op).then(function (out) {
        form.imageData = out;
        form.replace = false;
        refreshPhotoArea();
      }).catch(function () { toast('图片处理失败，再试一次'); });
    };
    if (form.imageData) doIt(form.imageData);
    else if (form.image_id) getImage(form.image_id).then(doIt).catch(function () { toast('图片处理失败'); });
    else toast('先添加照片');
  }
  function cropAreaHTML() {
    var r = cropState.rect;
    var l = (r.x / cropState.imgW * 100).toFixed(3);
    var t = (r.y / cropState.imgH * 100).toFixed(3);
    var w = (r.w / cropState.imgW * 100).toFixed(3);
    var h = (r.h / cropState.imgH * 100).toFixed(3);
    return '<div class="crop-wrap">'
      + '<div class="crop-stage" id="crop-stage">'
      + '<img class="crop-img" src="' + cropState.dataUrl + '" alt="框选预览">'
      + '<div class="crop-box" id="crop-box" data-crop="box" style="left:' + l + '%;top:' + t + '%;width:' + w + '%;height:' + h + '%">'
      + '<span class="crop-handle tl" data-crop="tl"></span>'
      + '<span class="crop-handle tr" data-crop="tr"></span>'
      + '<span class="crop-handle bl" data-crop="bl"></span>'
      + '<span class="crop-handle br" data-crop="br"></span>'
      + '</div></div>'
      + '<div class="crop-hint muted small">拖动四角调整框选范围，拖动框内可移动；框外部分会被裁掉</div>'
      + '<div class="photo-edit-bar">'
      + '<button type="button" class="btn ghost sm" data-action="cancel-crop">取消</button>'
      + '<button type="button" class="btn sm" data-action="apply-crop">✓ 应用裁剪</button>'
      + '</div></div>';
  }
  function startCrop() {
    if (!form) return;
    var doIt = function (dataUrl) {
      if (!dataUrl) { toast('先添加照片'); return; }
      try {
        var img = new Image();
        img.onload = function () {
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          cropState = {
            dataUrl: dataUrl, imgW: w, imgH: h,
            rect: { x: w * 0.08, y: h * 0.08, w: w * 0.84, h: h * 0.84 }
          };
          refreshPhotoArea();
        };
        img.onerror = function () { toast('图片读取失败'); };
        img.src = dataUrl;
      } catch (e) { /* 无 Image 环境忽略 */ }
    };
    if (form.imageData) doIt(form.imageData);
    else if (form.image_id) getImage(form.image_id).then(doIt).catch(function () { toast('图片读取失败'); });
    else toast('先添加照片');
  }
  function cancelCrop() {
    cropState = null;
    cropDrag = null;
    refreshPhotoArea();
  }
  function applyCrop() {
    if (!cropState) return;
    var c = cropState;
    var x = Math.round(c.rect.x), y = Math.round(c.rect.y);
    var w = Math.round(c.rect.w), h = Math.round(c.rect.h);
    if (x < 0) { w += x; x = 0; }
    if (y < 0) { h += y; y = 0; }
    if (x + w > c.imgW) w = c.imgW - x;
    if (y + h > c.imgH) h = c.imgH - y;
    if (w < 20 || h < 20) { toast('框选区域太小，再拉大一点'); return; }
    try {
      var img = new Image();
      img.onload = function () {
        try {
          var cv = document.createElement('canvas');
          cv.width = w; cv.height = h;
          var ctx = cv.getContext('2d');
          ctx.fillStyle = '#fff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, x, y, w, h, 0, 0, w, h);
          var out = cv.toDataURL('image/jpeg', 0.8);
          cropState = null;
          cropDrag = null;
          if (form) { form.imageData = out; form.replace = false; }
          refreshPhotoArea();
          toast('已裁剪到框选区域');
        } catch (e) { toast('裁剪失败，再试一次'); }
      };
      img.onerror = function () { toast('裁剪失败'); };
      img.src = c.dataUrl;
    } catch (e) { /* 无 Image 环境忽略 */ }
  }
  function paintAreaHTML() {
    function szChip(val, label) {
      return '<button type="button" class="chip sm' + (Number(paintState.size) === val ? ' on' : '')
        + '" data-action="paint-size" data-val="' + val + '">' + label + '</button>';
    }
    return '<div class="paint-wrap">'
      + '<canvas id="paint-canvas" class="paint-canvas"></canvas>'
      + '<div class="paint-hint muted small">用手指在图片上涂抹，把学生写的答案用白色盖掉；涂错点「撤销」，可反复涂</div>'
      + '<div class="chips" id="paint-sizes" style="margin-bottom:8px">' + szChip(0.02, '细笔') + szChip(0.04, '中笔') + szChip(0.07, '粗笔') + '</div>'
      + '<div class="photo-edit-bar">'
      + '<button type="button" class="btn ghost sm" data-action="paint-undo">↶ 撤销</button>'
      + '<button type="button" class="btn ghost sm" data-action="paint-cancel">取消</button>'
      + '<button type="button" class="btn sm" data-action="paint-apply">✓ 完成涂抹</button>'
      + '</div></div>';
  }
  function redrawPaint() {
    var ps = paintState;
    if (!ps || !ps.ctx || !ps.img) return;
    var ctx = ps.ctx, w = ps.imgW, h = ps.imgH;
    ctx.clearRect(0, 0, w, h);
    ctx.drawImage(ps.img, 0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#fff';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ps.strokes.forEach(function (st) {
      ctx.lineWidth = st.size;
      var pts = st.points;
      if (!pts.length) return;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0][0], pts[0][1], st.size / 2, 0, Math.PI * 2);
        ctx.fill();
        return;
      }
      ctx.beginPath();
      ctx.moveTo(pts[0][0], pts[0][1]);
      for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
      ctx.stroke();
    });
  }
  function mountPaintCanvas() {
    var cv = document.getElementById('paint-canvas');
    if (!cv || !paintState) return;
    cv.width = paintState.imgW;
    cv.height = paintState.imgH;
    paintState.ctx = cv.getContext('2d');
    redrawPaint();
  }
  function startPaint() {
    if (!form) return;
    var doIt = function (dataUrl) {
      if (!dataUrl) { toast('先添加照片'); return; }
      try {
        var img = new Image();
        img.onload = function () {
          paintState = {
            img: img, imgW: img.naturalWidth || img.width, imgH: img.naturalHeight || img.height,
            size: 0.04, strokes: [], ctx: null
          };
          refreshPhotoArea();
        };
        img.onerror = function () { toast('图片读取失败'); };
        img.src = dataUrl;
      } catch (e) { /* 无 Image 环境忽略 */ }
    };
    if (form.imageData) doIt(form.imageData);
    else if (form.image_id) getImage(form.image_id).then(doIt).catch(function () { toast('图片读取失败'); });
    else toast('先添加照片');
  }
  function cancelPaint() {
    paintState = null;
    paintDrag = false;
    refreshPhotoArea();
  }
  function applyPaint() {
    var ps = paintState;
    if (!ps) return;
    if (!ps.strokes.length) { paintState = null; paintDrag = false; refreshPhotoArea(); toast('没有涂抹到任何地方'); return; }
    try {
      redrawPaint();
      var out = ps.ctx.canvas.toDataURL('image/jpeg', 0.8);
      paintState = null;
      paintDrag = false;
      if (form) { form.imageData = out; form.replace = false; }
      refreshPhotoArea();
      toast('已涂抹，保存后生效');
    } catch (e) { toast('涂抹保存失败，再试一次'); }
  }
  function photoAreaHTML() {
    if (paintState) return paintAreaHTML();
    if (cropState) return cropAreaHTML();
    if (form.imageData) {
      return '<div class="photo-preview"><img src="' + form.imageData + '" alt="题目照片">'
        + '<button type="button" class="rm" data-action="clear-new-photo" aria-label="去掉新照片">×</button></div>' + photoEditBar();
    }
    if (form.image_id && !form.replace) {
      return '<div class="photo-preview"><img data-img="' + esc(form.image_id) + '" alt="题目照片">'
        + '<button type="button" class="rm" data-action="remove-photo" aria-label="删除照片">×</button></div>' + photoEditBar()
        + '<div style="margin-top:8px"><button type="button" class="btn ghost sm" data-action="replace-photo">换一张照片</button></div>';
    }
    return '<div class="photo-picker">'
      + '<label class="photo-btn"><span class="ico">📷</span>拍照<input type="file" accept="image/*" capture="environment" data-photo="1"></label>'
      + '<label class="photo-btn"><span class="ico">🖼️</span>从相册选<input type="file" accept="image/*" data-photo="1"></label>'
      + '</div>';
  }
  function refreshPhotoArea() {
    var el = document.getElementById('photo-area');
    if (!el || !form) return;
    el.innerHTML = photoAreaHTML();
    hydrateImages(el);
    if (paintState) mountPaintCanvas();
  }
  function fieldChips(label, field, options, groupId) {
    return '<div class="field"><label>' + label + '</label><div class="chips" id="' + groupId + '">'
      + options.map(function (o) {
        return '<button type="button" class="chip' + (form[field] === o ? ' on' : '') + '" data-action="set-field" data-field="'
          + field + '" data-val="' + esc(o) + '" data-group="' + groupId + '">' + esc(o) + '</button>';
      }).join('') + '</div></div>';
  }
  function formBlockHTML(fid) {
    var label = MB.FORM_LABELS[fid] || fid;
    var head = '<div class="block-head"><span class="block-label">' + esc(label) + '</span>'
      + '<span class="drag-handle" role="button" aria-label="拖动调整顺序" title="按住拖动调整顺序">⋮⋮</span></div>';
    var inner = '';
    if (fid === 'image') {
      inner = '<div id="photo-area">' + photoAreaHTML() + '</div>';
    } else if (fid === 'subject') {
      inner = '<div class="chips" id="subject-chips">' + MB.SUBJECTS.map(function (s) {
        return '<button type="button" class="chip' + (form.subject === s ? ' on' : '') + '" data-action="set-field" data-field="subject" data-val="' + esc(s) + '" data-group="subject-chips">' + esc(s) + '</button>';
      }).join('') + '</div>';
    } else if (fid === 'question_text') {
      inner = '<textarea name="question_text" placeholder="例如：3 + 5 = ?">' + esc(form.question_text) + '</textarea>';
    } else if (fid === 'correct_answer') {
      inner = '<textarea name="correct_answer" placeholder="正确答案" style="min-height:62px">' + esc(form.correct_answer) + '</textarea>';
    } else if (fid === 'child_answer') {
      inner = '<textarea name="child_answer" placeholder="当时写错/答错的答案" style="min-height:62px">' + esc(form.child_answer) + '</textarea>';
    } else if (fid === 'knowledge_point') {
      inner = '<input type="text" name="knowledge_point" list="kp-list" placeholder="例如：20以内进位加法" value="' + esc(form.knowledge_point) + '">'
        + '<datalist id="kp-list">' + db.knowledge_points.map(function (k) { return '<option value="' + esc(k.name) + '"></option>'; }).join('') + '</datalist>';
    } else if (fid === 'error_reason') {
      inner = '<div class="chips" id="reason-chips">' + db.reasons.map(function (o) {
        return '<button type="button" class="chip' + (form.error_reason === o ? ' on' : '') + '" data-action="set-field" data-field="error_reason" data-val="' + esc(o) + '" data-group="reason-chips">' + esc(o) + '</button>';
      }).join('') + '</div>'
        + '<div style="margin-top:8px"><button type="button" class="btn ghost xs" data-action="manage-reasons">＋ 管理错因</button></div>';
    } else if (fid === 'note') {
      inner = '<input type="text" name="note" placeholder="比如：老师说每天练 5 分钟口算" value="' + esc(form.note) + '">';
    }
    return '<div class="form-block" data-field-block="' + fid + '">' + head
      + '<div class="field" style="margin-bottom:0">' + inner + '</div></div>';
  }
  function viewAdd() {
    var isEdit = !!form.id;
    var order = MB.normalizeFormOrder(db.formOrder);
    var h = '<div id="add-form">';
    h += '<div class="form-hint muted small">按住每项右上角的 ⋮⋮ 拖动，可以调整录入顺序（比如把「错因」拖到最前）；顺序会自动记住。</div>';
    order.forEach(function (fid) { h += formBlockHTML(fid); });
    if (isEdit) {
      h += '<button type="button" class="btn block" data-action="save-mistake" data-continue="0">保存修改</button>';
    } else {
      h += '<div class="btn-row"><button type="button" class="btn secondary" data-action="save-mistake" data-continue="1">保存并继续</button>'
        + '<button type="button" class="btn" data-action="save-mistake" data-continue="0">保存</button></div>';
    }
    h += '</div>';
    return h;
  }
  function saveMistake(cont) {
    if (!form) return;
    if (!form.question_text.trim() && !form.imageData && !form.image_id) {
      toast('先拍张照，或者填一下题目文字');
      return;
    }
    var imageId = form.image_id || null;
    var p = Promise.resolve();
    if (form.imageData) {
      imageId = imageId || MB.uid('img');
      p = putImage(imageId, form.imageData);
    }
    p.then(function () {
      var input = {
        child_id: db.child.id, subject: form.subject || '其他', image_id: imageId,
        question_text: form.question_text, correct_answer: form.correct_answer,
        child_answer: form.child_answer, knowledge_point: form.knowledge_point,
        error_reason: form.error_reason, note: form.note
      };
      var kp = (form.knowledge_point || '').trim();
      if (kp && !db.knowledge_points.some(function (k) { return k.name === kp; })) {
        db.knowledge_points.push({ id: MB.uid('kp'), subject: form.subject, name: kp, grade: db.child.grade });
      }
      if (form.id) {
        var m = findMistake(form.id);
        if (m) { input.image_id = imageId; Object.assign(m, input); }
        saveDB();
        toast('已保存修改');
        location.hash = '#/mistakes/' + encodeURIComponent(form.id);
      } else {
        db.mistakes.push(MB.createMistake(input, MB.todayStr()));
        saveDB();
        toast('已保存，明天进入复习');
        if (cont) { initNewForm(); render(); window.scrollTo(0, 0); }
        else { location.hash = '#/mistakes'; }
      }
    });
  }

  // ---------- 列表 ----------
  function listHTML(list) {
    if (!list.length) {
      return '<div class="empty"><div class="big-ico">📭</div>'
        + (db.mistakes.length ? '没有符合筛选条件的错题' : '还没有错题，点底部 ＋ 录入第一道') + '</div>';
    }
    return '<div class="muted small" style="margin:0 4px 8px">共 ' + list.length + ' 题</div>' + list.map(itemHTML).join('');
  }
  function updateListArea() {
    var area = document.getElementById('list-area');
    if (area) area.innerHTML = listHTML(MB.updateMistakeFilter(db.mistakes, listFilter));
  }
  function viewList() {
    var h = '';
    h += '<div class="field" style="margin-bottom:10px"><input type="text" placeholder="搜索题目 / 知识点" value="' + esc(listFilter.kp) + '" data-filter="kp"></div>';
    h += '<div class="chips" style="margin-bottom:8px">' + ['全部'].concat(MB.SUBJECTS).map(function (s) {
      return '<button type="button" class="chip small' + (listFilter.subject === s ? ' on' : '') + '" data-action="set-filter" data-field="subject" data-val="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('') + '</div>';
    h += '<div class="chips" style="margin-bottom:8px">' + [['全部', '全部'], ['new', '新错题'], ['review', '复习中'], ['mastered', '已掌握']].map(function (x) {
      return '<button type="button" class="chip small' + (listFilter.status === x[0] ? ' on green' : '') + '" data-action="set-filter" data-field="status" data-val="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
    h += '<div class="chips" style="margin-bottom:12px">' + ['全部'].concat(reasonOptions()).map(function (r) {
      return '<button type="button" class="chip small' + (listFilter.reason === r ? ' on' : '') + '" data-action="set-filter" data-field="reason" data-val="' + esc(r) + '">' + esc(r) + '</button>';
    }).join('') + '</div>';
    h += '<div id="list-area">' + listHTML(MB.updateMistakeFilter(db.mistakes, listFilter)) + '</div>';
    return h;
  }

  // ---------- 详情 ----------
  function reviewsHTML(id) {
    var rs = db.reviews.filter(function (r) { return r.mistake_id === id; })
      .sort(function (a, b) { return a.review_date < b.review_date ? 1 : a.review_date > b.review_date ? -1 : 0; });
    if (!rs.length) return '<p class="muted small" style="margin:0">还没有复习记录</p>';
    return '<div class="timeline">' + rs.map(function (r) {
      return '<div class="tl-item ' + (r.is_correct ? 'ok' : 'no') + '"><div>' + (r.is_correct ? '做对了 ✓' : '做错了 ✗')
        + (r.note ? ' · ' + esc(r.note) : '') + '</div><div class="d">' + esc(r.review_date) + '</div></div>';
    }).join('') + '</div>';
  }
  function viewDetail(id) {
    var m = findMistake(id);
    if (!m) return '<div class="empty"><div class="big-ico">🔍</div>找不到这道错题<br><a href="#/mistakes">返回错题列表</a></div>';
    var h = '';
    if (m.image_id) h += '<div class="detail-img"><img data-img="' + esc(m.image_id) + '" alt="题目照片"></div>';
    h += '<div class="qa-grid" style="margin-bottom:12px">';
    if (m.question_text) h += '<div class="qa"><div class="k">题目</div><div class="v">' + esc(m.question_text) + '</div></div>';
    h += '<div class="qa good"><div class="k">正确答案</div><div class="v">' + esc(m.correct_answer || '（未填）') + '</div></div>';
    h += '<div class="qa bad"><div class="k">孩子的答案</div><div class="v">' + esc(m.child_answer || '（未填）') + '</div></div>';
    h += '</div>';
    h += '<div class="card tight"><div class="row wrap" style="gap:6px;margin-bottom:8px">'
      + '<span class="tag subject">' + esc(m.subject) + '</span>'
      + '<span class="tag st-' + m.status + '">' + (MB.STATUS_LABEL[m.status] || m.status) + '</span>'
      + (m.error_reason ? '<span class="tag plain">错因：' + esc(m.error_reason) + '</span>' : '')
      + (m.knowledge_point ? '<span class="tag plain">' + esc(m.knowledge_point) + '</span>' : '')
      + '</div>'
      + '<div class="small muted">' + esc(dueText(m)) + ' · 已复习 ' + (m.review_count || 0) + ' 次 · 连续答对 ' + (m.streak || 0) + ' 次</div>'
      + (m.note ? '<div class="small" style="margin-top:6px">备注：' + esc(m.note) + '</div>' : '')
      + '</div>';
    h += '<div class="btn-row" style="margin-bottom:10px">'
      + '<button type="button" class="btn green" data-action="detail-review" data-id="' + esc(m.id) + '" data-correct="1">做对了 ✓</button>'
      + '<button type="button" class="btn red" data-action="detail-review" data-id="' + esc(m.id) + '" data-correct="0">做错了 ✗</button></div>';
    h += '<div class="btn-row" style="margin-bottom:14px">'
      + '<button type="button" class="btn ghost sm" data-action="toggle-mastered" data-id="' + esc(m.id) + '">'
      + (m.status === 'mastered' ? '重新加入复习' : '标记已掌握') + '</button>'
      + '<button type="button" class="btn ghost sm" data-action="delete-mistake" data-id="' + esc(m.id) + '">删除</button></div>';
    h += '<div class="card"><h2>复习记录</h2>' + reviewsHTML(id) + '</div>';
    return h;
  }

  // ---------- 复习 ----------
  function startReview() {
    var today = MB.todayStr();
    reviewObj = { queue: MB.dueMistakes(db.mistakes, today).map(function (m) { return m.id; }),
      idx: 0, correct: 0, wrong: 0, showAnswer: false, finished: false };
  }
  function recordReview(id, isCorrect) {
    var m = findMistake(id);
    if (!m) return null;
    var res = MB.applyReview(m, isCorrect, MB.todayStr(), '');
    Object.assign(m, res.mistake);
    db.reviews.push(res.review);
    saveDB();
    return res;
  }
  function viewReview() {
    if (!reviewObj) startReview();
    var total = reviewObj.queue.length;
    if (!total) {
      var nd = nextDueDate();
      return '<div class="empty"><div class="big-ico">🎉</div>'
        + '<div style="font-size:17px;font-weight:600;color:var(--ink)">今天没有要复习的题</div>'
        + '<div class="small" style="margin-top:6px">' + (nd ? '下次复习：' + nd : (db.mistakes.length ? '所有错题都已排好' : '还没有错题')) + '</div>'
        + '<div style="margin-top:16px"><a class="btn secondary" href="#/add">录入新错题</a></div></div>';
    }
    while (reviewObj.idx < total && !findMistake(reviewObj.queue[reviewObj.idx])) reviewObj.idx++;
    if (reviewObj.idx >= total) reviewObj.finished = true;
    if (reviewObj.finished) {
      return '<div class="card center" style="padding:30px 18px"><div style="font-size:46px">👍</div>'
        + '<h2 style="font-size:20px;margin:8px 0">本轮复习完成</h2>'
        + '<p class="muted">做对 ' + reviewObj.correct + ' 题 · 做错 ' + reviewObj.wrong + ' 题</p>'
        + '<div class="btn-row" style="margin-top:14px"><a class="btn ghost" href="#/">回首页</a><a class="btn secondary" href="#/stats">看统计</a></div></div>';
    }
    var m = findMistake(reviewObj.queue[reviewObj.idx]);
    var pct = Math.round(reviewObj.idx / total * 100);
    var h = '<div class="review-progress"><i style="width:' + pct + '%"></i></div>';
    h += '<div class="row between" style="margin-bottom:10px"><div class="small muted">第 ' + (reviewObj.idx + 1) + ' / ' + total + ' 题</div>'
      + '<div><span class="tag subject">' + esc(m.subject) + '</span>'
      + (m.knowledge_point ? ' <span class="tag plain">' + esc(m.knowledge_point) + '</span>' : '') + '</div></div>';
    h += '<div class="review-card">';
    if (m.image_id) h += '<div class="review-img"><img data-img="' + esc(m.image_id) + '" alt="题目照片"></div>';
    if (m.question_text) h += '<div class="q">' + esc(m.question_text) + '</div>';
    if (m.child_answer) h += '<div class="small muted">上次写的：' + esc(m.child_answer) + '</div>';
    if (reviewObj.showAnswer) {
      h += '<div class="answer-box"><div class="small muted">正确答案</div><div class="v">' + esc(m.correct_answer || '（未填）') + '</div></div>';
    } else {
      h += '<div style="margin-top:12px"><button type="button" class="btn ghost sm block" data-action="review-show">看正确答案</button></div>';
    }
    h += '<div class="review-actions">'
      + '<button type="button" class="btn red" data-action="review-no">做错了 ✗</button>'
      + '<button type="button" class="btn green" data-action="review-ok">做对了 ✓</button></div>';
    h += '</div>';
    return h;
  }
  function answerReview(correct) {
    if (!reviewObj || reviewObj.finished) return;
    var id = reviewObj.queue[reviewObj.idx];
    if (!findMistake(id)) { reviewObj.idx++; render(); return; }
    recordReview(id, correct);
    if (correct) reviewObj.correct++; else reviewObj.wrong++;
    reviewObj.idx++;
    reviewObj.showAnswer = false;
    if (reviewObj.idx >= reviewObj.queue.length) reviewObj.finished = true;
    render();
  }

  // ---------- 打印 ----------
  function paperHTML() {
    var today = MB.todayStr();
    var items = MB.paperItems(db.mistakes, paperOpts, today);
    if (!items.length) return '<div class="empty"><div class="big-ico">📄</div>没有符合条件的错题，回去调整条件或先录入错题</div>';
    var name = db.child.name || '';
    var h = '<div class="paper-preview" id="paper-preview">';
    h += '<div class="paper-head"><div class="ph-title">' + esc(name ? name + ' 错题卷' : '错题卷') + '</div>'
      + '<div class="ph-meta">' + today + ' · 共 ' + items.length + ' 题</div></div>';
    h += '<div class="paper-name"><span>姓名：' + esc(name) + ' ________</span><span>日期：____ 月 ____ 日</span></div>';
    items.forEach(function (m, i) {
      h += '<div class="paper-q"><div class="no">' + (i + 1) + '. <span class="tag subject" style="font-weight:400">' + esc(m.subject) + '</span></div>';
      if (m.image_id) h += '<img data-img="' + esc(m.image_id) + '" alt="">';
      if (m.question_text) h += '<div class="txt">' + esc(m.question_text) + '</div>';
      h += '<div class="blank"></div></div>';
    });
    if (paperOpts.withAnswer) {
      h += '<div class="paper-answer-page"><div class="paper-head"><div class="ph-title" style="font-size:16px">参考答案</div></div>';
      items.forEach(function (m, i) {
        h += '<div class="paper-answer"><span class="no">' + (i + 1) + '.</span> ' + esc(m.correct_answer || '（未填）') + '</div>';
      });
      h += '</div>';
    }
    h += '</div>';
    return h;
  }
  function viewPrint() {
    var h = '<div class="no-print">';
    h += '<div class="card">';
    h += '<div class="field"><label>学科</label><div class="chips">' + ['全部'].concat(MB.SUBJECTS).map(function (s) {
      return '<button type="button" class="chip small' + (paperOpts.subject === s ? ' on' : '') + '" data-action="set-paper" data-field="subject" data-val="' + esc(s) + '">' + esc(s) + '</button>';
    }).join('') + '</div></div>';
    h += '<div class="field"><label>范围</label><div class="chips">' + [['全部', '全部'], ['new', '新错题'], ['review', '复习中'], ['mastered', '已掌握']].map(function (x) {
      return '<button type="button" class="chip small' + (paperOpts.status === x[0] ? ' on' : '') + '" data-action="set-paper" data-field="status" data-val="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div></div>';
    h += '<div class="field"><label>时间</label><div class="chips">' + [[0, '全部'], [7, '近 7 天'], [30, '近 30 天']].map(function (x) {
      return '<button type="button" class="chip small' + (paperOpts.sinceDays === x[0] ? ' on' : '') + '" data-action="set-paper" data-field="sinceDays" data-val="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div></div>';
    h += '<div class="field"><label>题数</label><div class="chips">' + [[10, '10 题'], [20, '20 题'], [30, '30 题'], [0, '全部']].map(function (x) {
      return '<button type="button" class="chip small' + (paperOpts.limit === x[0] ? ' on' : '') + '" data-action="set-paper" data-field="limit" data-val="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div></div>';
    h += '<div class="field" style="margin-bottom:12px"><label>答案</label><div class="chips">'
      + '<button type="button" class="chip small' + (paperOpts.withAnswer ? ' on' : '') + '" data-action="set-paper" data-field="withAnswer" data-val="toggle">' + (paperOpts.withAnswer ? '✓ 附答案页（最后一页）' : '不附答案') + '</button>'
      + '</div></div>';
    h += '<button type="button" class="btn block" data-action="gen-paper">' + (paperOpts.generated ? '重新生成' : '生成错题卷') + '</button>';
    h += '</div>';
    if (paperOpts.generated) {
      h += '<div class="print-bar no-print" style="margin-bottom:8px"><button type="button" class="btn block" data-action="do-print">打印 / 存为 PDF</button></div>';
      h += '<div class="muted small no-print" style="margin:0 4px 4px">手机在系统打印界面选「保存为 PDF」；电脑直接选打印机。A4 排版，答案在最后一页。</div>';
      h += paperHTML();
    } else {
      h += '<div class="empty"><div class="big-ico">🖨️</div>选好条件后点「生成错题卷」预览</div>';
    }
    h += '</div>';
    return h;
  }
  function doPrint() {
    var p = document.getElementById('paper-preview');
    if (!p) { toast('先生成错题卷'); return; }
    hydrateImages(p).then(function () {
      setTimeout(function () { window.print(); }, 150);
    });
  }

  // ---------- 统计 ----------
  function barsCard(title, arr, cls) {
    if (!arr.length) return '';
    var max = Math.max.apply(null, arr.map(function (x) { return x.count; }));
    return '<div class="card"><h2>' + title + '</h2><div class="bars">' + arr.map(function (x) {
      return '<div class="bar-row"><span class="name">' + esc(x.name) + '</span>'
        + '<div class="bar ' + cls + '"><i style="width:' + Math.max(4, Math.round(x.count / max * 100)) + '%"></i></div>'
        + '<span class="n">' + x.count + '</span></div>';
    }).join('') + '</div></div>';
  }
  function viewStats() {
    var today = MB.todayStr();
    var st = MB.stats(db.mistakes, today);
    var h = '<div class="stat-grid">'
      + '<div class="stat"><div class="n">' + st.total + '</div><div class="l">错题总数</div></div>'
      + '<div class="stat"><div class="n" style="color:var(--green)">' + st.mastered + '</div><div class="l">已掌握</div></div>'
      + '<div class="stat"><div class="n" style="color:var(--primary)">' + st.due + '</div><div class="l">今日待复习</div></div>'
      + '<div class="stat"><div class="n">' + st.masteryRate + '%</div><div class="l">掌握率</div></div>'
      + '</div>';
    if (!st.total) return h + '<div class="empty"><div class="big-ico">📊</div>录入错题后这里会有统计</div>';
    var maxSm = Math.max.apply(null, st.subjectMastery.map(function (x) { return x.total; }));
    h += '<div class="card"><h2>各学科掌握率</h2><div class="bars">' + st.subjectMastery.map(function (x) {
      return '<div class="bar-row"><span class="name">' + esc(x.name) + '</span>'
        + '<div class="bar green"><i style="width:' + (x.rate || 0) + '%"></i></div>'
        + '<span class="n">' + x.rate + '%</span></div>'
        + '<div class="small muted" style="margin:-4px 0 6px 92px">共 ' + x.total + ' 题，已掌握 ' + x.mastered + ' 题</div>';
    }).join('') + '</div></div>';
    h += barsCard('学科分布', st.bySubject, '');
    h += barsCard('错因分布', st.byReason, 'blue');
    h += barsCard('知识点 TOP 10', st.byKP.slice(0, 10), 'green');
    return h;
  }

  // ---------- 孩子信息 ----------
  function viewChild() {
    var grades = ['一年级', '二年级', '三年级', '四年级', '五年级', '六年级'];
    return '<div class="card"><div class="field"><label>孩子姓名</label>'
      + '<input id="child-name" type="text" placeholder="例如：乐乐" value="' + esc(db.child.name || '') + '"></div>'
      + '<div class="field"><label>年级</label><select id="child-grade">'
      + grades.map(function (g) { return '<option' + (db.child.grade === g ? ' selected' : '') + '>' + g + '</option>'; }).join('')
      + '</select></div>'
      + '<button type="button" class="btn block" data-action="save-child">保存</button></div>'
      + '<p class="muted small" style="padding:0 4px">不采集学校、身份证等任何信息。所有数据只保存在这台手机的浏览器里，不会上传。</p>';
  }
  function saveChild() {
    var nameEl = document.getElementById('child-name');
    var gradeEl = document.getElementById('child-grade');
    if (nameEl) db.child.name = nameEl.value.trim();
    if (gradeEl) db.child.grade = gradeEl.value;
    saveDB();
    toast('已保存');
    location.hash = '#/';
  }

  // ---------- 弹层 ----------
  function closeSheet() {
    var old = document.getElementById('sheet-mask');
    if (old) old.parentNode.removeChild(old);
  }
  function openSheet(html) {
    closeSheet();
    var d = document.createElement('div');
    d.className = 'sheet-mask';
    d.id = 'sheet-mask';
    d.innerHTML = '<div class="sheet">' + html + '</div>';
    d.addEventListener('click', function (e) { if (e.target === d) closeSheet(); });
    document.body.appendChild(d);
  }
  function deleteMistake(id) {
    var m = findMistake(id);
    if (m && m.image_id) deleteImage(m.image_id);
    db.mistakes = db.mistakes.filter(function (x) { return x.id !== id; });
    db.reviews = db.reviews.filter(function (r) { return r.mistake_id !== id; });
    saveDB();
    closeSheet();
    toast('已删除');
    if (parseRoute().name === 'detail') location.hash = '#/mistakes';
    else render();
  }

  // ---------- 渲染 ----------
  function reasonOptions() {
    var set = db.reasons.slice();
    db.mistakes.forEach(function (m) {
      if (m.error_reason && set.indexOf(m.error_reason) < 0) set.push(m.error_reason);
    });
    return set;
  }
  function reasonSheetHTML() {
    var h = '<h3>管理错因</h3>';
    if (!db.reasons.length) h += '<p class="muted small">还没有错因，下面添加一个吧。</p>';
    h += '<div class="chips" style="margin-bottom:14px">' + db.reasons.map(function (r) {
      return '<span class="chip small" style="display:inline-flex;align-items:center;gap:2px;padding-right:4px">' + esc(r)
        + '<button type="button" data-action="del-reason" data-val="' + esc(r) + '" aria-label="删除错因" style="border:0;background:transparent;color:var(--red);font-size:18px;line-height:1;padding:0 4px">×</button></span>';
    }).join('') + '</div>';
    h += '<div class="row" style="gap:8px"><input id="new-reason" type="text" maxlength="12" placeholder="新错因，如：笔顺错" style="flex:1;min-width:0;border:1.5px solid var(--line);border-radius:12px;padding:10px 12px;font-size:16px;background:#fbfaf6;outline:none">'
      + '<button type="button" class="btn sm" data-action="add-reason">添加</button></div>';
    h += '<p class="muted small" style="margin:10px 0 0">删除错因不会改已录入的错题；历史题用过的错因仍能在列表筛选里看到。</p>';
    h += '<button type="button" class="opt cancel" data-action="close-sheet">关闭</button>';
    return h;
  }
  function addReasonFromInput() {
    var inp = document.getElementById('new-reason');
    if (!inp) return;
    var val = (inp.value || '').trim().replace(/\s+/g, ' ').slice(0, 12);
    if (!val) { toast('先输入错因名称'); return; }
    if (db.reasons.indexOf(val) >= 0) { toast('这个错因已经有啦'); return; }
    db.reasons.push(val);
    saveDB();
    render();
    openSheet(reasonSheetHTML());
    toast('已添加错因「' + val + '」');
  }
  function render() {
    var r = parseRoute();
    var body = '', title = '错题本', tab = '', back = false, action = '';
    if (r.name === 'home') {
      body = viewHome(); tab = 'home';
      action = '<button type="button" class="action" data-action="go" data-href="#/child">设置</button>';
    } else if (r.name === 'add') {
      if (lastRouteKey !== 'add') initNewForm();
      title = '录入错题'; body = viewAdd(); tab = 'add'; back = true;
    } else if (r.name === 'edit') {
      if (lastRouteKey !== 'edit:' + r.id) initEditForm(r.id);
      title = '编辑错题'; body = viewAdd(); back = true;
    } else if (r.name === 'list') {
      title = '全部错题'; body = viewList(); tab = 'list';
      action = '<button type="button" class="action" data-action="go" data-href="#/print">出卷</button>';
    } else if (r.name === 'detail') {
      title = '错题详情'; body = viewDetail(r.id); back = true;
      action = '<button type="button" class="action" data-action="go" data-href="#/edit/' + encodeURIComponent(r.id) + '">编辑</button>';
    } else if (r.name === 'review') {
      if (lastRouteKey !== 'review') startReview();
      title = '今日复习'; body = viewReview(); tab = 'review';
    } else if (r.name === 'print') {
      if (lastRouteKey !== 'print') paperOpts.generated = false;
      title = '导出错题卷'; body = viewPrint(); back = true;
    } else if (r.name === 'stats') {
      title = '统计'; body = viewStats(); tab = 'stats';
    } else if (r.name === 'child') {
      title = '孩子信息'; body = viewChild(); back = true;
    }
    lastRouteKey = r.name === 'edit' ? 'edit:' + r.id : r.name;
    app.innerHTML = '<header class="topbar">'
      + (back ? '<button type="button" class="back" data-action="back" aria-label="返回">‹</button>' : '')
      + '<h1>' + esc(title) + '</h1>' + action + '</header>'
      + '<main class="page">' + body + '</main>'
      + tabbar(tab);
    hydrateImages(app);
  }

  // ---------- 事件 ----------
  document.addEventListener('click', function (e) {
    var el = e.target.closest ? e.target.closest('[data-action]') : null;
    if (!el) return;
    var a = el.getAttribute('data-action');
    if (a === 'back') {
      if (history.length > 1) history.back(); else location.hash = '#/';
    } else if (a === 'go') {
      location.hash = el.getAttribute('data-href');
    } else if (a === 'set-field') {
      if (!form) return;
      form[el.getAttribute('data-field')] = el.getAttribute('data-val');
      var g = document.getElementById(el.getAttribute('data-group'));
      if (g) {
        var cs = g.querySelectorAll('.chip');
        for (var i = 0; i < cs.length; i++) cs[i].classList.toggle('on', cs[i].getAttribute('data-val') === el.getAttribute('data-val'));
      }
    } else if (a === 'rotate-photo' || a === 'flip-photo') {
      transformCurrentPhoto(a === 'rotate-photo' ? 'rotate' : 'flip');
    } else if (a === 'start-crop') {
      startCrop();
    } else if (a === 'start-paint') {
      startPaint();
    } else if (a === 'paint-apply') {
      applyPaint();
    } else if (a === 'paint-cancel') {
      cancelPaint();
    } else if (a === 'paint-undo') {
      if (paintState && paintState.strokes.length) { paintState.strokes.pop(); redrawPaint(); }
    } else if (a === 'paint-size') {
      if (!paintState) return;
      paintState.size = Number(el.getAttribute('data-val')) || 0.04;
      var psGroup = document.getElementById('paint-sizes');
      if (psGroup) {
        var pcs = psGroup.querySelectorAll('.chip');
        for (var pi = 0; pi < pcs.length; pi++) pcs[pi].classList.toggle('on', Number(pcs[pi].getAttribute('data-val')) === Number(paintState.size));
      }
    } else if (a === 'apply-crop') {
      applyCrop();
    } else if (a === 'cancel-crop') {
      cancelCrop();
    } else if (a === 'clear-new-photo') {
      form.imageData = null; refreshPhotoArea();
    } else if (a === 'remove-photo') {
      form.image_id = null; form.replace = true; refreshPhotoArea();
    } else if (a === 'replace-photo') {
      form.replace = true; refreshPhotoArea();
    } else if (a === 'save-mistake') {
      saveMistake(el.getAttribute('data-continue') === '1');
    } else if (a === 'manage-reasons') {
      openSheet(reasonSheetHTML());
    } else if (a === 'add-reason') {
      addReasonFromInput();
    } else if (a === 'del-reason') {
      var dv = el.getAttribute('data-val');
      db.reasons = db.reasons.filter(function (x) { return x !== dv; });
      if (form && form.error_reason === dv) form.error_reason = '';
      if (listFilter.reason === dv) listFilter.reason = '全部';
      saveDB();
      render();
      openSheet(reasonSheetHTML());
      toast('已删除错因「' + dv + '」');
    } else if (a === 'set-filter') {
      listFilter[el.getAttribute('data-field')] = el.getAttribute('data-val');
      render();
    } else if (a === 'set-paper') {
      var f = el.getAttribute('data-field'), v = el.getAttribute('data-val');
      if (f === 'withAnswer') paperOpts.withAnswer = !paperOpts.withAnswer;
      else if (f === 'sinceDays' || f === 'limit') paperOpts[f] = Number(v);
      else paperOpts[f] = v;
      paperOpts.generated = false;
      render();
    } else if (a === 'gen-paper') {
      paperOpts.generated = true; render();
    } else if (a === 'do-print') {
      doPrint();
    } else if (a === 'review-show') {
      if (reviewObj) { reviewObj.showAnswer = !reviewObj.showAnswer; render(); }
    } else if (a === 'review-ok') {
      answerReview(true);
    } else if (a === 'review-no') {
      answerReview(false);
    } else if (a === 'detail-review') {
      var id = el.getAttribute('data-id');
      var res = recordReview(id, el.getAttribute('data-correct') === '1');
      if (res) {
        toast(el.getAttribute('data-correct') === '1'
          ? (res.mistake.status === 'mastered' ? '做对了，这道题已掌握 🎉' : '做对了，下次 ' + res.mistake.due_date + ' 复习')
          : '做错了，明天再复习');
        render();
      }
    } else if (a === 'toggle-mastered') {
      var mm = findMistake(el.getAttribute('data-id'));
      if (mm) {
        var toMastered = mm.status !== 'mastered';
        Object.assign(mm, MB.setMastered(mm, toMastered, MB.todayStr()));
        saveDB(); toast(toMastered ? '已标记已掌握' : '已重新加入复习'); render();
      }
    } else if (a === 'delete-mistake') {
      openSheet('<h3>删除这道错题？</h3><p class="muted small">图片和复习记录会一起删掉，不能恢复。</p>'
        + '<button type="button" class="opt danger" data-action="confirm-delete" data-id="' + esc(el.getAttribute('data-id')) + '">确认删除</button>'
        + '<button type="button" class="opt cancel" data-action="close-sheet">取消</button>');
    } else if (a === 'confirm-delete') {
      deleteMistake(el.getAttribute('data-id'));
    } else if (a === 'close-sheet') {
      closeSheet();
    } else if (a === 'save-child') {
      saveChild();
    }
  });

  document.addEventListener('input', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.name && form && t.closest && t.closest('#add-form')) form[t.name] = t.value;
    if (t.getAttribute && t.getAttribute('data-filter')) {
      listFilter[t.getAttribute('data-filter')] = t.value;
      updateListArea();
    }
  });

  // ---------- 录入页：拖动字段把手调整顺序 ----------
  var dragState = null;
  document.addEventListener('pointerdown', function (e) {
    var t = e.target;
    var handle = (t && t.closest) ? t.closest('.drag-handle') : null;
    if (!handle) return;
    var block = handle.closest('.form-block');
    if (!block) return;
    dragState = { block: block };
    block.classList.add('dragging');
    if (e.preventDefault) e.preventDefault();
    try { if (handle.setPointerCapture && e.pointerId != null) handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  document.addEventListener('pointermove', function (e) {
    if (!dragState || !dragState.block) return;
    if (e.preventDefault) e.preventDefault();
    var b = dragState.block;
    var root = document.getElementById('add-form');
    if (!root) return;
    var all = root.querySelectorAll('.form-block');
    var blocks = [];
    for (var i = 0; i < all.length; i++) blocks.push(all[i]);
    var y = e.clientY;
    var before = null;
    for (var j = 0; j < blocks.length; j++) {
      var el = blocks[j];
      if (el === b) continue;
      var r = el.getBoundingClientRect();
      if (y < r.top + r.height / 2) { before = el; break; }
    }
    if (before) {
      if (b.nextSibling !== before) root.insertBefore(b, before);
    } else {
      var last = blocks[blocks.length - 1];
      if (b !== last) root.insertBefore(b, last.nextSibling);
    }
  });
  function endFormDrag() {
    if (!dragState || !dragState.block) return;
    dragState.block.classList.remove('dragging');
    dragState = null;
    var root = document.getElementById('add-form');
    if (!root || !form) return;
    var all = root.querySelectorAll('.form-block');
    var ids = [];
    for (var i = 0; i < all.length; i++) {
      var id = all[i].getAttribute('data-field-block');
      if (id) ids.push(id);
    }
    if (!ids.length) return;
    var next = MB.normalizeFormOrder(ids);
    var prev = MB.normalizeFormOrder(db.formOrder);
    if (next.join(',') === prev.join(',')) return;
    db.formOrder = next;
    saveDB();
    toast('录入顺序已保存');
  }
  document.addEventListener('pointerup', endFormDrag);
  document.addEventListener('pointercancel', endFormDrag);

  // ---------- 框选裁剪：拖动四角 / 拖动选区 ----------
  document.addEventListener('pointerdown', function (e) {
    if (!cropState) return;
    var t = e.target;
    var el = (t && t.closest) ? t.closest('[data-crop]') : null;
    if (!el) return;
    var stage = document.getElementById('crop-stage');
    if (!stage) return;
    var sr = stage.getBoundingClientRect();
    if (!sr.width || !sr.height) return;
    cropDrag = {
      mode: el.getAttribute('data-crop'),
      startX: e.clientX, startY: e.clientY,
      rect: { x: cropState.rect.x, y: cropState.rect.y, w: cropState.rect.w, h: cropState.rect.h },
      imgW: cropState.imgW, imgH: cropState.imgH,
      stageW: sr.width, stageH: sr.height
    };
    if (e.preventDefault) e.preventDefault();
    try { if (el.setPointerCapture && e.pointerId != null) el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  });
  document.addEventListener('pointermove', function (e) {
    if (!cropDrag || !cropState) return;
    if (e.preventDefault) e.preventDefault();
    var kx = cropDrag.imgW / cropDrag.stageW, ky = cropDrag.imgH / cropDrag.stageH;
    var dx = (e.clientX - cropDrag.startX) * kx;
    var dy = (e.clientY - cropDrag.startY) * ky;
    var r = cropDrag.rect;
    var n = { x: r.x, y: r.y, w: r.w, h: r.h };
    var minW = Math.max(20, cropDrag.imgW * 0.08);
    var minH = Math.max(20, cropDrag.imgH * 0.08);
    var mode = cropDrag.mode;
    if (mode === 'box') {
      n.x = Math.min(Math.max(0, r.x + dx), Math.max(0, cropDrag.imgW - r.w));
      n.y = Math.min(Math.max(0, r.y + dy), Math.max(0, cropDrag.imgH - r.h));
    } else {
      var left = r.x, right = r.x + r.w, top = r.y, bottom = r.y + r.h;
      if (mode.indexOf('l') >= 0) left = Math.min(Math.max(0, r.x + dx), right - minW);
      if (mode.indexOf('r') >= 0) right = Math.max(Math.min(cropDrag.imgW, r.x + r.w + dx), left + minW);
      if (mode.indexOf('t') >= 0) top = Math.min(Math.max(0, r.y + dy), bottom - minH);
      if (mode.indexOf('b') >= 0) bottom = Math.max(Math.min(cropDrag.imgH, r.y + r.h + dy), top + minH);
      n.x = left; n.y = top; n.w = right - left; n.h = bottom - top;
    }
    cropState.rect = n;
    var box = document.getElementById('crop-box');
    if (box) {
      box.style.left = (n.x / cropDrag.imgW * 100) + '%';
      box.style.top = (n.y / cropDrag.imgH * 100) + '%';
      box.style.width = (n.w / cropDrag.imgW * 100) + '%';
      box.style.height = (n.h / cropDrag.imgH * 100) + '%';
    }
  });
  function endCropDrag() { cropDrag = null; }
  document.addEventListener('pointerup', endCropDrag);
  document.addEventListener('pointercancel', endCropDrag);

  // ---------- 涂抹答案：在画布上用白色笔刷盖掉手写答案 ----------
  function paintPos(e, cv) {
    var r = cv.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    var x = (e.clientX - r.left) / r.width * cv.width;
    var y = (e.clientY - r.top) / r.height * cv.height;
    if (x < 0) x = 0; if (x > cv.width) x = cv.width;
    if (y < 0) y = 0; if (y > cv.height) y = cv.height;
    return [x, y];
  }
  function paintStrokeStyle(ctx, st) {
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = st.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  }
  document.addEventListener('pointerdown', function (e) {
    if (!paintState) return;
    var t = e.target;
    if (!t || t.id !== 'paint-canvas') return;
    var cv = t;
    var pos = paintPos(e, cv);
    if (!pos) return;
    var st = { size: Math.max(4, paintState.imgW * paintState.size), points: [pos] };
    paintState.strokes.push(st);
    paintDrag = true;
    if (e.preventDefault) e.preventDefault();
    try { if (cv.setPointerCapture && e.pointerId != null) cv.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    redrawPaint();
  });
  document.addEventListener('pointermove', function (e) {
    if (!paintState || !paintDrag) return;
    var cv = document.getElementById('paint-canvas');
    if (!cv) return;
    var pos = paintPos(e, cv);
    if (!pos) return;
    var st = paintState.strokes[paintState.strokes.length - 1];
    if (!st) return;
    st.points.push(pos);
    var ctx = paintState.ctx;
    if (ctx) {
      var n = st.points.length;
      paintStrokeStyle(ctx, st);
      if (n === 2) {
        ctx.beginPath();
        ctx.moveTo(st.points[0][0], st.points[0][1]);
        ctx.lineTo(st.points[1][0], st.points[1][1]);
        ctx.stroke();
      } else if (n > 2) {
        ctx.beginPath();
        ctx.moveTo(st.points[n - 2][0], st.points[n - 2][1]);
        ctx.lineTo(pos[0], pos[1]);
        ctx.stroke();
      }
    }
    if (e.preventDefault) e.preventDefault();
  });
  function endPaintDrag() { paintDrag = false; }
  document.addEventListener('pointerup', endPaintDrag);
  document.addEventListener('pointercancel', endPaintDrag);

  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target && e.target.id === 'new-reason') {
      e.preventDefault();
      addReasonFromInput();
    }
  });

  document.addEventListener('change', function (e) {
    var t = e.target;
    if (t && t.getAttribute && t.getAttribute('data-photo')) {
      var file = t.files && t.files[0];
      if (!file) return;
      compressImage(file).then(function (dataUrl) {
        if (!form) return;
        form.imageData = dataUrl;
        form.replace = false;
        refreshPhotoArea();
      }).catch(function () { toast('图片读取失败，换一张试试'); });
    }
  });

  window.addEventListener('hashchange', function () {
    cropState = null;
    cropDrag = null;
    paintState = null;
    paintDrag = false;
    window.scrollTo(0, 0);
    closeSheet();
    render();
  });

  // 调试/测试接口
  window.MBApp = {
    render: render,
    _db: function () { return db; },
    _form: function () { return form; },
    _review: function () { return reviewObj; },
    _setForm: function (f) { form = f; },
    _setLastRoute: function (k) { lastRouteKey = k; },
    _setPaperOpts: function (o) { Object.assign(paperOpts, o); },
    _setListFilter: function (o) { Object.assign(listFilter, o); },
    parseRoute: parseRoute
  };

  if (location.hash === '' || location.hash === '#') {
    // 保持空 hash 也当作首页
  }
  render();
  scheduleSync();
  pollInbox();
  if (/^https?:$/.test(location.protocol)) setInterval(pollInbox, 4000);
})();
