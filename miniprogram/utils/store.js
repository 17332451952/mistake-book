/* 本地数据存储：数据存 wx storage（mbook_v1），图片存小程序本地文件（wxfile 路径） */
const MB = require('./core.js');

const KEY = 'mbook_v1';
let db = null;

function blank() {
  return {
    child: { id: 'child_1', name: '', grade: '一年级' },
    mistakes: [],
    reviews: [],
    knowledge_points: [],
    reasons: MB.REASONS.slice()
  };
}

function load() {
  if (db) return db;
  try {
    const d = wx.getStorageSync(KEY);
    if (d && typeof d === 'object' && Array.isArray(d.mistakes)) {
      d.child = d.child || { id: 'child_1', name: '', grade: '一年级' };
      d.reviews = d.reviews || [];
      d.knowledge_points = d.knowledge_points || [];
      d.reasons = Array.isArray(d.reasons) ? d.reasons : MB.REASONS.slice();
      db = d;
      return db;
    }
  } catch (e) { /* 损坏就重建 */ }
  db = blank();
  return db;
}

function save() {
  try {
    wx.setStorageSync(KEY, db);
    return true;
  } catch (e) {
    wx.showToast({ title: '保存失败：手机存储空间不足', icon: 'none' });
    return false;
  }
}

function findMistake(id) {
  const list = load().mistakes;
  for (let i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
  return null;
}

/* 把临时图片压缩后存进小程序本地（持久路径 wxfile://...），返回保存后的路径 */
function saveImage(tempFilePath) {
  return new Promise((resolve, reject) => {
    const fs = wx.getFileSystemManager();
    const persist = (file) => {
      fs.saveFile({
        tempFilePath: file,
        success: (r) => resolve(r.savedFilePath),
        fail: (err) => reject(err)
      });
    };
    wx.compressImage({
      src: tempFilePath,
      quality: 70,
      success: (r) => persist(r.tempFilePath),
      fail: () => persist(tempFilePath)
    });
  });
}

function deleteImage(path) {
  if (!path) return;
  try {
    wx.getFileSystemManager().unlink({ filePath: path, fail: () => {} });
  } catch (e) { /* 忽略 */ }
}

/* 记录一次复习：更新错题并写入复习记录，返回 {mistake, review} */
function recordReview(id, isCorrect, note) {
  const m = findMistake(id);
  if (!m) return null;
  const res = MB.applyReview(m, isCorrect, MB.todayStr(), note || '');
  Object.assign(m, res.mistake);
  load().reviews.push(res.review);
  save();
  return res;
}

/* 删除错题（连同图片和复习记录） */
function removeMistake(id) {
  const d = load();
  const m = findMistake(id);
  if (m && m.image_id) deleteImage(m.image_id);
  d.mistakes = d.mistakes.filter(x => x.id !== id);
  d.reviews = d.reviews.filter(r => r.mistake_id !== id);
  save();
}

/* 错因筛选选项：自定义错因 + 历史错题里出现过的错因 */
function reasonOptions() {
  const d = load();
  const set = d.reasons.slice();
  d.mistakes.forEach(m => {
    if (m.error_reason && set.indexOf(m.error_reason) < 0) set.push(m.error_reason);
  });
  return set;
}

/* 下次复习日期（还没到期的最近一天） */
function nextDueDate() {
  const d = load();
  const today = MB.todayStr();
  const ds = d.mistakes
    .filter(m => m.status !== 'mastered' && m.due_date && m.due_date > today)
    .map(m => m.due_date).sort();
  return ds[0] || '';
}

module.exports = {
  load, save, findMistake, saveImage, deleteImage, recordReview, removeMistake, reasonOptions, nextDueDate,
  reset() { db = null; }
};
