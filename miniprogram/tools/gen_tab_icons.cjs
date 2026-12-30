/* 生成小程序 tabBar 图标（81x81 PNG，普通=灰，选中=橙）：node tools/gen_tab_icons.cjs */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

function inSeg(x, y, x1, y1, x2, y2, w) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  const px = x1 + t * dx, py = y1 + t * dy;
  const r = w / 2;
  return (x - px) * (x - px) + (y - py) * (y - py) <= r * r;
}
function inRing(x, y, cx, cy, r, w) {
  const d = Math.hypot(x - cx, y - cy);
  return Math.abs(d - r) <= w / 2;
}
function inRect(x, y, x0, y0, x1, y1) { return x >= x0 && x <= x1 && y >= y0 && y <= y1; }

// 每个图标：在 512 坐标系里给出「是否命中」的判定，线宽 40~44
const ICONS = {
  home: (x, y) =>
    inSeg(x, y, 96, 256, 256, 96, 44) || inSeg(x, y, 256, 96, 416, 256, 44) ||
    inSeg(x, y, 152, 250, 152, 432, 40) || inSeg(x, y, 152, 432, 360, 432, 40) ||
    inSeg(x, y, 360, 432, 360, 250, 40) ||
    inSeg(x, y, 232, 432, 232, 336, 36) || inSeg(x, y, 232, 336, 288, 336, 36) || inSeg(x, y, 288, 336, 288, 432, 36),
  book: (x, y) =>
    inSeg(x, y, 120, 96, 392, 96, 40) || inSeg(x, y, 392, 96, 392, 432, 40) ||
    inSeg(x, y, 392, 432, 120, 432, 40) || inSeg(x, y, 120, 432, 120, 96, 40) ||
    inSeg(x, y, 196, 200, 320, 200, 36) || inSeg(x, y, 196, 280, 320, 280, 36),
  review: (x, y) =>
    inRing(x, y, 256, 256, 164, 40) ||
    inSeg(x, y, 196, 262, 238, 304, 44) || inSeg(x, y, 238, 304, 324, 210, 44),
  stats: (x, y) =>
    inSeg(x, y, 112, 432, 400, 432, 40) ||
    inSeg(x, y, 160, 420, 160, 280, 44) || inSeg(x, y, 256, 420, 256, 140, 44) || inSeg(x, y, 352, 420, 352, 224, 44)
};

function makeIcon(name, color) {
  const size = Number(process.argv[2] || 81), ss = 3;
  const out = Buffer.alloc(size * size * 4);
  const fn = ICONS[name];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hit = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const px = (x + (sx + 0.5) / ss) / size * 512;
        const py = (y + (sy + 0.5) / ss) / size * 512;
        if (fn(px, py)) hit++;
      }
      const a = Math.round(hit / (ss * ss) * 255);
      const i = (y * size + x) * 4;
      if (a === 0) { out[i] = 0; out[i + 1] = 0; out[i + 2] = 0; } else { out[i] = color[0]; out[i + 1] = color[1]; out[i + 2] = color[2]; }
      out[i + 3] = a;
    }
  }
  return encodePNG(size, size, out);
}

const dir = process.argv[3] || path.join(__dirname, '..', 'images');
fs.mkdirSync(dir, { recursive: true });
const GRAY = [111, 118, 132], ORANGE = [217, 99, 42];
for (const name of Object.keys(ICONS)) {
  fs.writeFileSync(path.join(dir, 'tab-' + name + '.png'), makeIcon(name, GRAY));
  fs.writeFileSync(path.join(dir, 'tab-' + name + '-on.png'), makeIcon(name, ORANGE));
  console.log('wrote images/tab-' + name + '.png / -on.png');
}
