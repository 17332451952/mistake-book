/* 把 index.html + styles.css + core.js + app.js 内联成单文件 standalone.html（用于 htmlpreview 等只能托管单文件的环境） */
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..');
let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'styles.css'), 'utf8');
const core = fs.readFileSync(path.join(ROOT, 'core.js'), 'utf8');
const app = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');

html = html.replace(/\s*<link rel="manifest"[^>]*>/, '');
html = html.replace(/\s*<link rel="icon"[^>]*>/, '');
html = html.replace(/\s*<link rel="apple-touch-icon"[^>]*>/, '');
html = html.replace('<link rel="stylesheet" href="styles.css">', '<style>\n' + css + '\n</style>');
html = html.replace('<script src="core.js"></script>', '<script>\n' + core + '\n</script>');
html = html.replace('<script src="app.js"></script>', '<script>\n' + app + '\n</script>');
html = html.replace(/<script>\s*if \('serviceWorker' in navigator[\s\S]*?<\/script>/, '');
html = html.replace('<!DOCTYPE html>', '<!DOCTYPE html>\n<!-- 单文件版：CSS/JS 已内联，可放到任意静态托管；由 tools/build_standalone.cjs 生成 -->');
fs.writeFileSync(path.join(ROOT, 'standalone.html'), html);
console.log('wrote standalone.html', html.length, 'bytes');
