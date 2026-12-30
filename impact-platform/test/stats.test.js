// يقارن المحرك بقيم مرجعية محسوبة بمكتبتي SciPy و statsmodels
const test = require('node:test'), assert = require('node:assert');
const S = require('../src/stats.js'), A = require('../src/analysis.js'), ref = require('./reference.json');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6 * Math.max(1, Math.abs(b)), `${a} != ${b}`);
ref.forEach((r, i) => test('SciPy/statsmodels ' + i, () => {
  const p = S.paired(r.x1, r.y1), w = S.welch(r.y1, r.y2), a = S.ancova(r.x1, r.y1, r.x2, r.y2);
  [p.t, p.p].forEach((v, k) => near(v, r.paired[k]));
  [w.t, w.p, w.df].forEach((v, k) => near(v, r.welch[k]));
  [a.t, a.p, a.diff, a.lo, a.hi, a.slopesP].forEach((v, k) => near(v, r.ancova[k]));
}));
const rows = (a, b) => a.map((x, i) => ({ name: '', pre: x, post: b[i] }));
test('أرقام عربية وقيم ناقصة وخارج المدى', () => {
  const r = A.run({ type: 'test', design: 'prepost', max: '٢٠', rows: [...rows(['١٠', '١١٫٥', 9, 12], ['١٥', 14, 13, 18]), { name: 'غائب', pre: 5, post: '' }, { name: 'خطأ', pre: 5, post: 25 }, { name: '', pre: '', post: '' }] });
  assert.equal(r.exp.post.n, 4); assert.deepEqual(r.excluded, { missing: 1, invalid: 1 }); near(r.exp.pre.mean, 10.625);
});
test('حالات بلا نتيجة', () => {
  assert.equal(A.run({ type: 'test', design: 'prepost', max: 20, rows: rows([1, 2], [3, 4]) }).ok, false);
  assert.equal(A.run({ type: 'test', design: 'prepost', max: 20, rows: rows([5, 5, 5], [9, 9, 9]) }).ok, false);
  for (const type of ['test', 'observation', 'interview', 'survey']) assert.equal(A.run({ type, design: 'control', max: 10 }).ok, false);
});
test('التراجع والنتيجة غير الدالة لا يوصفان بالتحسن', () => {
  const lo = [10, 12, 9, 14, 11, 13], hi = [16, 17, 15, 19, 18, 17];
  assert.equal(A.run({ type: 'test', design: 'prepost', max: 20, rows: rows(hi, lo) }).verdict, 'neg');
  assert.equal(A.run({ type: 'test', design: 'prepost', max: 20, rows: rows(lo, [11, 11, 10, 13, 12, 12.5]) }).verdict, 'none');
});
test('نسبة بلاك', () => { near(S.blake(8, 16, 20), 8 / 12 + 8 / 20); assert.equal(S.blake(20, 20, 20), null); });
