// يشغّل Code.gs مع محاكاة لخدمات Google المستخدمة
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
function backend(code = 'رمز-المدرسة') {
  let g = null; const cache = {};
  const sh = { getDataRange: () => ({ getValues: () => { const w = Math.max(...g.map(r => r.length)); return g.map(r => Array.from({ length: w }, (_, i) => r[i] ?? '')); } }), getLastRow: () => g.length, getLastColumn: () => Math.max(...g.map(r => r.length)), getMaxColumns: () => 26, insertColumnsAfter() { }, setFrozenRows() { },
    getRange: (r, c) => ({ setValue: v => { g[r - 1][c - 1] = v; }, setValues: a => { const row = g[r - 1] ||= []; a[0].forEach((v, i) => { assert.ok(String(v).length <= 50000); assert.ok(!/^=/.test(v), 'formula'); row[c - 1 + i] = typeof v === 'string' ? v.replace(/^'/, '') : v; }); } }) };
  const ctx = vm.createContext({ console, JSON, SpreadsheetApp: { flush() { }, getActiveSpreadsheet: () => ({ getSheetByName: () => g && sh, insertSheet: () => (g = [], sh) }) }, CacheService: { getScriptCache: () => ({ get: k => cache[k] ?? null, put: (k, v) => { cache[k] = v; } }) }, LockService: { getScriptLock: () => ({ waitLock() { }, releaseLock() { } }) }, Utilities: { formatDate: () => '2026-01-01 00:00' }, ContentService: { MimeType: { JSON: 1 }, createTextOutput: s => ({ setMimeType: () => s }) } });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '../google-sheet/Code.gs'), 'utf8').replace("SCHOOL_CODE = 'ضع-الرمز-هنا'", `SCHOOL_CODE = '${code}'`), ctx);
  return body => JSON.parse(ctx.doPost({ postData: { contents: body } }));
}
module.exports = backend;
if (require.main === module || process.env.NODE_TEST_CONTEXT) test('جدول Google: الرمز والحفظ والتعارض والحذف', () => {
  const b = backend(), call = (o, code = 'رمز-المدرسة') => b(JSON.stringify({ code, ...o }));
  assert.equal(backend('ضع-الرمز-هنا')(JSON.stringify({ code: 'ضع-الرمز-هنا', action: 'list' })).status, 503);
  assert.equal(call({ action: 'list' }, 'x').status, 401);
  assert.deepEqual(call({ action: 'list' }).data, []);
  const big = '=1+1 "' + 'س'.repeat(130000);
  assert.equal(call({ action: 'save', id: 'a', item: { title: '=IMPORTXML(1)', summary: big, rev: 0 } }).data.rev, 1);
  assert.equal(call({ action: 'list' }).data[0].summary, big);
  assert.equal(call({ action: 'save', id: 'a', item: { title: 'x', rev: 0 } }).status, 409);
  assert.equal(call({ action: 'save', id: 'a', item: { title: 'قصير', rev: 1 } }).data.rev, 2);
  assert.equal(call({ action: 'list' }).data[0].title, 'قصير');
  call({ action: 'delete', id: 'a' }); assert.deepEqual(call({ action: 'list' }).data, []);
  for (let i = 0; i < 31; i++) call({ action: 'list' }, 'x');
  assert.equal(call({ action: 'list' }, 'x').status, 429); assert.equal(call({ action: 'list' }).status, 200);
});
