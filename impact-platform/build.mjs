// يجمع كل الملفات في صفحة واحدة تعمل دون إنترنت: dist/index.html
import { readFileSync as r, writeFileSync } from 'node:fs';
const at = p => new URL('./src/' + p, import.meta.url), b64 = p => r(at(p)).toString('base64');
const AR = 'U+0600-06FF,U+0750-077F,U+200C-200F,U+FB50-FDFF,U+FE70-FEFF', LA = 'U+0000-00FF,U+2010-2027,U+2030-205F,U+2190-2193,U+2212';
const face = (fam, file, w, range) => `@font-face{font-family:'${fam}';font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${b64('fonts/' + file)}) format('woff2');unicode-range:${range}}`;
const fonts = [['arabic', AR], ['latin', LA]].flatMap(([s, u]) => [400, 600].map(w => face('Plex Ar', `ibm-plex-sans-arabic-${s}-${w}-normal.woff2`, w, u)).concat(face('Alexandria', `alexandria-${s}-wght-normal.woff2`, '100 900', u))).join('');
const js = ['config', 'stats', 'analysis', 'charts', 'examples', 'import', 'app'].map(f => r(at(f + '.js'), 'utf8')).join('\n');
const out = r(at('index.html'), 'utf8')
  .replace('/*FONTS*/', () => fonts).replace('/*CSS*/', () => r(at('style.css'), 'utf8')).replace('/*JS*/', () => js)
  .replace(/\{\{(\w+)\}\}/g, (_, n) => `data:image/png;base64,${b64(`assets/${n}.png`)}`);
for (const p of ['./dist/index.html', '../docs/index.html']) writeFileSync(new URL(p, import.meta.url), out); // docs لاستضافة GitHub Pages
console.log('dist/index.html', Math.round(out.length / 1024) + ' KB');
