/* 生成 PWA 图标 PNG（纯 Node，无依赖）：node tools/gen_icons.cjs */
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
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

function inRoundRect(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false;
  const cx = Math.min(Math.max(x, x0 + r), x1 - r);
  const cy = Math.min(Math.max(y, y0 + r), y1 - r);
  const dx = x - cx, dy = y - cy;
  return dx * dx + dy * dy <= r * r;
}
function inCircle(x, y, cx, cy, r) { const dx = x - cx, dy = y - cy; return dx * dx + dy * dy <= r * r; }
function inSeg(x, y, x1, y1, x2, y2, w) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)));
  const px = x1 + t * dx, py = y1 + t * dy;
  return (x - px) * (x - px) + (y - py) * (y - py) <= (w / 2) * (w / 2);
}

const BG = [217, 99, 42], WHITE = [255, 255, 255], LINE = [242, 196, 171], GREEN = [30, 158, 106];

function colorAt(x, y) { // x,y in 512 space
  if (!inRoundRect(x, y, 0, 0, 512, 512, 104)) return [0, 0, 0, 0];
  if (inCircle(x, y, 360, 360, 62)) {
    if (inSeg(x, y, 330, 362, 352, 384, 26) || inSeg(x, y, 352, 384, 390, 340, 26)) return [...WHITE, 255];
    return [...GREEN, 255];
  }
  if (inRoundRect(x, y, 110, 100, 402, 412, 36)) {
    if (inRoundRect(x, y, 148, 176, 354, 202, 13)) return [...LINE, 255];
    if (inRoundRect(x, y, 148, 232, 318, 258, 13)) return [...LINE, 255];
    if (inRoundRect(x, y, 148, 288, 250, 314, 13)) return [...LINE, 255];
    return [...WHITE, 255];
  }
  return [...BG, 255];
}

function makeIcon(size) {
  const ss = 3, out = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) for (let sx = 0; sx < ss; sx++) {
        const px = (x + (sx + 0.5) / ss) / size * 512;
        const py = (y + (sy + 0.5) / ss) / size * 512;
        const c = colorAt(px, py);
        r += c[0]; g += c[1]; b += c[2]; a += c[3];
      }
      const n = ss * ss, i = (y * size + x) * 4;
      out[i] = Math.round(r / n); out[i + 1] = Math.round(g / n); out[i + 2] = Math.round(b / n); out[i + 3] = Math.round(a / n);
    }
  }
  return encodePNG(size, size, out);
}

const dir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(dir, { recursive: true });
for (const s of [192, 512]) {
  fs.writeFileSync(path.join(dir, 'icon-' + s + '.png'), makeIcon(s));
  console.log('wrote icons/icon-' + s + '.png');
}
