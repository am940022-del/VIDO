'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const os = require('os');
const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'att-'));
process.env.DATA_DIR = tmp;
process.env.OWNER_RATE_LIMIT = '100';
process.env.AUTH_RATE_LIMIT = '1000';
// خادم واتساب وهمي للاختبار (بدل graph.facebook.com)
const http = require('http');
const waSent = [];
let waFail = null;
const waServer = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const j = JSON.parse(body || '{}');
    if (waFail) { res.writeHead(400, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { code: waFail, message: 'x' } })); }
    waSent.push({ path: req.url, auth: req.headers.authorization, to: j.to, template: j.template });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ messages: [{ id: 'wamid.' + waSent.length }] }));
  });
}).listen(0);
process.env.WA_API_BASE = `http://127.0.0.1:${waServer.address().port}`;
process.env.WA_SCHEDULER = 'off';
const app = require('../src/server');

let server, base;
before(async () => {
  server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { waServer.close(); server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

function client() {
  let cookie = '';
  return async (method, url, body, isForm) => {
    const headers = {};
    if (cookie) headers.cookie = cookie;
    let payload;
    if (isForm) payload = body;
    else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
    const res = await fetch(base + url, { method, headers, body: payload });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = res.headers.get('content-type') || '';
    const data = type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data };
  };
}

/** تسجيل مدرسة ثم تفعيلها (كما يفعل مالك المنصة) ثم الدخول */
async function register(c, body) {
  const r = await c('POST', '/api/register', body);
  if (r.status !== 200) return r;
  require('../src/db').prepare("UPDATE schools SET status = 'active' WHERE email = ?").run(body.email.toLowerCase());
  await c('POST', '/api/login', { email: body.email, password: body.password });
  return r;
}

async function studentsXlsx(rows) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('s');
  ws.addRow(['اسم الطالب', 'الصف', 'الشعبة']);
  rows.forEach((r) => ws.addRow(r));
  const fd = new FormData();
  fd.append('file', new Blob([await wb.xlsx.writeBuffer()]), 'students.xlsx');
  fd.append('mode', 'append');
  return fd;
}

test('دورة كاملة: تسجيل، رفع، رصد، إحصاء، تصدير، وعزل المدارس', async () => {
  const a = client();
  const b = client();

  assert.equal((await register(a, { schoolName: 'مدرسة أ', adminName: 'مدير أ', email: 'a@x.com', password: 'password1' })).status, 200);
  assert.equal((await register(b, { schoolName: 'مدرسة ب', adminName: 'مدير ب', email: 'b@x.com', password: 'password2' })).status, 200);
  assert.equal((await register(b, { schoolName: 'x', adminName: 'y', email: 'A@x.com', password: 'password3' })).status, 409);

  // رفع الطلاب
  const up = await a('POST', '/api/admin/students/upload', await studentsXlsx([
    ['أحمد علي', 'الأول', '1'], ['سعيد محمد', 'الأول', '1'], ['خالد عمر', 'الأول', '2'], ['فهد ناصر', 'الثاني', '1'], ['أحمد علي', 'الأول', '1'],
  ]), true);
  assert.equal(up.status, 200);
  assert.deepEqual([up.data.added, up.data.skipped, up.data.sections], [4, 1, 3]);

  // رفع المعلمين بصيغة CSV
  const fd = new FormData();
  fd.append('file', new Blob(['﻿اسم المعلم,المادة\nأ. سالم,رياضيات\n']), 't.csv');
  const tu = await a('POST', '/api/admin/teachers/upload', fd, true);
  assert.equal(tu.status, 200, JSON.stringify(tu.data));
  assert.equal(tu.data.added, 1);

  const me = (await a('GET', '/api/admin/me')).data;
  const token = me.school.teacher_token;
  const t = client();
  const info = (await t('GET', `/api/t/${token}/info`)).data;
  assert.equal(info.school, 'مدرسة أ');
  assert.equal(info.periods.length, 7);
  assert.equal(info.sections.length, 3);

  const sec = info.sections.find((s) => s.grade === '1' && s.section === '1'); // «الأول» ← 1
  const list = (await t('GET', `/api/t/${token}/sections/${sec.id}/students?period=2`)).data;
  assert.equal(list.students.length, 2);

  const st = list.students[0];
  assert.equal((await t('PUT', `/api/t/${token}/mark`, { student_id: st.id, period: 2, type: 'late', teacher_id: info.teachers[0].id })).status, 200);
  assert.equal((await t('PUT', `/api/t/${token}/mark`, { student_id: st.id, period: 2, type: 'absent' })).status, 200); // تعديل
  assert.equal((await t('PUT', `/api/t/${token}/mark`, { student_id: list.students[1].id, period: 3, type: 'escape' })).status, 200);
  assert.equal((await t('PUT', `/api/t/${token}/mark`, { student_id: st.id, period: 99, type: 'late' })).status, 400);

  // رصد مجمّع في طلب واحد + إلغاء + رفض تاريخ قديم
  const batch = await t('POST', `/api/t/${token}/marks`, { teacher_id: info.teachers[0].id, items: [
    { student_id: st.id, period: 4, type: 'late' },
    { student_id: list.students[1].id, period: 4, type: 'absent' },
    { student_id: list.students[1].id, period: 4, type: null },
    { student_id: st.id, period: 5, type: 'late', date: '2000-01-01' },
  ] });
  assert.equal(batch.status, 200);
  assert.equal(batch.data.saved, 3);
  assert.equal(batch.data.results[3].reason, 'stale');

  // كشف الطالب لولي الأمر
  await a('PATCH', `/api/admin/students/${st.id}`, { guardian_phone: '0551234567' });
  const rep = (await a('GET', `/api/admin/student-reports?student_id=${st.id}`)).data;
  assert.equal(rep.students[0].totals.absent, 1);
  assert.equal(rep.students[0].totals.late, 1);
  assert.equal(rep.students[0].guardian_phone, '0551234567');
  assert.equal(rep.country_code, '966');
  const all = (await a('GET', '/api/admin/student-reports')).data;
  assert.equal(all.students.length, 2);
  const sx = await a('GET', `/api/admin/students/${st.id}/export.xlsx`);
  assert.equal(sx.status, 200);
  await t('POST', `/api/t/${token}/marks`, { items: [{ student_id: st.id, period: 4, type: null }] });

  const stats = (await a('GET', '/api/admin/stats')).data;
  assert.equal(stats.totals.total, 2);
  assert.equal(stats.totals.absent, 1);
  assert.equal(stats.totals.escape, 1);

  const xlsx = await a('GET', '/api/admin/export.xlsx');
  assert.equal(xlsx.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(xlsx.data);
  assert.equal(wb.worksheets[0].rowCount, 3);

  // ---- العزل ----
  const bInfo = (await b('GET', '/api/admin/me')).data;
  assert.equal(bInfo.counts.students, 0);
  assert.equal((await b('GET', '/api/admin/stats')).data.totals.total, 0);
  assert.equal((await b('GET', '/api/admin/students')).data.length, 0);
  // مدير ب لا يستطيع حذف طالب من مدرسة أ
  await b('DELETE', `/api/admin/students/${st.id}`);
  assert.equal((await a('GET', '/api/admin/students')).data.length, 4);
  // رابط مدرسة ب لا يصل لطلاب مدرسة أ
  const tb = bInfo.school.teacher_token;
  assert.equal((await t('GET', `/api/t/${tb}/sections/${sec.id}/students?period=1`)).status, 404);
  assert.equal((await t('PUT', `/api/t/${tb}/mark`, { student_id: st.id, period: 1, type: 'late' })).status, 404);
  // بدون تسجيل دخول
  assert.equal((await client()('GET', '/api/admin/students')).status, 401);
  assert.equal((await t('GET', '/api/t/invalid-token-123456789/info')).status, 404);

  assert.equal((await b('GET', `/api/admin/student-reports?student_id=${st.id}`)).data.students.length, 0);
  assert.equal((await b('GET', `/api/admin/students/${st.id}/export.xlsx`)).status, 404);
  assert.equal((await b('PATCH', `/api/admin/students/${st.id}`, { guardian_phone: '1' })).status, 404);
  assert.equal((await t('POST', `/api/t/${tb}/marks`, { items: [{ student_id: st.id, period: 1, type: 'late' }] })).data.saved, 0);

  // تغيير الرابط يوقف القديم
  await a('POST', '/api/admin/rotate-link');
  assert.equal((await t('GET', `/api/t/${token}/info`)).status, 404);

  // دخول خاطئ
  assert.equal((await client()('POST', '/api/login', { email: 'a@x.com', password: 'wrong-pass' })).status, 401);
  assert.equal((await client()('POST', '/api/login', { email: 'a@x.com', password: 'password1' })).status, 200);
});

test('الصفوف الرقمية: توحيد الأرقام، الترتيب الطبيعي، وعمود «11/1»', async () => {
  const a = client();
  await register(a, { schoolName: 'ج', adminName: 'م', email: 'c@x.com', password: 'password1' });
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('s');
  ws.addRow(['الاسم', 'الصف', 'الشعبة']);
  [['أ', '11', '1'], ['ب', '١١', '٢'], ['ج', 'الصف 11', 'الشعبة 10'], ['د', '9', '1'], ['هـ', '10', '1']].forEach((r) => ws.addRow(r));
  const fd = new FormData();
  fd.append('file', new Blob([await wb.xlsx.writeBuffer()]), 's.xlsx');
  const up = await a('POST', '/api/admin/students/upload', fd, true);
  assert.equal(up.data.sections, 5);
  const secs = (await a('GET', '/api/admin/sections')).data.map((s) => `${s.grade}/${s.section}`);
  assert.deepEqual(secs, ['9/1', '10/1', '11/1', '11/2', '11/10']);

  // عمود واحد «الصف/الشعبة»
  const fd2 = new FormData();
  fd2.append('file', new Blob(['الاسم,الصف\nو,12/3\nز,١٢-٤\n']), 's.csv');
  const up2 = await a('POST', '/api/admin/students/upload', fd2, true);
  assert.equal(up2.data.added, 2);
  const secs2 = (await a('GET', '/api/admin/sections')).data.map((s) => `${s.grade}/${s.section}`);
  assert.ok(secs2.includes('12/3') && secs2.includes('12/4'));
});

test('إدارة الطلاب: نقل، انقطاع، انتقال، مزامنة القائمة، ودمج الشعب', async () => {
  const a = client();
  await register(a, { schoolName: 'د', adminName: 'م', email: 'd@x.com', password: 'password1' });
  const csv = (text) => { const fd = new FormData(); fd.append('file', new Blob([text]), 's.csv'); return fd; };
  const up = (text, extra = {}) => { const fd = csv(text); for (const [k, v] of Object.entries(extra)) fd.append(k, v); return a('POST', '/api/admin/students/upload', fd, true); };

  await up('الاسم,الصف,الشعبة,رقم الطالب\nسعد,11,1,1\nفهد,11,1,2\nماجد,11,2,3\nنواف,11,2,4\n');
  const students = (await a('GET', '/api/admin/students')).data;
  const id = (n) => students.find((s) => s.name === n).id;
  const token = (await a('GET', '/api/admin/me')).data.school.teacher_token;
  const t = client();

  // نقل سعد إلى 11/2
  assert.equal((await a('PATCH', `/api/admin/students/${id('سعد')}`, { grade: '11', section: '2', note: 'طلب ولي الأمر' })).status, 200);
  // فهد منقطع
  await a('PATCH', `/api/admin/students/${id('فهد')}`, { status: 'withdrawn', note: 'انقطاع' });
  const secs = (await a('GET', '/api/admin/sections')).data;
  assert.deepEqual(secs.map((s) => [s.section, s.students, s.inactive]), [['1', 0, 1], ['2', 3, 0]]);

  // المعلم لا يرى المنقطع ولا يستطيع رصده
  const info = (await t('GET', `/api/t/${token}/info`)).data;
  assert.equal(info.sections.length, 1); // الشعبة 1 لم يعد فيها طلاب نشطون
  const r = await t('POST', `/api/t/${token}/marks`, { items: [{ student_id: id('فهد'), period: 1, type: 'absent' }] });
  assert.equal(r.data.saved, 0);

  const detail = (await a('GET', `/api/admin/students/${id('سعد')}`)).data;
  assert.equal(detail.events[0].kind, 'move');
  assert.equal(detail.events[0].from_text, 'الصف 11 / شعبة 1');

  // جماعي: ماجد ونواف منتقلان من المدرسة
  const bulk = await a('POST', '/api/admin/students/bulk', { ids: [id('ماجد'), id('نواف')], action: 'status', status: 'transferred' });
  assert.equal(bulk.data.changed, 2);
  const counts = (await a('GET', '/api/admin/students/counts')).data;
  assert.deepEqual(counts, { active: 1, withdrawn: 1, transferred: 2 });

  // مزامنة: سعد ينتقل إلى 12/1، ماجد يعود، طالب جديد، ونواف غير موجود
  const file = 'الاسم,الصف,الشعبة,رقم الطالب\nسعد,12,1,1\nماجد,11,2,3\nريان,12,1,9\nفهد,11,1,2\n';
  const prev = (await up(file, { mode: 'sync', dry_run: '1' })).data;
  assert.equal(prev.preview, true);
  assert.deepEqual([prev.summary.moved, prev.summary.reactivated, prev.summary.added, prev.summary.missing], [1, 2, 1, 0]);
  const ap = (await up(file, { mode: 'sync', missing_action: 'withdrawn' })).data;
  assert.equal(ap.applied, true);
  const after = (await a('GET', '/api/admin/students?status=all')).data;
  const by = (n) => after.find((s) => s.name === n);
  assert.equal(`${by('سعد').grade}/${by('سعد').section}`, '12/1');
  assert.equal(by('ماجد').status, 'active');
  assert.equal(by('فهد').status, 'active');
  assert.equal(by('نواف').status, 'transferred');
  assert.ok(by('ريان'));

  // مزامنة ثانية بدون ريان: يصبح منقطعاً
  const ap2 = (await up('الاسم,الصف,الشعبة\nسعد,12,1\nماجد,11,2\nفهد,11,1\n', { mode: 'sync', missing_action: 'withdrawn' })).data;
  assert.equal(ap2.summary.missing, 1);
  assert.equal((await a('GET', '/api/admin/students?status=withdrawn')).data[0].name, 'ريان');

  // دمج الشعب: إعادة تسمية 11/1 إلى 11/2 تدمجهما
  const s111 = (await a('GET', '/api/admin/sections')).data.find((s) => s.grade === '11' && s.section === '1');
  const m = await a('PATCH', `/api/admin/sections/${s111.id}`, { grade: '11', section: '2' });
  assert.equal(m.data.merged, true);
  assert.equal((await a('GET', '/api/admin/sections')).data.filter((s) => s.grade === '11').length, 1);
});

test('النموذج التجاري: طلب اشتراك، تفعيل المالك، الإيقاف، انتهاء الاشتراك، وكلمة المرور المؤقتة', async () => {
  const { createOwner } = require('../src/owner');
  const school = client();
  const owner = client();
  const t = client();

  // طلب اشتراك: لا دخول قبل التفعيل
  const reg = await school('POST', '/api/register', { schoolName: 'هـ', adminName: 'م', email: 'h@x.com', password: 'password1', contactPhone: '91234567' });
  assert.equal(reg.data.pending, true);
  const denied = await school('POST', '/api/login', { email: 'h@x.com', password: 'password1' });
  assert.equal(denied.status, 403);
  assert.equal(denied.data.code, 'pending');

  // المالك: كلمة مؤقتة يجب تغييرها أولاً
  const pass = createOwner('owner@x.com', 'المالك');
  assert.equal((await owner('POST', '/api/owner/login', { email: 'owner@x.com', password: pass })).data.must_change_password, true);
  assert.equal((await owner('GET', '/api/owner/schools')).status, 403);
  assert.equal((await owner('PUT', '/api/owner/password', { current: pass, next: 'short' })).status, 400);
  assert.equal((await owner('PUT', '/api/owner/password', { current: pass, next: 'a-strong-pass-123' })).status, 200);
  // التحقق بخطوتين إلزامي قبل الوصول للمدارس
  const totp = require('../src/totp');
  const need = await owner('GET', '/api/owner/schools');
  assert.equal(need.data.code, 'need_2fa_setup');
  const setup = (await owner('POST', '/api/owner/2fa/setup')).data;
  assert.ok(setup.qr_svg.startsWith('<svg'));
  const secret = setup.secret.replace(/ /g, '');
  assert.equal((await owner('POST', '/api/owner/2fa/enable', { code: '000000' })).status, 400);
  const now = Math.floor(Date.now() / 30000);
  const en = (await owner('POST', '/api/owner/2fa/enable', { code: totp.codeAt(secret, now) })).data;
  assert.equal(en.recovery_codes.length, 10);

  // دخول جديد: كلمة المرور وحدها لا تكفي
  const o2 = client();
  const l2 = (await o2('POST', '/api/owner/login', { email: 'owner@x.com', password: 'a-strong-pass-123' })).data;
  assert.equal(l2.need_2fa, true);
  assert.equal((await o2('GET', '/api/owner/schools')).status, 401);
  // نفس الرمز المستخدم في التفعيل مرفوض (منع إعادة الاستخدام)
  assert.equal((await o2('POST', '/api/owner/login/2fa', { code: totp.codeAt(secret, now) })).status, 400);
  // رمز الاسترداد يعمل مرة واحدة فقط
  assert.equal((await o2('POST', '/api/owner/login/2fa', { code: en.recovery_codes[0].toUpperCase() })).status, 200);
  assert.equal((await o2('GET', '/api/owner/schools')).status, 200);
  const o3 = client();
  await o3('POST', '/api/owner/login', { email: 'owner@x.com', password: 'a-strong-pass-123' });
  assert.equal((await o3('POST', '/api/owner/login/2fa', { code: en.recovery_codes[0] })).status, 400);
  // رمز التطبيق للخطوة التالية يعمل
  assert.equal((await o3('POST', '/api/owner/login/2fa', { code: totp.codeAt(secret, now + 1) })).status, 200);
  assert.equal((await o3('GET', '/api/owner/me')).data.recovery_left, 9);
  // 5 محاولات خاطئة تُنهي جلسة الانتظار
  const o4 = client();
  await o4('POST', '/api/owner/login', { email: 'owner@x.com', password: 'a-strong-pass-123' });
  for (let i = 0; i < 4; i++) assert.equal((await o4('POST', '/api/owner/login/2fa', { code: '111111' })).status, 400);
  assert.equal((await o4('POST', '/api/owner/login/2fa', { code: '111111' })).status, 401);
  assert.equal((await o4('POST', '/api/owner/login/2fa', { code: totp.codeAt(secret, now + 1) })).status, 401);
  // إعادة التعيين من الخادم عند فقدان الجوال
  require('../src/owner').resetOwner2fa('owner@x.com');
  assert.equal((await o3('GET', '/api/owner/me')).status, 401);
  const o5 = client();
  assert.equal((await o5('POST', '/api/owner/login', { email: 'owner@x.com', password: 'a-strong-pass-123' })).data.need_2fa, false);
  assert.equal((await o5('GET', '/api/owner/schools')).data.code, 'need_2fa_setup');
  // نكمل الاختبار بجلسة o2 (أُغلقت بإعادة التعيين) — نعيد الإعداد بجلسة o5
  const setup2 = (await o5('POST', '/api/owner/2fa/setup')).data;
  await o5('POST', '/api/owner/2fa/enable', { code: totp.codeAt(setup2.secret.replace(/ /g, ''), now) });
  const ownerSession = o5;
  assert.equal((await client()('GET', '/api/owner/schools')).status, 401);
  // مدير مدرسة لا يصل للوحة المالك
  assert.equal((await school('GET', '/api/owner/schools')).status, 401);

  const list = (await ownerSession('GET', '/api/owner/schools')).data;
  const sc = list.schools.find((x) => x.email === 'h@x.com');
  assert.equal(sc.status, 'pending');
  assert.ok(list.summary.pending >= 1);

  // تفعيل لمدة سنة
  await ownerSession('PATCH', `/api/owner/schools/${sc.id}`, { status: 'active', extend_months: 12 });
  assert.equal((await school('POST', '/api/login', { email: 'h@x.com', password: 'password1' })).status, 200);
  const me = (await school('GET', '/api/admin/me')).data;
  assert.ok(me.subscription.days_left >= 360);
  const token = me.school.teacher_token;
  assert.equal((await t('GET', `/api/t/${token}/info`)).status, 200);

  // إيقاف: المدير والمعلمون يُمنعون
  await ownerSession('PATCH', `/api/owner/schools/${sc.id}`, { status: 'suspended' });
  assert.equal((await school('GET', '/api/admin/me')).status, 403);
  assert.equal((await t('GET', `/api/t/${token}/info`)).status, 403);

  // انتهاء الاشتراك
  await ownerSession('PATCH', `/api/owner/schools/${sc.id}`, { status: 'active', subscription_end: '2020-01-01' });
  const exp = await school('GET', '/api/admin/me');
  assert.equal(exp.status, 403);
  assert.equal(exp.data.code, 'expired');
  // التمديد من اليوم عند الانتهاء
  await ownerSession('PATCH', `/api/owner/schools/${sc.id}`, { extend_months: 1 });
  assert.equal((await school('GET', '/api/admin/me')).status, 200);

  // المالك ينشئ مدرسة بكلمة مؤقتة: المدير يجب أن يغيّرها
  const created = (await ownerSession('POST', '/api/owner/schools', { name: 'و', admin_name: 'م', email: 'w@x.com', contact_phone: '9', plan: 'سنوية', extend_months: 12 })).data;
  const w = client();
  assert.equal((await w('POST', '/api/login', { email: 'w@x.com', password: created.temp_password })).status, 200);
  assert.equal((await w('GET', '/api/admin/me')).data.school.must_change_password, 1);
  assert.equal((await w('GET', '/api/admin/students')).status, 403);
  await w('PUT', '/api/admin/password', { current: created.temp_password, next: 'newpass123' });
  assert.equal((await w('GET', '/api/admin/students')).status, 200);

  // إعادة تعيين كلمة المرور تُنهي الجلسات
  const rs = (await ownerSession('POST', `/api/owner/schools/${created.id}/reset-password`)).data;
  assert.equal((await w('GET', '/api/admin/me')).status, 401);
  assert.ok(rs.temp_password.length >= 10);

  // الحذف يتطلب الاسم
  assert.equal((await ownerSession('DELETE', `/api/owner/schools/${created.id}`, { confirm_name: 'خطأ' })).status, 400);
  assert.equal((await ownerSession('DELETE', `/api/owner/schools/${created.id}`, { confirm_name: 'و' })).status, 200);
});

test('ملفات الوزارة (.xls) واللصق اليدوي', async () => {
  const xl = require('../src/excel');
  // الصف من العنوان، والأرقام بالكلمات
  assert.equal(xl.normGrade('الثاني عشر'), '12');
  assert.equal(xl.normGrade('الصف الحادي عشر'), '11');
  assert.equal(xl.normGrade('الأول المتوسط'), 'الأول المتوسط');
  assert.equal(xl.gradeFromTitle([['بيانات الطالب الأساسية  للصف الثاني عشر']], 1), '12');
  assert.equal(xl.gradeFromTitle([['قائمة طلاب الصف 9']], 1), '9');

  // جدول HTML باسم .xls (تصدير شائع من الأنظمة) بنفس شكل ملف الوزارة
  const html = '<html><body><p>بيانات الطالب الأساسية للصف العاشر</p><table>' +
    '<tr><td>الشعبة</td><td>الرقم المدرسي</td><td>اسم الطالب</td><td>م</td></tr>' +
    '<tr><td>3</td><td>012345678901</td><td>سالم بن علي</td><td>1</td></tr>' +
    '<tr><td>3</td><td>012345678902</td><td>ماجد بن خالد</td><td>2</td></tr></table></body></html>';
  const rows = await xl.parseStudents(Buffer.from(html), 'r.xls');
  assert.deepEqual(rows.map((r) => [r.grade, r.section, r.student_no]), [['10', '3', '012345678901'], ['10', '3', '012345678902']]);

  // عدة ملفات في رفع واحد + الصف من النموذج إن لم يكن في الملف
  const a = client();
  await register(a, { schoolName: 'ز', adminName: 'م', email: 'z@x.com', password: 'password1' });
  const fd = new FormData();
  fd.append('file', new Blob([html]), 'grade10.xls');
  fd.append('file', new Blob(['الاسم,الشعبة\nفهد,1\n']), 'g9.csv');
  fd.append('grade', '9');
  const up = (await a('POST', '/api/admin/students/upload', fd, true)).data;
  assert.equal(up.added, 3);
  assert.equal(up.files.length, 2);
  const secs = (await a('GET', '/api/admin/sections')).data.map((s) => `${s.grade}/${s.section}`);
  assert.deepEqual(secs, ['9/1', '10/3']);

  // لصق الأسماء (من Excel: تسلسل + رقم + اسم)
  const p = (await a('POST', '/api/admin/students/paste', { grade: '11', section: '2', names: '1\t650620150082\tأحمد بن سعيد\nخالد بن عمر\n\nخالد بن عمر' })).data;
  assert.deepEqual([p.added, p.skipped], [2, 1]);
  const st = (await a('GET', '/api/admin/students?q=' + encodeURIComponent('أحمد بن سعيد'))).data[0];
  assert.equal(st.student_no, '650620150082');
  assert.equal(`${st.grade}/${st.section}`, '11/2');
});

test('تحديث القائمة بملف شعبة واحدة لا يمس الشعب الأخرى', async () => {
  const a = client();
  await register(a, { schoolName: 'ح', adminName: 'م', email: 'scope@x.com', password: 'password1' });
  const up = (text, extra = {}) => { const fd = new FormData(); fd.append('file', new Blob([text]), 's.csv'); for (const [k, v] of Object.entries(extra)) fd.append(k, v); return a('POST', '/api/admin/students/upload', fd, true); };
  await up('الاسم,الصف,الشعبة\nأ,12,1\nب,12,1\nج,12,2\nد,12,2\n');
  // ملف الشعبة 1 فقط بعد خروج «ب»
  const p = (await up('الاسم,الصف,الشعبة\nأ,12,1\n', { mode: 'sync', dry_run: '1' })).data;
  assert.equal(p.summary.missing, 1);        // «ب» فقط، وليس طلاب الشعبة 2
  assert.equal(p.missing[0].name, 'ب');
  const all = (await up('الاسم,الصف,الشعبة\nأ,12,1\n', { mode: 'sync', dry_run: '1', scope: 'all' })).data;
  assert.equal(all.summary.missing, 3);
});

test('المعلمون: ملف موظفي الوزارة، الإدخال الجماعي، وتعيين المادة', async () => {
  const xl = require('../src/excel');
  assert.equal(xl.subjectFromJob('معلم مادة رياضيات'), 'رياضيات');
  assert.equal(xl.subjectFromJob('معلم أول مادة لغة عربية'), 'لغة عربية');
  assert.equal(xl.subjectFromJob('معلم اول مادة  لغة انجليزية'), 'لغة إنجليزية');
  assert.equal(xl.subjectFromJob('معلم مادة آحياء'), 'أحياء');
  assert.equal(xl.subjectFromJob('حارس'), null);

  // ملف موظفين بعناوين متعددة الأسطر (كما في تقرير الوزارة)
  const html = '<p>بيانات موظفي المدرسة</p><table>' +
    '<tr><td>الهاتف</td><td></td><td>الوظيفة</td><td>الإسم (رباعيا)</td></tr>' +
    '<tr><td></td><td>الوظيفة</td><td>الحالية</td><td></td></tr>' +
    '<tr><td>95062400</td><td></td><td>معلم مادة رياضة مدرسية</td><td>أحمد بن مبارك بن سالم العجمي</td></tr>' +
    '<tr><td>72062224</td><td></td><td>معلم أول مادة رياضيات</td><td>أحمد بن محمد بن راشد القنوبي</td></tr>' +
    '<tr><td>99760119</td><td></td><td>معلم مادة لغة إنجليزية</td><td>روى جورجي</td></tr>' +
    '<tr><td>91111111</td><td></td><td>حارس</td><td>سالم بن علي بن حمد البلوشي</td></tr></table>';
  const staff = await xl.parseTeachers(Buffer.from(html), 'staff.xls');
  assert.deepEqual(staff.map((t) => [t.name, t.subject, t.is_teacher]), [
    ['أحمد بن مبارك بن سالم العجمي', 'رياضة مدرسية', true],
    ['أحمد بن محمد بن راشد القنوبي', 'رياضيات', true],
    ['روى جورجي', 'لغة إنجليزية', true],
    ['سالم بن علي بن حمد البلوشي', null, false],
  ]);

  const a = client();
  await register(a, { schoolName: 'ط', adminName: 'م', email: 'tch@x.com', password: 'password1' });
  const fd = () => { const f = new FormData(); f.append('file', new Blob([html]), 'staff.xls'); return f; };
  const prev = (await a('POST', '/api/admin/teachers/upload', (() => { const f = fd(); f.append('dry_run', '1'); return f; })(), true)).data;
  assert.deepEqual([prev.summary.importing, prev.summary.others], [3, 1]);
  assert.equal((await a('GET', '/api/admin/teachers')).data.length, 0); // المعاينة لا تحفظ
  const up = (await a('POST', '/api/admin/teachers/upload', fd(), true)).data;
  assert.equal(up.added, 3);
  const again = (await a('POST', '/api/admin/teachers/upload', fd(), true)).data;
  assert.deepEqual([again.added, again.updated], [0, 3]);

  // لصق: مادة واحدة للجميع، أو مادة بجانب الاسم
  const p = (await a('POST', '/api/admin/teachers/paste', { subject: 'كيمياء', names: 'خالد بن سعيد\nماجد بن علي، فيزياء\nروى جورجي' })).data;
  assert.deepEqual([p.added, p.updated], [2, 1]);
  const list = (await a('GET', '/api/admin/teachers')).data;
  const by = (n) => list.find((t) => t.name === n);
  assert.equal(by('خالد بن سعيد').subject, 'كيمياء');
  assert.equal(by('ماجد بن علي').subject, 'فيزياء');
  assert.equal(by('روى جورجي').subject, 'كيمياء');

  // تعيين مادة لعدة معلمين وتعديل واحد
  const bulk = (await a('POST', '/api/admin/teachers/bulk', { ids: [by('خالد بن سعيد').id, by('روى جورجي').id], action: 'subject', subject: 'لغة انجليزية' })).data;
  assert.equal(bulk.changed, 2);
  await a('PATCH', `/api/admin/teachers/${by('ماجد بن علي').id}`, { subject: 'أحياء' });
  const after = (await a('GET', '/api/admin/teachers')).data;
  assert.equal(after.find((t) => t.name === 'روى جورجي').subject, 'لغة إنجليزية');
  assert.equal(after.find((t) => t.name === 'ماجد بن علي').subject, 'أحياء');
});

test('البحث بالأسماء: الهمزات، أجزاء الاسم بدون «بن»، وعبد الله', async () => {
  const { nameMatches } = require('../src/search');
  const full = 'أحمد بن محمد بن راشد القنوبي';
  for (const q of ['احمد', 'أحمد', 'إحمد', 'احمد القنوبي', 'القنوبي أحمد', 'أحمد بن راشد', 'قنوبي', 'اَحْمَد']) assert.ok(nameMatches(full, q), q);
  for (const q of ['أحمد سعيد', 'محمد محمد', 'خالد']) assert.ok(!nameMatches(full, q), q);
  assert.ok(nameMatches('عبد الله بن سالم', 'عبدالله'));
  assert.ok(nameMatches('عبدالله بن سالم', 'عبد الله سالم'));
  assert.ok(nameMatches('فاطمة بنت علي', 'فاطمه علي'));

  const a = client();
  await register(a, { schoolName: 'ي', adminName: 'م', email: 'search@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '12', section: '1', names: 'أحمد بن محمد بن راشد القنوبي\nإبراهيم بن خليل الرحبي\nعبد الله بن سعيد الحارثي' });
  const q = async (s) => (await a('GET', '/api/admin/students?q=' + encodeURIComponent(s))).data.map((x) => x.name);
  assert.deepEqual(await q('احمد القنوبي'), ['أحمد بن محمد بن راشد القنوبي']);
  assert.deepEqual(await q('ابراهيم'), ['إبراهيم بن خليل الرحبي']);
  assert.deepEqual(await q('عبدالله الحارثي'), ['عبد الله بن سعيد الحارثي']);
  assert.equal((await q('بن')).length, 3); // «بن» وحدها لا تُصفّي
});

test('شعار المدرسة: رفع صورة حقيقية فقط، وظهوره للمعلمين والتقارير', async () => {
  const a = client();
  await register(a, { schoolName: 'شعار', adminName: 'م', email: 'logo@x.com', password: 'password1' });
  // PNG صغيرة صالحة (1x1)
  const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360000002000154a24f5d0000000049454e44ae426082', 'hex');
  const form = (buf, name) => { const f = new FormData(); f.append('logo', new Blob([buf]), name); return f; };
  assert.equal((await a('POST', '/api/admin/logo', form(Buffer.from('<svg onload="alert(1)"/>'), 'x.svg'), true)).status, 400);
  assert.equal((await a('POST', '/api/admin/logo', form(Buffer.from('not an image'), 'fake.png'), true)).status, 400);
  const up = (await a('POST', '/api/admin/logo', form(png, 'logo.png'), true)).data;
  assert.match(up.logo_url, /^\/logos\/[\w-]+$/);

  const me = (await a('GET', '/api/admin/me')).data;
  assert.equal(me.school.logo_url, up.logo_url);
  const img = await fetch(base + up.logo_url);
  assert.equal(img.headers.get('content-type'), 'image/png');
  assert.equal(Buffer.from(await img.arrayBuffer()).compare(png), 0);
  const info = (await client()('GET', `/api/t/${me.school.teacher_token}/info`)).data;
  assert.equal(info.logo_url, up.logo_url);
  assert.equal((await a('GET', '/api/admin/student-reports')).data.logo_url, up.logo_url);

  await a('DELETE', '/api/admin/logo');
  assert.equal((await fetch(base + up.logo_url)).status, 404);
  assert.equal((await a('GET', '/api/admin/me')).data.school.logo_url, null);
});

test('المتابعة: كشف شعبة ليوم محدد وتصحيح الإدارة', async () => {
  const a = client();
  await register(a, { schoolName: 'متابعة', adminName: 'م', email: 'follow@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '12', section: '3', names: 'أحمد بن سالم\nخالد بن علي\nسعيد بن محمد' });
  const me = (await a('GET', '/api/admin/me')).data;
  const sec = (await a('GET', '/api/admin/sections')).data[0];
  const st = (await a('GET', '/api/admin/students')).data;
  const id = (n) => st.find((s) => s.name === n).id;
  // المعلم يرصد اليوم
  const t = client();
  await t('POST', `/api/t/${me.school.teacher_token}/marks`, { items: [{ student_id: id('أحمد بن سالم'), period: 1, type: 'absent' }, { student_id: id('خالد بن علي'), period: 2, type: 'late' }] });
  // الإدارة تصحح يوماً سابقاً
  assert.equal((await a('PUT', '/api/admin/marks', { student_id: id('سعيد بن محمد'), period: 3, date: '2026-01-05', type: 'escape' })).status, 200);
  assert.equal((await a('PUT', '/api/admin/marks', { student_id: id('سعيد بن محمد'), period: 3, date: '2099-01-01', type: 'absent' })).status, 400);

  const today = (await a('GET', `/api/admin/sections/${sec.id}/day?date=${me.today}`)).data;
  assert.equal(today.students.length, 3);
  assert.deepEqual([today.totals.absent, today.totals.late, today.totals.size], [1, 1, 3]);
  assert.deepEqual(today.marked_periods.sort(), [1, 2]);
  assert.equal(today.students.find((s) => s.id === id('أحمد بن سالم')).marks[1].type, 'absent');

  const past = (await a('GET', `/api/admin/sections/${sec.id}/day?date=2026-01-05`)).data;
  assert.equal(past.students.find((s) => s.id === id('سعيد بن محمد')).marks[3].teacher, 'الإدارة');
  // إزالة الرصد
  await a('PUT', '/api/admin/marks', { student_id: id('سعيد بن محمد'), period: 3, date: '2026-01-05', type: null });
  assert.equal((await a('GET', `/api/admin/sections/${sec.id}/day?date=2026-01-05`)).data.totals.escape, 0);
  // مدرسة أخرى لا ترى الكشف
  const b = client();
  await register(b, { schoolName: 'أخرى', adminName: 'م', email: 'follow2@x.com', password: 'password1' });
  assert.equal((await b('GET', `/api/admin/sections/${sec.id}/day?date=${me.today}`)).status, 404);
  assert.equal((await b('PUT', '/api/admin/marks', { student_id: id('أحمد بن سالم'), period: 1, date: me.today, type: 'late' })).status, 404);
});

test('الغياب بعذر والمسح من الإدارة', async () => {
  const a = client();
  await register(a, { schoolName: 'عذر', adminName: 'م', email: 'excuse@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '10', section: '1', names: 'سالم بن علي\nفهد بن خالد' });
  const me = (await a('GET', '/api/admin/me')).data;
  const st = (await a('GET', '/api/admin/students')).data;
  const sid = st.find((s) => s.name === 'سالم بن علي').id;
  const t = client();
  const tok = me.school.teacher_token;
  await t('POST', `/api/t/${tok}/marks`, { items: [1, 2, 3].map((p) => ({ student_id: sid, period: p, type: 'absent' })).concat([{ student_id: sid, period: 4, type: 'late' }]) });
  const stats = async () => (await a('GET', '/api/admin/stats')).data.totals;
  assert.deepEqual([(await stats()).absent, (await stats()).excused], [3, 0]);

  // عذر ليوم كامل: الغياب فقط يصبح بعذر، والتأخير يبقى
  const d = (await a('POST', '/api/admin/records/day', { student_id: sid, date: me.today, action: 'excuse', excuse_note: 'تقرير طبي' })).data;
  assert.equal(d.changed, 3);
  let s = await stats();
  assert.deepEqual([s.absent, s.excused, s.late], [0, 3, 1]);
  const rep = (await a('GET', `/api/admin/student-reports?student_id=${sid}`)).data.students[0];
  assert.deepEqual([rep.totals.absent, rep.totals.excused, rep.absentDays], [0, 3, 0]);
  assert.equal(rep.records[0].excuse_note, 'تقرير طبي');
  // فلتر السجلات
  assert.equal((await a('GET', '/api/admin/records?type=excused')).data.records.length, 3);
  assert.equal((await a('GET', '/api/admin/records?type=absent')).data.records.length, 0);

  // إذا غيّر المعلم الحالة لاحقاً يسقط العذر عن تلك الحصة
  await t('POST', `/api/t/${tok}/marks`, { items: [{ student_id: sid, period: 1, type: 'escape' }] });
  s = await stats();
  assert.deepEqual([s.excused, s.escape], [2, 1]);

  // عذر لحصة واحدة من السجلات، ثم إلغاؤه
  const recs = (await a('GET', '/api/admin/records?type=excused')).data.records;
  await a('PATCH', `/api/admin/records/${recs[0].id}`, { excused: false });
  assert.deepEqual([(await stats()).absent, (await stats()).excused], [1, 1]);
  // تصحيح من كشف اليوم مباشرة إلى «غياب بعذر»
  await a('PUT', '/api/admin/marks', { student_id: sid, period: 5, date: me.today, type: 'excused', excuse_note: 'ظرف عائلي' });
  assert.equal((await stats()).excused, 2);

  // مسح كل حالات اليوم
  const c = (await a('POST', '/api/admin/records/day', { student_id: sid, date: me.today, action: 'clear' })).data;
  assert.equal(c.changed, 5);
  assert.equal((await stats()).total || 0, 0);
});

test('واتساب تلقائي: الملخص اليومي، عدم التكرار، العذر، والإشعار الفوري للهروب', async () => {
  const a = client();
  await register(a, { schoolName: 'مدرسة الواتساب', adminName: 'م', email: 'wa@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '11', section: '1', names: 'سالم بن علي\nفهد بن خالد\nماجد بن سعيد\nيوسف بن ناصر' });
  const me = (await a('GET', '/api/admin/me')).data;
  const st = (await a('GET', '/api/admin/students')).data;
  const id = (n) => st.find((x) => x.name === n).id;
  for (const [n, p] of [['سالم بن علي', '91234567'], ['فهد بن خالد', '0551234567'], ['ماجد بن سعيد', '92222222']]) await a('PATCH', `/api/admin/students/${id(n)}`, { guardian_phone: p });

  // لا تفعيل بدون بيانات
  assert.equal((await a('PUT', '/api/admin/whatsapp', { enabled: true })).status, 400);
  await a('PUT', '/api/admin/whatsapp', { enabled: true, phone_id: '1234567890', token: 'SECRET-TOKEN', template: 'attendance_notice', lang: 'ar', send_time: '13:30', types: ['absent', 'escape'], escape_now: false });
  const cfg = (await a('GET', '/api/admin/whatsapp')).data.settings;
  assert.equal(cfg.has_token, true);
  assert.equal(cfg.token, undefined); // الرمز لا يُعاد للمتصفح أبداً

  // رسالة تجريبية
  assert.equal((await a('POST', '/api/admin/whatsapp/test', { phone: '99999999' })).status, 200);
  assert.equal(waSent.at(-1).auth, 'Bearer SECRET-TOKEN');
  assert.equal(waSent.at(-1).path, '/v21.0/1234567890/messages');
  assert.equal(waSent.at(-1).to, '96699999999');
  waSent.length = 0;

  const t = client();
  const tok = me.school.teacher_token;
  await t('POST', `/api/t/${tok}/marks`, { items: [
    { student_id: id('سالم بن علي'), period: 1, type: 'absent' }, { student_id: id('سالم بن علي'), period: 2, type: 'absent' },
    { student_id: id('فهد بن خالد'), period: 3, type: 'late' },      // التأخير غير مختار
    { student_id: id('ماجد بن سعيد'), period: 1, type: 'absent' },   // سيُعتمد بعذر
    { student_id: id('يوسف بن ناصر'), period: 4, type: 'escape' },   // بدون رقم
  ] });
  await a('POST', '/api/admin/records/day', { student_id: id('ماجد بن سعيد'), date: me.today, action: 'excuse' });

  const run = (await a('POST', '/api/admin/whatsapp/run', {})).data;
  assert.deepEqual([run.sent, run.no_phone, run.failed], [1, 1, 0]);
  assert.equal(waSent.length, 1);
  const p = waSent[0].template.components[0].parameters.map((x) => x.text);
  assert.equal(waSent[0].to, '96691234567');
  assert.equal(p[0], 'سالم بن علي');
  assert.equal(p[1], 'مدرسة الواتساب');
  assert.equal(p[3], 'غياب: الحصص 1، 2');
  // تشغيل ثانٍ لا يكرر
  const again = (await a('POST', '/api/admin/whatsapp/run', {})).data;
  assert.deepEqual([again.sent, again.skipped], [0, 1]);
  const log = (await a('GET', '/api/admin/whatsapp')).data.log;
  assert.ok(log.some((m) => m.status === 'no_phone' && m.student_name === 'يوسف بن ناصر'));

  // خطأ في الإعدادات يظهر برسالة مفهومة
  waFail = 190;
  const bad = await a('POST', '/api/admin/whatsapp/test', { phone: '99999999' });
  assert.equal(bad.status, 400);
  assert.match(bad.data.error, /رمز الوصول/);
  waFail = null;

  // الإشعار الفوري عند الهروب
  await a('PUT', '/api/admin/whatsapp', { enabled: true, phone_id: '1234567890', token: '', template: 'attendance_notice', lang: 'ar', send_time: '13:30', types: ['absent', 'escape'], escape_now: true });
  waSent.length = 0;
  await t('POST', `/api/t/${tok}/marks`, { items: [{ student_id: id('فهد بن خالد'), period: 5, type: 'escape' }] });
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(waSent.length, 1);
  assert.equal(waSent[0].to, '966551234567');
  assert.match(waSent[0].template.components[0].parameters[3].text, /هروب: الحصة 5/);

  // مدرسة أخرى لا ترى إعدادات أو سجل هذه المدرسة
  const b = client();
  await register(b, { schoolName: 'أخرى', adminName: 'م', email: 'wa2@x.com', password: 'password1' });
  const other = (await b('GET', '/api/admin/whatsapp')).data;
  assert.equal(other.settings.has_token, false);
  assert.equal(other.log.length, 0);
});

test('واتساب: الجدولة ترسل في الوقت المحدد مرة واحدة يومياً', async () => {
  const wa = require('../src/whatsapp');
  const a = client();
  await register(a, { schoolName: 'جدولة', adminName: 'م', email: 'wasched@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '9', section: '1', names: 'علي بن حمد' });
  const me = (await a('GET', '/api/admin/me')).data;
  const sid = (await a('GET', '/api/admin/students')).data[0].id;
  await a('PATCH', `/api/admin/students/${sid}`, { guardian_phone: '93333333' });
  await client()('POST', `/api/t/${me.school.teacher_token}/marks`, { items: [{ student_id: sid, period: 2, type: 'absent' }] });
  // وقت إرسال 23:59 = لم يحن بعد
  await a('PUT', '/api/admin/whatsapp', { enabled: true, phone_id: '555', token: 'T', template: 'attendance_notice', lang: 'ar', send_time: '23:59', types: ['absent'] });
  waSent.length = 0;
  await wa.tick();
  assert.equal(waSent.filter((m) => m.to === '96693333333').length, 0);
  // وقت 00:00 = حان
  await a('PUT', '/api/admin/whatsapp', { enabled: true, phone_id: '555', token: '', template: 'attendance_notice', lang: 'ar', send_time: '00:00', types: ['absent'] });
  await wa.tick();
  await wa.tick();
  assert.equal(waSent.filter((m) => m.to === '96693333333').length, 1);
  assert.equal((await a('GET', '/api/admin/whatsapp')).data.settings.last_run, me.today);
});

test('«لا يوجد غياب»: تسجيل رصد الحصة دون حالات، وظهوره في كشف المدير', async () => {
  const a = client();
  await register(a, { schoolName: 'رصد', adminName: 'م', email: 'nocase@x.com', password: 'password1' });
  await a('POST', '/api/admin/students/paste', { grade: '10', section: '2', names: 'أحمد بن علي\nخالد بن سعيد' });
  const me = (await a('GET', '/api/admin/me')).data;
  const sec = (await a('GET', '/api/admin/sections')).data[0];
  const t = client();
  const tok = me.school.teacher_token;
  await a('POST', '/api/admin/teachers', { name: 'أ. سالم', subject: 'رياضيات' });
  const tid = (await a('GET', '/api/admin/teachers')).data[0].id;

  // الحصة 1: لا يوجد غياب
  assert.equal((await t('POST', `/api/t/${tok}/check`, { section_id: sec.id, period: 1, teacher_id: tid })).status, 200);
  // الحصة 2: حفظ بحالة
  const sid = (await a('GET', '/api/admin/students')).data[0].id;
  await t('POST', `/api/t/${tok}/marks`, { teacher_id: tid, items: [{ student_id: sid, period: 2, type: 'late' }], check: { section_id: sec.id, period: 2 } });
  assert.equal((await t('GET', `/api/t/${tok}/sections/${sec.id}/students?period=1`)).data.checked.teacher_name, 'أ. سالم');
  assert.equal((await t('GET', `/api/t/${tok}/sections/${sec.id}/students?period=3`)).data.checked, null);

  const day = (await a('GET', `/api/admin/sections/${sec.id}/day?date=${me.today}`)).data;
  assert.deepEqual(Object.keys(day.checked).map(Number).sort(), [1, 2]);
  assert.deepEqual(day.marked_periods.sort(), [1, 2]);
  assert.equal(day.totals.late, 1);

  // شعبة/حصة خاطئة أو مدرسة أخرى
  assert.equal((await t('POST', `/api/t/${tok}/check`, { section_id: sec.id, period: 99 })).status, 400);
  const b = client();
  await register(b, { schoolName: 'غيرها', adminName: 'م', email: 'nocase2@x.com', password: 'password1' });
  const tok2 = (await b('GET', '/api/admin/me')).data.school.teacher_token;
  assert.equal((await t('POST', `/api/t/${tok2}/check`, { section_id: sec.id, period: 1 })).status, 400);
});
