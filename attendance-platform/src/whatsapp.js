'use strict';
/*
 * الإرسال التلقائي لأولياء الأمور عبر WhatsApp Business Cloud API (الواجهة الرسمية من Meta).
 *
 * - اختياري لكل مدرسة: تفعّله المدرسة وتضع بيانات رقم واتساب الأعمال الخاص بها.
 * - ملخص يومي في وقت تحدده المدرسة: رسالة واحدة لكل ولي أمر طالب عليه غياب (بدون عذر)
 *   أو تأخير أو هروب في ذلك اليوم، حسب ما تختاره المدرسة.
 * - اختياري: إشعار فوري عند تسجيل «هروب».
 * - كل رسالة تُسجَّل (أُرسلت / فشلت / بدون رقم) ولا تُرسل مرتين لنفس الطالب في نفس اليوم.
 *
 * واتساب لا يسمح للشركات بإرسال رسالة يبدأها النشاط التجاري إلا عبر «قالب» معتمد من Meta،
 * لذلك يُرسل قالب واحد بأربعة متغيرات: {{1}} اسم الطالب، {{2}} المدرسة، {{3}} التاريخ، {{4}} التفاصيل.
 */
const express = require('express');
const db = require('./db');

const API_BASE = process.env.WA_API_BASE || 'https://graph.facebook.com';
const API_VERSION = process.env.WA_API_VERSION || 'v21.0';
const TZ = process.env.SCHOOL_TZ || 'Asia/Riyadh';
const LABEL = { absent: 'غياب', late: 'تأخير', escape: 'هروب' };

/* ---------- الجداول ---------- */
const cols = db.prepare('PRAGMA table_info(schools)').all().map((c) => c.name);
if (!cols.includes('wa_enabled')) {
  db.exec(`ALTER TABLE schools ADD COLUMN wa_enabled INTEGER NOT NULL DEFAULT 0;
           ALTER TABLE schools ADD COLUMN wa_phone_id TEXT;
           ALTER TABLE schools ADD COLUMN wa_token TEXT;
           ALTER TABLE schools ADD COLUMN wa_template TEXT NOT NULL DEFAULT 'attendance_notice';
           ALTER TABLE schools ADD COLUMN wa_lang TEXT NOT NULL DEFAULT 'ar';
           ALTER TABLE schools ADD COLUMN wa_send_time TEXT NOT NULL DEFAULT '13:30';
           ALTER TABLE schools ADD COLUMN wa_types TEXT NOT NULL DEFAULT 'absent,escape';
           ALTER TABLE schools ADD COLUMN wa_escape_now INTEGER NOT NULL DEFAULT 0;
           ALTER TABLE schools ADD COLUMN wa_last_run TEXT;`);
}
db.exec(`
CREATE TABLE IF NOT EXISTS wa_messages (
  id          INTEGER PRIMARY KEY,
  school_id   INTEGER NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id  INTEGER REFERENCES students(id) ON DELETE CASCADE,
  date        TEXT NOT NULL,
  kind        TEXT NOT NULL,             -- daily | escape | test
  phone       TEXT,
  status      TEXT NOT NULL,             -- sent | failed | no_phone
  provider_id TEXT,
  error       TEXT,
  details     TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_wa_school_date ON wa_messages(school_id, date);
`);

/* ---------- أدوات ---------- */
function nowInTz() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date()).map((p) => [p.type, p.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

function normalizePhone(raw, cc = '966') {
  let d = String(raw || '')
    .replace(/[٠-٩]/g, (c) => '٠١٢٣٤٥٦٧٨٩'.indexOf(c))
    .replace(/[۰-۹]/g, (c) => '۰۱۲۳۴۵۶۷۸۹'.indexOf(c))
    .replace(/\D/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = cc + d.slice(1);
  else if (d.length <= 9) d = cc + d;
  return d;
}

/* متغيرات القوالب لا تقبل أسطراً جديدة أو مسافات متتالية كثيرة */
const param = (s) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim().slice(0, 900) || '-';

function arDate(d) {
  try {
    return new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${d}T12:00:00`));
  } catch { return d; }
}

/** «غياب: الحصة 1، 2 — تأخير: الحصة 3» */
function detailsText(records) {
  const by = {};
  for (const r of records) (by[r.type] ||= []).push(r.period_number);
  return ['absent', 'escape', 'late'].filter((t) => by[t])
    .map((t) => `${LABEL[t]}: ${by[t].length > 1 ? 'الحصص' : 'الحصة'} ${by[t].sort((a, b) => a - b).join('، ')}`).join(' — ');
}

/** إرسال قالب. يعيد معرّف الرسالة أو يرمي خطأ برسالة مفهومة */
async function sendTemplate(cfg, to, params) {
  if (typeof fetch !== 'function') throw new Error('fetch غير متاح');
  const res = await fetch(`${API_BASE}/${API_VERSION}/${encodeURIComponent(cfg.wa_phone_id)}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.wa_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: cfg.wa_template,
        language: { code: cfg.wa_lang || 'ar' },
        components: [{ type: 'body', parameters: params.map((text) => ({ type: 'text', text: param(text) })) }],
      },
    }),
    signal: AbortSignal.timeout(15000),
  });
  let data = {};
  try { data = await res.json(); } catch { /* لا شيء */ }
  if (!res.ok) {
    const e = data.error || {};
    const hint = {
      190: 'رمز الوصول (Access token) غير صالح أو منتهٍ',
      132001: 'اسم القالب أو لغته غير موجود أو لم يُعتمد بعد',
      132000: 'عدد متغيرات القالب لا يساوي 4',
      131030: 'الرقم ليس ضمن الأرقام المسموح بها في وضع التجربة',
      131026: 'الرقم لا يملك حساب واتساب',
      100: 'معرّف رقم الهاتف (Phone number ID) غير صحيح',
    }[e.code];
    throw new Error(hint ? `${hint} (${e.code})` : e.message || `خطأ ${res.status}`);
  }
  return data.messages?.[0]?.id || null;
}

function schoolCfg(schoolId) {
  return db.prepare(`SELECT id, name, country_code, wa_enabled, wa_phone_id, wa_token, wa_template, wa_lang, wa_send_time,
    wa_types, wa_escape_now, wa_last_run FROM schools WHERE id = ?`).get(schoolId);
}
const ready = (cfg) => cfg && cfg.wa_phone_id && cfg.wa_token && cfg.wa_template;

function logMessage(m) {
  db.prepare(`INSERT INTO wa_messages (school_id, student_id, date, kind, phone, status, provider_id, error, details)
    VALUES (@school_id, @student_id, @date, @kind, @phone, @status, @provider_id, @error, @details)`).run({
    provider_id: null, error: null, details: null, phone: null, student_id: null, ...m,
  });
}

/**
 * الملخص اليومي لمدرسة في تاريخ: رسالة لكل طالب لديه حالات من الأنواع المختارة (الغياب بعذر لا يُرسل).
 * لا يكرر من أُرسل له بنجاح في نفس اليوم. يعيد { sent, failed, no_phone, skipped }.
 */
async function runDaily(schoolId, date, { force = false } = {}) {
  const cfg = schoolCfg(schoolId);
  if (!ready(cfg)) throw new Error('أكمل إعدادات واتساب أولاً');
  const types = String(cfg.wa_types || '').split(',').filter((t) => LABEL[t]);
  const out = { sent: 0, failed: 0, no_phone: 0, skipped: 0 };
  if (!types.length) return out;
  const recs = db.prepare(`SELECT r.student_id, r.type, r.period_number, st.name, st.guardian_phone
    FROM records r JOIN students st ON st.id = r.student_id
    WHERE r.school_id = ? AND r.date = ? AND NOT (r.type = 'absent' AND r.excused = 1)
      AND r.type IN (${types.map(() => '?').join(',')})
    ORDER BY st.name, r.period_number`).all(schoolId, date, ...types);
  const byStudent = new Map();
  for (const r of recs) {
    if (!byStudent.has(r.student_id)) byStudent.set(r.student_id, { name: r.name, phone: r.guardian_phone, records: [] });
    byStudent.get(r.student_id).records.push(r);
  }
  const done = db.prepare("SELECT 1 FROM wa_messages WHERE school_id = ? AND student_id = ? AND date = ? AND kind = 'daily' AND status = 'sent'");
  for (const [studentId, s] of byStudent) {
    if (!force && done.get(schoolId, studentId, date)) { out.skipped++; continue; }
    const details = detailsText(s.records);
    const phone = normalizePhone(s.phone, cfg.country_code || '966');
    if (!phone) {
      logMessage({ school_id: schoolId, student_id: studentId, date, kind: 'daily', status: 'no_phone', details });
      out.no_phone++;
      continue;
    }
    try {
      const id = await sendTemplate(cfg, phone, [s.name, cfg.name, arDate(date), details]);
      logMessage({ school_id: schoolId, student_id: studentId, date, kind: 'daily', phone, status: 'sent', provider_id: id, details });
      out.sent++;
    } catch (e) {
      logMessage({ school_id: schoolId, student_id: studentId, date, kind: 'daily', phone, status: 'failed', error: String(e.message).slice(0, 300), details });
      out.failed++;
      if (/\((190|100|132001|132000)\)/.test(e.message)) break; // خطأ في الإعدادات: لا فائدة من إكمال القائمة
    }
    await new Promise((r) => setTimeout(r, 120)); // تهدئة بسيطة بين الرسائل
  }
  return out;
}

/** إشعار فوري عند «هروب» (إن فعّلته المدرسة) — لا يؤخر حفظ المعلم */
function onMarks(schoolId, date, items) {
  const escapes = items.filter((i) => i.type === 'escape').map((i) => Number(i.student_id));
  if (!escapes.length) return;
  const cfg = schoolCfg(schoolId);
  if (!cfg || !cfg.wa_enabled || !cfg.wa_escape_now || !ready(cfg)) return;
  setImmediate(async () => {
    for (const sid of new Set(escapes)) {
      const already = db.prepare("SELECT 1 FROM wa_messages WHERE school_id = ? AND student_id = ? AND date = ? AND kind = 'escape' AND status = 'sent'").get(schoolId, sid, date);
      if (already) continue;
      const st = db.prepare('SELECT id, name, guardian_phone FROM students WHERE id = ? AND school_id = ?').get(sid, schoolId);
      const recs = db.prepare("SELECT type, period_number FROM records WHERE school_id = ? AND student_id = ? AND date = ? AND type = 'escape'").all(schoolId, sid, date);
      if (!st || !recs.length) continue;
      const details = `${detailsText(recs)} (إشعار فوري)`;
      const phone = normalizePhone(st.guardian_phone, cfg.country_code || '966');
      if (!phone) { logMessage({ school_id: schoolId, student_id: sid, date, kind: 'escape', status: 'no_phone', details }); continue; }
      try {
        const id = await sendTemplate(cfg, phone, [st.name, cfg.name, arDate(date), details]);
        logMessage({ school_id: schoolId, student_id: sid, date, kind: 'escape', phone, status: 'sent', provider_id: id, details });
      } catch (e) {
        logMessage({ school_id: schoolId, student_id: sid, date, kind: 'escape', phone, status: 'failed', error: String(e.message).slice(0, 300), details });
      }
    }
  });
}

/** كل دقيقة: المدارس التي حان وقت ملخصها اليوم ولم يُرسل بعد */
let running = false;
async function tick() {
  if (running) return;
  running = true;
  try {
    const { date, time } = nowInTz();
    const due = db.prepare(`SELECT id FROM schools WHERE wa_enabled = 1 AND status = 'active'
      AND (subscription_end IS NULL OR subscription_end >= ?) AND wa_send_time <= ? AND (wa_last_run IS NULL OR wa_last_run < ?)`).all(date, time, date);
    for (const s of due) {
      db.prepare('UPDATE schools SET wa_last_run = ? WHERE id = ?').run(date, s.id);
      try {
        const r = await runDaily(s.id, date);
        if (r.sent || r.failed) console.log(`[whatsapp] school ${s.id} ${date}: sent ${r.sent}, failed ${r.failed}, no phone ${r.no_phone}`);
      } catch (e) {
        console.error(`[whatsapp] school ${s.id}: ${e.message}`);
      }
    }
  } finally {
    running = false;
  }
}
function schedule() {
  if (process.env.WA_SCHEDULER === 'off') return () => {};
  const t = setInterval(() => tick().catch((e) => console.error('[whatsapp]', e.message)), 60e3);
  t.unref();
  return () => clearInterval(t);
}

/* ---------- واجهة المدير ---------- */
function adminRouter({ today, str, HttpError, isDate, wrap }) {
  const r = express.Router();

  r.get('/', (req, res) => {
    const c = schoolCfg(req.schoolId);
    const date = isDate(req.query.date) ? req.query.date : today();
    const log = db.prepare(`SELECT m.id, m.kind, m.phone, m.status, m.error, m.details, m.created_at, st.name AS student_name
      FROM wa_messages m LEFT JOIN students st ON st.id = m.student_id
      WHERE m.school_id = ? AND m.date = ? ORDER BY m.id DESC LIMIT 1000`).all(req.schoolId, date);
    const missingPhones = db.prepare("SELECT COUNT(*) AS n FROM students WHERE school_id = ? AND status = 'active' AND (guardian_phone IS NULL OR guardian_phone = '')").get(req.schoolId).n;
    res.json({
      settings: {
        enabled: !!c.wa_enabled, phone_id: c.wa_phone_id || '', has_token: !!c.wa_token, template: c.wa_template, lang: c.wa_lang,
        send_time: c.wa_send_time, types: String(c.wa_types || '').split(',').filter(Boolean), escape_now: !!c.wa_escape_now,
        last_run: c.wa_last_run, ready: !!ready(c),
      },
      date, log, missing_phones: missingPhones,
    });
  });

  r.put('/', (req, res) => {
    const b = req.body;
    const c = schoolCfg(req.schoolId);
    const time = typeof b.send_time === 'string' && /^\d{2}:\d{2}$/.test(b.send_time) ? b.send_time : c.wa_send_time;
    const types = (Array.isArray(b.types) ? b.types : []).filter((t) => LABEL[t]).join(',');
    const token = typeof b.token === 'string' && b.token.trim() ? b.token.trim().slice(0, 1000) : c.wa_token; // فارغ = بدون تغيير
    const phoneId = str(b.phone_id, 40).replace(/\D/g, '');
    const template = str(b.template, 100).replace(/[^\w]/g, '') || 'attendance_notice';
    const lang = str(b.lang, 10).replace(/[^\w-]/g, '') || 'ar';
    const enabled = b.enabled ? 1 : 0;
    if (enabled && !(phoneId && token)) throw new HttpError(400, 'أدخل معرّف رقم الهاتف ورمز الوصول قبل التفعيل');
    // تغيير وقت الإرسال لوقت لاحق اليوم يسمح بإرسال ملخص اليوم مرة أخرى في الوقت الجديد
    const lastRun = time !== c.wa_send_time ? null : c.wa_last_run;
    db.prepare(`UPDATE schools SET wa_enabled = ?, wa_phone_id = ?, wa_token = ?, wa_template = ?, wa_lang = ?, wa_send_time = ?,
      wa_types = ?, wa_escape_now = ?, wa_last_run = ? WHERE id = ?`)
      .run(enabled, phoneId || null, token || null, template, lang, time, types, b.escape_now ? 1 : 0, lastRun, req.schoolId);
    res.json({ ok: true });
  });

  r.delete('/token', (req, res) => {
    db.prepare('UPDATE schools SET wa_token = NULL, wa_enabled = 0 WHERE id = ?').run(req.schoolId);
    res.json({ ok: true });
  });

  /** رسالة تجريبية لرقم تكتبه المدرسة (للتأكد من الإعدادات والقالب) */
  r.post('/test', wrap(async (req, res) => {
    const c = schoolCfg(req.schoolId);
    if (!ready(c)) throw new HttpError(400, 'أكمل الإعدادات واحفظها أولاً');
    const phone = normalizePhone(str(req.body.phone, 30), c.country_code || '966');
    if (!phone) throw new HttpError(400, 'اكتب رقم الجوال');
    const date = today();
    const details = 'غياب: الحصة 1 — (رسالة تجريبية)';
    try {
      const id = await sendTemplate(c, phone, ['اسم الطالب (تجربة)', c.name, arDate(date), details]);
      logMessage({ school_id: req.schoolId, date, kind: 'test', phone, status: 'sent', provider_id: id, details });
      res.json({ ok: true });
    } catch (e) {
      logMessage({ school_id: req.schoolId, date, kind: 'test', phone, status: 'failed', error: String(e.message).slice(0, 300), details });
      throw new HttpError(400, `لم تُرسل: ${e.message}`);
    }
  }));

  /** إرسال ملخص يوم الآن (دون انتظار الوقت المحدد). من أُرسل له لا يتكرر */
  r.post('/run', wrap(async (req, res) => {
    const date = isDate(req.body.date) ? req.body.date : today();
    if (date > today()) throw new HttpError(400, 'لا يمكن الإرسال لتاريخ قادم');
    try {
      res.json({ ok: true, date, ...(await runDaily(req.schoolId, date)) });
    } catch (e) {
      throw new HttpError(400, e.message);
    }
  }));

  return r;
}

module.exports = { adminRouter, onMarks, schedule, tick, runDaily, sendTemplate, normalizePhone, detailsText };
