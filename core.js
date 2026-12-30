/*
 * 错题本核心逻辑（纯函数，无 DOM 依赖）
 * 浏览器里挂到 window.MB，Node 里 module.exports，方便单测。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MB = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var SUBJECTS = ['语文', '数学', '英语', '其他'];
  var REASONS = ['粗心', '看错题', '概念不清', '计算错误', '记忆不牢', '不会写字', '方法不会', '其他'];
  var STATUS_LABEL = { new: '新错题', review: '复习中', mastered: '已掌握' };

  // 录入页字段（顺序可拖动调整，存 db.formOrder）
  var FORM_FIELDS = ['image', 'subject', 'question_text', 'correct_answer', 'child_answer', 'knowledge_point', 'error_reason', 'note'];
  var FORM_LABELS = {
    image: '题目照片', subject: '学科', question_text: '题目文字', correct_answer: '正确答案',
    child_answer: '孩子的答案', knowledge_point: '知识点', error_reason: '错因', note: '备注'
  };
  function normalizeFormOrder(list) {
    var out = [];
    if (Array.isArray(list)) {
      list.forEach(function (x) {
        if (FORM_FIELDS.indexOf(x) >= 0 && out.indexOf(x) < 0) out.push(x);
      });
    }
    FORM_FIELDS.forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    return out;
  }

  // 间隔复习规则（天）
  // 新错题：1 天后；做对：3 → 7 → 14 天；连续做对 MASTER_STREAK 次 → 已掌握；做错：回 1 天后
  var INTERVALS = [3, 7, 14];
  var MASTER_STREAK = 2;

  // ---------- 日期工具（本地时区，YYYY-MM-DD 字符串） ----------
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function toDateStr(d) {
    var x = (d instanceof Date) ? d : new Date(d);
    return x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate());
  }
  function todayStr(d) { return toDateStr(d || new Date()); }
  function parseDateStr(s) {
    var p = s.split('-').map(Number);
    return new Date(p[0], p[1] - 1, p[2]);
  }
  function addDays(dateStr, n) {
    var d = parseDateStr(dateStr);
    d.setDate(d.getDate() + n);
    return toDateStr(d);
  }
  function daysBetween(a, b) {
    // b - a，单位天
    return Math.round((parseDateStr(b) - parseDateStr(a)) / 86400000);
  }

  function uid(prefix) {
    return (prefix || 'id') + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8);
  }

  // ---------- 错题 ----------
  function createMistake(input, today) {
    var t = today || todayStr();
    var m = {
      id: uid('m'),
      child_id: input.child_id || 'child_1',
      subject: input.subject || '语文',
      image_id: input.image_id || null,
      question_text: (input.question_text || '').trim(),
      correct_answer: (input.correct_answer || '').trim(),
      child_answer: (input.child_answer || '').trim(),
      knowledge_point: (input.knowledge_point || '').trim(),
      error_reason: input.error_reason || '',
      note: (input.note || '').trim(),
      status: 'new',           // new / review / mastered
      streak: 0,               // 连续答对次数
      review_count: 0,         // 总复习次数
      correct_count: 0,
      created_at: new Date().toISOString(),
      created_date: t,
      due_date: addDays(t, 1), // 新错题 1 天后复习
      last_review_date: null
    };
    return m;
  }

  function isDue(m, today) {
    if (!m || m.status === 'mastered' || !m.due_date) return false;
    return m.due_date <= today;
  }

  function dueMistakes(mistakes, today) {
    return mistakes.filter(function (m) { return isDue(m, today); })
      .sort(function (a, b) { return a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0; });
  }

  function updateMistakeFilter(list, f) {
    f = f || {};
    return list.filter(function (m) {
      if (f.subject && f.subject !== '全部' && m.subject !== f.subject) return false;
      if (f.status && f.status !== '全部' && m.status !== f.status) return false;
      if (f.reason && f.reason !== '全部' && m.error_reason !== f.reason) return false;
      if (f.kp && (m.knowledge_point || '').indexOf(f.kp) === -1 && (m.question_text || '').indexOf(f.kp) === -1) return false;
      return true;
    }).sort(function (a, b) {
      var d = (b.created_date || '').localeCompare(a.created_date || '');
      if (d !== 0) return d;
      return (a.created_at || '') < (b.created_at || '') ? 1 : (a.created_at || '') > (b.created_at || '') ? -1 : 0;
    });
  }

  // 复习结果应用：返回新错题对象 + review 记录
  function applyReview(m, isCorrect, today, note) {
    var t = today || todayStr();
    var next = Object.assign({}, m);
    next.review_count = (m.review_count || 0) + 1;
    next.last_review_date = t;
    if (isCorrect) {
      next.correct_count = (m.correct_count || 0) + 1;
      next.streak = (m.streak || 0) + 1;
      if (next.streak >= MASTER_STREAK) {
        next.status = 'mastered';
        next.due_date = null;
      } else {
        next.status = 'review';
        var idx = Math.min(next.streak - 1, INTERVALS.length - 1);
        next.due_date = addDays(t, INTERVALS[idx]);
      }
    } else {
      next.streak = 0;
      next.status = 'review';
      next.due_date = addDays(t, 1);
    }
    var review = {
      id: uid('r'),
      mistake_id: m.id,
      review_date: t,
      is_correct: !!isCorrect,
      note: (note || '').trim()
    };
    return { mistake: next, review: review };
  }

  // 手动改状态（比如“标记已掌握”/“重新加入复习”）
  function setMastered(m, mastered, today) {
    var t = today || todayStr();
    var next = Object.assign({}, m);
    if (mastered) {
      next.status = 'mastered';
      next.due_date = null;
    } else {
      next.status = 'review';
      next.streak = 0;
      next.due_date = addDays(t, 1);
    }
    return next;
  }

  // ---------- 统计 ----------
  function countBy(list, keyFn) {
    var out = {};
    list.forEach(function (m) {
      var k = keyFn(m) || '未填';
      out[k] = (out[k] || 0) + 1;
    });
    return out;
  }
  function sortCounts(obj) {
    return Object.keys(obj).map(function (k) { return { name: k, count: obj[k] }; })
      .sort(function (a, b) { return b.count - a.count; });
  }
  function stats(mistakes, today) {
    var t = today || todayStr();
    var total = mistakes.length;
    var mastered = mistakes.filter(function (m) { return m.status === 'mastered'; }).length;
    var due = dueMistakes(mistakes, t).length;
    return {
      total: total,
      mastered: mastered,
      due: due,
      newCount: mistakes.filter(function (m) { return m.status === 'new'; }).length,
      reviewing: mistakes.filter(function (m) { return m.status === 'review'; }).length,
      masteryRate: total ? Math.round(mastered / total * 100) : 0,
      bySubject: sortCounts(countBy(mistakes, function (m) { return m.subject; })),
      byReason: sortCounts(countBy(mistakes, function (m) { return m.error_reason; })),
      byKP: sortCounts(countBy(mistakes, function (m) { return m.knowledge_point; })).filter(function (x) { return x.name !== '未填'; }),
      subjectMastery: SUBJECTS.map(function (s) {
        var arr = mistakes.filter(function (m) { return m.subject === s; });
        var ms = arr.filter(function (m) { return m.status === 'mastered'; }).length;
        return { name: s, total: arr.length, mastered: ms, rate: arr.length ? Math.round(ms / arr.length * 100) : 0 };
      }).filter(function (x) { return x.total > 0; })
    };
  }

  // ---------- 错题卷 ----------
  function paperItems(mistakes, opts, today) {
    opts = opts || {};
    var list = mistakes.slice();
    if (opts.subject && opts.subject !== '全部') list = list.filter(function (m) { return m.subject === opts.subject; });
    if (opts.status && opts.status !== '全部') list = list.filter(function (m) { return m.status === opts.status; });
    if (opts.sinceDays && opts.sinceDays > 0) {
      var t = today || todayStr();
      var from = addDays(t, -opts.sinceDays);
      list = list.filter(function (m) { return (m.created_date || '') >= from; });
    }
    list.sort(function (a, b) {
      var s = (a.subject || '').localeCompare(b.subject || '');
      if (s !== 0) return s;
      var d = (a.created_date || '').localeCompare(b.created_date || '');
      if (d !== 0) return d;
      return (a.created_at || '') < (b.created_at || '') ? -1 : (a.created_at || '') > (b.created_at || '') ? 1 : 0;
    });
    if (opts.limit && opts.limit > 0) list = list.slice(0, opts.limit);
    return list;
  }

  // ---------- 图片压缩尺寸 ----------
  function fitSize(w, h, maxSide) {
    maxSide = maxSide || 1200;
    if (w <= maxSide && h <= maxSide) return { w: w, h: h };
    var r = Math.min(maxSide / w, maxSide / h);
    return { w: Math.round(w * r), h: Math.round(h * r) };
  }

  return {
    SUBJECTS: SUBJECTS,
    REASONS: REASONS,
    STATUS_LABEL: STATUS_LABEL,
    FORM_FIELDS: FORM_FIELDS,
    FORM_LABELS: FORM_LABELS,
    normalizeFormOrder: normalizeFormOrder,
    INTERVALS: INTERVALS,
    MASTER_STREAK: MASTER_STREAK,
    toDateStr: toDateStr,
    todayStr: todayStr,
    parseDateStr: parseDateStr,
    addDays: addDays,
    daysBetween: daysBetween,
    uid: uid,
    createMistake: createMistake,
    isDue: isDue,
    dueMistakes: dueMistakes,
    updateMistakeFilter: updateMistakeFilter,
    applyReview: applyReview,
    setMastered: setMastered,
    stats: stats,
    paperItems: paperItems,
    fitSize: fitSize
  };
});
