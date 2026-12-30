// قاعدة بيانات منصة قياس أثر المبادرات — تُلصق في: ملحقات > Apps Script داخل جدول Google
// ١) غيّر الرمز التالي (8 أحرف أو أكثر). لا ترسله إلا لمعلمي المدرسة، ولا تضعه في GitHub.
const SCHOOL_CODE = 'ضع-الرمز-هنا';

const HEAD = ['المعرّف', 'المبادرة', 'التخصص', 'المنفذون', 'آخر تحديث', 'الإصدار', 'الحالة', 'البيانات (لا تعدّلها)'];
const CHUNK = 40000; // حد الخلية في جداول Google خمسون ألف حرف

function doGet() { return reply(200, { app: 'impact' }); }
function doPost(e) {
  try {
    const q = JSON.parse(e.postData.contents);
    const cache = CacheService.getScriptCache();
    if (SCHOOL_CODE === 'ضع-الرمز-هنا' || SCHOOL_CODE.length < 8) return reply(503);
    if (q.code !== SCHOOL_CODE) {
      const n = Number(cache.get('fails') || 0);
      if (n >= 30) return reply(429);
      if (q.code) cache.put('fails', String(n + 1), 60);
      return reply(401);
    }
    const lock = LockService.getScriptLock();
    lock.waitLock(20000);
    try { return handle(q); } finally { SpreadsheetApp.flush(); lock.releaseLock(); }
  } catch (err) { console.error(err); return reply(500); }
}
function handle(q) {
  const sh = sheet(), rows = sh.getDataRange().getValues().slice(1);
  if (q.action === 'list') return reply(200, rows.filter(r => r[0] && r[6] !== 'محذوفة').map(parse));
  if (!/^[\w-]{1,64}$/.test(q.id || '')) return reply(400);
  const at = rows.findIndex(r => String(r[0]) === q.id && r[6] !== 'محذوفة');
  if (q.action === 'delete') { // يبقى الصف في الجدول ويمكن استرجاعه بمسح خانة الحالة
    if (at >= 0) sh.getRange(at + 2, 7).setValue('محذوفة');
    return reply(200, {});
  }
  if (q.action !== 'save') return reply(400);
  const o = q.item;
  if (!o || typeof o !== 'object' || typeof o.title !== 'string' || !o.title.trim()) return reply(400);
  const rev = at >= 0 ? Number(rows[at][5]) : 0;
  if (at >= 0 && rev !== o.rev) return reply(409);
  o.id = q.id; o.rev = rev + 1; o.updatedAt = Date.now();
  const json = JSON.stringify(o);
  if (json.length > 2000000) return reply(413);
  const row = [o.id, o.title, o.specialty, o.owner, Utilities.formatDate(new Date(), 'Asia/Muscat', 'yyyy-MM-dd HH:mm'), o.rev, ''];
  for (let i = 0; i < json.length; i += CHUNK) row.push(json.slice(i, i + CHUNK));
  while (row.length < sh.getLastColumn()) row.push('');
  if (row.length > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), row.length - sh.getMaxColumns());
  // الفاصلة العليا تجعل Google يعامل القيمة نصًا، فلا تُنفَّذ أي معادلة مكتوبة في الحقول
  sh.getRange(at >= 0 ? at + 2 : sh.getLastRow() + 1, 1, 1, row.length).setValues([row.map(v => v === '' || v == null ? '' : "'" + v)]);
  return reply(200, o);
}
function parse(r) { return JSON.parse(r.slice(7).join('')); }
function sheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('المبادرات');
  if (!sh) { sh = ss.insertSheet('المبادرات'); sh.getRange(1, 1, 1, HEAD.length).setValues([HEAD]); sh.setFrozenRows(1); }
  return sh;
}
function reply(status, data) { return ContentService.createTextOutput(JSON.stringify({ status: status, data: data })).setMimeType(ContentService.MimeType.JSON); }
