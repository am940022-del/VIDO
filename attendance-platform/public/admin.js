'use strict';
const A = '/api/admin';
let me = null;
let sections = [];

/* ---------- أدوات التاريخ ---------- */
function addDays(d, n) {
  const x = new Date(d + 'T12:00:00');
  x.setDate(x.getDate() + n);
  return x.toISOString().slice(0, 10);
}
function rangeOf(kind) {
  const t = me.today;
  if (kind === 'week') return [addDays(t, -6), t];
  if (kind === 'month') return [t.slice(0, 8) + '01', t];
  return [t, t];
}
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== '' && v != null)).toString();

/* ---------- التبويبات ---------- */
const loaders = {};
function openTab(name) {
  $$('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
  $$('[data-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.panel !== name));
  try { sessionStorage.setItem('tab', name); } catch { /* لا شيء */ }
  loaders[name] && loaders[name]();
}
$$('.tab').forEach((t) => t.addEventListener('click', () => openTab(t.dataset.tab)));

/* ---------- البداية ---------- */
async function loadMe() {
  me = await api(`${A}/me`);
  $('#school-name').textContent = me.school.name;
  document.title = `لوحة المدير — ${me.school.name}`;
  const link = `${location.origin}/t/${me.school.teacher_token}`;
  $$('.teacher-link').forEach((c) => (c.textContent = link));
  $('#setup-hint').classList.toggle('hidden', me.counts.students > 0 && me.counts.teachers > 0);
  $('#ss-name').value = me.school.name;
  $('#ss-admin').value = me.school.admin_name;
  $('#ss-cc').value = me.school.country_code || '966';
  renderSubscription();
  renderLogo();
}

/* ---------- الشعار ---------- */
function renderLogo() {
  const url = me.school.logo_url;
  setBrandLogo(url);
  $('#logo-box').innerHTML = url ? `<img class="logo-preview" src="${esc(url)}" alt="شعار المدرسة">` : '<div class="logo-empty">لا يوجد شعار</div>';
  $('#logo-remove').classList.toggle('hidden', !url);
}
/**
 * تجهيز الشعار في المتصفح قبل الرفع: أي صورة بأي حجم أو صيغة يقرأها الجهاز
 * (ومنها صور الآيفون HEIC) تُصغَّر إلى 512 بكسل كحد أقصى وتُحوَّل إلى PNG.
 */
function prepareLogo(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة الملف'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('هذا الملف ليس صورة يمكن قراءتها. جرّب صورة PNG أو JPG.'));
      img.onload = () => {
        const max = 512;
        const scale = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * scale));
        c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = c.getContext('2d');
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('تعذر تجهيز الصورة'))), 'image/png');
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

$('#logo-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = $('#logo-file').files[0];
  if (!f) return toast('اختر صورة الشعار');
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  btn.textContent = 'جارٍ الرفع…';
  try {
    const blob = await prepareLogo(f);
    const fd = new FormData();
    fd.append('logo', blob, 'logo.png');
    await api(`${A}/logo`, { method: 'POST', form: fd });
    e.target.reset();
    await loadMe();
    toast('تم رفع الشعار ✓ يظهر للمعلمين عند فتح الرابط أو تحديث الصفحة');
  } catch (ex) {
    toast(ex.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'رفع الشعار';
  }
});
$('#logo-remove').addEventListener('click', async () => {
  if (!confirm('إزالة شعار المدرسة؟')) return;
  await api(`${A}/logo`, { method: 'DELETE' });
  await loadMe();
  toast('تمت إزالة الشعار');
});

/* ---------- الاشتراك ---------- */
function supportButtons(sp) {
  if (!sp) return '';
  return (sp.whatsapp ? `<a class="btn btn-primary" href="https://wa.me/${esc(sp.whatsapp)}" target="_blank" rel="noopener">تواصل عبر واتساب</a>` : '') +
    (sp.email ? `<a class="btn" href="mailto:${esc(sp.email)}">${esc(sp.email)}</a>` : '');
}
function renderSubscription() {
  const sub = me.subscription || {};
  const info = [sub.plan ? `الباقة: ${esc(sub.plan)}` : '', sub.end ? `ينتهي الاشتراك في <bdi>${esc(sub.end)}</bdi>` : 'اشتراك مفتوح بدون تاريخ انتهاء']
    .filter(Boolean).join(' · ');
  $('#sub-info').innerHTML = info;
  const b = $('#sub-banner');
  if (sub.days_left !== null && sub.days_left !== undefined && sub.days_left <= 14) {
    b.className = 'alert alert-error';
    b.innerHTML = `${sub.days_left <= 0 ? 'ينتهي اشتراك المدرسة اليوم' : `يتبقى ${sub.days_left} يوماً على انتهاء اشتراك المدرسة`} (<bdi>${esc(sub.end)}</bdi>). تواصل مع إدارة المنصة للتجديد حتى لا يتوقف الرصد. ${supportButtons(me.support)}`;
  } else {
    b.className = 'alert hidden';
  }
}

function showBlocked(e) {
  $$('[data-panel], nav, #setup-hint, #sub-banner').forEach((el) => el.classList.add('hidden'));
  $('#blocked-msg').textContent = e.message;
  $('#blocked-support').innerHTML = supportButtons(e.data && e.data.support);
  $('#blocked').classList.remove('hidden');
}

function forcePasswordChange() {
  return new Promise((resolve) => {
    const dlg = $('#pw-dialog');
    dlg.addEventListener('cancel', (ev) => ev.preventDefault()); // لا يُغلق قبل التغيير
    $('#pw-form').addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        await api(`${A}/password`, { method: 'PUT', body: Object.fromEntries(new FormData(ev.target)) });
        dlg.close();
        toast('تم تغيير كلمة المرور');
        resolve();
      } catch (ex) {
        $('#pw-error').textContent = ex.message;
        $('#pw-error').classList.remove('hidden');
      }
    });
    dlg.showModal();
  });
}

async function loadSections() {
  sections = await api(`${A}/sections`);
  const grades = [...new Set(sections.map((s) => s.grade))];
  const gSel = $('#r-grade');
  const cur = gSel.value;
  gSel.innerHTML = '<option value="">الكل</option>' + grades.map((g) => `<option value="${esc(g)}">${esc(gradeLabel(g))}</option>`).join('');
  gSel.value = cur;
  fillSectionSelect();
  $('#grades-list').innerHTML = grades.map((g) => `<option value="${esc(g)}">`).join('');
  const fSel = $('#s-filter-section');
  const fc = fSel.value;
  fSel.innerHTML = '<option value="">كل الشعب</option>' + sections.map((s) => `<option value="${s.id}">${esc(gradeLabel(s.grade))} / ${esc(s.section)}</option>`).join('');
  fSel.value = fc;
}
function fillSectionSelect() {
  const g = $('#r-grade').value;
  const sel = $('#r-section');
  sel.innerHTML = '<option value="">الكل</option>' + sections.filter((s) => !g || s.grade === g).map((s) => `<option value="${s.id}">${esc(s.section)}</option>`).join('');
}
$('#r-grade').addEventListener('change', fillSectionSelect);

$$('.copy-link').forEach((b) => b.addEventListener('click', async () => {
  const text = `${location.origin}/t/${me.school.teacher_token}`;
  try { await navigator.clipboard.writeText(text); toast('تم نسخ الرابط'); } catch { prompt('انسخ الرابط:', text); }
}));

$('#logout').addEventListener('click', async () => {
  await api('/api/logout', { method: 'POST' }).catch(() => {});
  location.href = '/';
});

/* ---------- الإحصائيات ---------- */
function bars(container, rows, labelFn) {
  const max = Math.max(1, ...rows.map((r) => r.absent + r.late + r.escape));
  container.innerHTML = rows.length ? rows.map((r) => {
    const tot = r.absent + r.late + r.escape;
    const seg = (k) => (r[k] ? `<span class="bar-seg ${k}" style="width:${(r[k] / max) * 100}%" title="${TYPE_LABEL[k]}: ${r[k]}"></span>` : '');
    return `<div class="bar-row"><span>${labelFn(r)}</span><span class="bar-track">${seg('absent')}${seg('late')}${seg('escape')}</span><span class="num">${tot}</span></div>`;
  }).join('') : '<p class="muted small">لا توجد بيانات في هذه الفترة</p>';
}

async function loadOverview() {
  const from = $('#o-from').value, to = $('#o-to').value;
  const d = await api(`${A}/stats?${qs({ from, to })}`);
  const t = d.totals;
  $('#o-totals').innerHTML = `
    <div class="card stat"><div class="stat-label">إجمالي الحالات</div><div class="stat-value num">${t.total || 0}</div></div>
    <div class="card stat absent"><div class="stat-label">غياب</div><div class="stat-value num">${t.absent || 0}</div></div>
    <div class="card stat excused"><div class="stat-label">غياب بعذر</div><div class="stat-value num">${t.excused || 0}</div></div>
    <div class="card stat late"><div class="stat-label">تأخير</div><div class="stat-value num">${t.late || 0}</div></div>
    <div class="card stat escape"><div class="stat-label">هروب</div><div class="stat-value num">${t.escape || 0}</div></div>`;
  bars($('#o-sections'), d.bySection.slice(0, 15), (r) => `${esc(gradeLabel(r.grade))} / ${esc(r.section)}`);
  bars($('#o-periods'), d.byPeriod, (r) => `الحصة ${r.period}`);

  const topCard = (k, title) => `<div class="card"><h3 class="card-title">${title}</h3>${
    d.top[k].length ? `<div class="stack">${d.top[k].map((s, i) => `<div class="row between"><span><span class="muted num">${i + 1}.</span> ${esc(s.name)} <span class="muted small">${esc(gradeLabel(s.grade))} / ${esc(s.section)}</span></span><span class="badge ${k}">${s[k]}</span></div>`).join('')}</div>` : '<p class="muted small">لا يوجد</p>'
  }</div>`;
  $('#o-top').innerHTML = topCard('absent', 'الأكثر غياباً') + topCard('late', 'الأكثر تأخراً') + topCard('escape', 'الأكثر هروباً');

  $('#o-students').innerHTML = d.students.length ? d.students.map((s, i) => `<tr><td class="num">${i + 1}</td><td>${esc(s.name)}${s.status && s.status !== 'active' ? ` <span class="badge ${s.status}">${STATUS_LABEL[s.status]}</span>` : ''}</td><td>${esc(gradeLabel(s.grade))}</td><td>${esc(s.section)}</td><td class="num">${s.absent}</td><td class="num">${s.excused || 0}</td><td class="num">${s.late}</td><td class="num">${s.escape}</td><td class="num"><strong>${s.total}</strong></td>
      <td>${guardianActions(s, from, to)}</td></tr>`).join('')
    : '<tr><td colspan="10" class="empty">لا توجد حالات مرصودة في هذه الفترة</td></tr>';
}
loaders.overview = () => loadOverview().catch((e) => toast(e.message));
$('#o-from').addEventListener('change', loaders.overview);
$('#o-to').addEventListener('change', loaders.overview);
$$('[data-range]').forEach((b) => b.addEventListener('click', () => {
  const [f, t] = rangeOf(b.dataset.range);
  $('#o-from').value = f;
  $('#o-to').value = t;
  loaders.overview();
}));
$('#o-xlsx').addEventListener('click', () => (location.href = `${A}/export.xlsx?${qs({ from: $('#o-from').value, to: $('#o-to').value })}`));
$('#o-letters').addEventListener('click', () => window.open(`/student-report?${qs({ from: $('#o-from').value, to: $('#o-to').value })}`, '_blank'));
$('#o-pdf').addEventListener('click', () => window.open(`/report?${qs({ from: $('#o-from').value, to: $('#o-to').value })}`, '_blank'));

/* ---------- أولياء الأمور ---------- */
const sentKey = (id, from, to) => `sent:${id}:${from}:${to}`;
function isSent(id, from, to) { try { return !!localStorage.getItem(sentKey(id, from, to)); } catch { return false; } }

function guardianActions(s, from, to) {
  const sent = isSent(s.id, from, to);
  const q = qs({ student_id: s.id, from, to });
  const msg = s.guardian_phone
    ? `<button class="btn btn-sm" data-wa="${s.id}" type="button">${sent ? '✓ أُرسل' : 'واتساب'}</button><button class="btn btn-ghost btn-sm" data-sms="${s.id}" type="button">SMS</button>`
    : `<button class="btn btn-ghost btn-sm" data-phone="${s.id}" data-phone-val="" type="button">+ رقم ولي الأمر</button>`;
  return `<div class="row" style="flex-wrap:nowrap;gap:4px">
    <a class="btn btn-ghost btn-sm" href="/student-report?${q}" target="_blank" rel="noopener">كشف</a>
    <a class="btn btn-ghost btn-sm" href="${A}/students/${s.id}/export.xlsx?${qs({ from, to })}">Excel</a>${msg}</div>`;
}

/* يجلب تفاصيل الطالب ثم يفتح واتساب/الرسائل بنص جاهز */
async function sendToGuardian(id, kind, from, to) {
  // تُفتح النافذة فوراً (قبل الانتظار) حتى لا يحجبها المتصفح
  const win = kind === 'wa' ? window.open('', '_blank') : null;
  try {
    const d = await api(`${A}/student-reports?${qs({ student_id: id, from, to })}`);
    const st = d.students[0];
    if (!st.guardian_phone) throw new Error('لا يوجد رقم لولي الأمر');
    const text = guardianMessage(d.school, d.from, d.to, st);
    if (kind === 'wa') win.location.href = whatsappUrl(st.guardian_phone, d.country_code, text);
    else location.href = smsUrl(st.guardian_phone, d.country_code, text);
    try { localStorage.setItem(sentKey(id, from, to), '1'); } catch { /* لا شيء */ }
    const b = document.querySelector(`[data-wa="${id}"]`);
    if (b) b.textContent = '✓ أُرسل';
  } catch (e) {
    if (win) win.close();
    toast(e.message);
  }
}

async function editPhone(id, current) {
  const v = prompt('رقم جوال ولي الأمر:', current || '');
  if (v === null) return false;
  await api(`${A}/students/${id}`, { method: 'PATCH', body: { guardian_phone: v.trim() } });
  toast('تم حفظ الرقم');
  return true;
}

$('#o-students').addEventListener('click', async (e) => {
  const from = $('#o-from').value, to = $('#o-to').value;
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.wa) sendToGuardian(t.dataset.wa, 'wa', from, to);
  else if (t.dataset.sms) sendToGuardian(t.dataset.sms, 'sms', from, to);
  else if (t.dataset.phone && await editPhone(t.dataset.phone, '')) loaders.overview();
});

/* ---------- المتابعة: كشف شعبة ليوم ---------- */
const dayName = (d) => new Intl.DateTimeFormat('ar', { weekday: 'long' }).format(new Date(d + 'T12:00:00'));
const fullDate = (d) => new Intl.DateTimeFormat('ar-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(d + 'T12:00:00'));
let dayData = null;

function fillDayPickers() {
  const grades = [...new Set(sections.map((s) => s.grade))];
  const g = $('#d-grade');
  const cur = g.value;
  g.innerHTML = grades.map((x) => `<option value="${esc(x)}">${esc(gradeLabel(x))}</option>`).join('');
  if (cur && grades.includes(cur)) g.value = cur;
  fillDaySections();
  if (!$('#d-date').value) $('#d-date').value = me.today;
  if (!$('#s-from').value) { $('#s-from').value = me.today.slice(0, 8) + '01'; $('#s-to').value = me.today; }
}
function fillDaySections() {
  const s = $('#d-section');
  const cur = s.value;
  const list = sections.filter((x) => x.grade === $('#d-grade').value);
  s.innerHTML = list.map((x) => `<option value="${x.id}">شعبة ${esc(x.section)}</option>`).join('');
  if (cur && list.some((x) => String(x.id) === cur)) s.value = cur;
}

async function loadDay() {
  const id = $('#d-section').value;
  const date = $('#d-date').value;
  if (!id || !date) return;
  dayData = await api(`${A}/sections/${id}/day?date=${date}`);
  const d = dayData;
  $('#d-title').textContent = `${gradeLabel(d.section.grade)} — شعبة ${d.section.section}`;
  $('#d-day').textContent = fullDate(d.date);
  const t = d.totals;
  $('#d-summary').innerHTML = `<span class="badge">طلاب الشعبة ${t.size}</span><span class="badge absent">غياب ${t.absent}</span><span class="badge excused">بعذر ${t.excused}</span><span class="badge late">تأخير ${t.late}</span><span class="badge escape">هروب ${t.escape}</span><span class="badge">طلاب لديهم حالات ${t.students}</span>`;
  const ck = d.checked || {};
  $('#d-head').innerHTML = `<tr><th>#</th><th>الطالب</th>${d.periods.map((p) => {
    const c = ck[p];
    const cls = c ? 'checked' : d.marked_periods.includes(p) ? '' : 'unmarked';
    const tip = c ? `رُصدت${c.teacher ? ' بواسطة ' + c.teacher : ''} الساعة ${new Date(c.at.replace(' ', 'T') + 'Z').toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : d.marked_periods.includes(p) ? 'فيها حالات' : 'لم تُرصد';
    return `<th class="${cls}" title="${esc(tip)}">ح${p}${c ? ' ✓' : ''}</th>`;
  }).join('')}<th>معالجة اليوم</th></tr>`;
  $('#d-body').innerHTML = d.students.length ? d.students.map((s, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(s.name)}${s.status !== 'active' ? ` <span class="badge ${s.status}">${STATUS_LABEL[s.status]}</span>` : ''}</td>
      ${d.periods.map((p) => { const m = s.marks[p]; return `<td><button type="button" class="cell ${m ? recClass(m) : ''}" data-sid="${s.id}" data-p="${p}" title="${m ? esc(`${recLabel(m)}${m.teacher ? ' — ' + m.teacher : ''}${m.note ? ' — ' + m.note : ''}${m.excuse_note ? ' — العذر: ' + m.excuse_note : ''}`) : 'حاضر'}">${m ? (m.excused ? 'بعذر' : TYPE_LABEL[m.type]) : '—'}</button></td>`; }).join('')}
      <td>${Object.keys(s.marks).length ? `<button type="button" class="btn btn-ghost btn-sm" data-dayact="${s.id}">معالجة ▾</button>` : ''}</td>
    </tr>`).join('') : `<tr><td colspan="${d.periods.length + 3}" class="empty">لا يوجد طلاب في هذه الشعبة</td></tr>`;
  $('#d-result').classList.remove('hidden');
}

$('#d-grade').addEventListener('change', () => { fillDaySections(); loadDay().catch((e) => toast(e.message)); });
$('#d-section').addEventListener('change', () => loadDay().catch((e) => toast(e.message)));
$('#d-date').addEventListener('change', () => loadDay().catch((e) => toast(e.message)));
const shiftDay = (n) => { $('#d-date').value = addDays($('#d-date').value || me.today, n); loadDay().catch((e) => toast(e.message)); };
$('#d-prev').addEventListener('click', () => shiftDay(-1));
$('#d-next').addEventListener('click', () => shiftDay(1));
$('#d-today').addEventListener('click', () => { $('#d-date').value = me.today; loadDay().catch((e) => toast(e.message)); });
$('#d-print').addEventListener('click', () => { document.body.classList.add('print-day'); window.print(); setTimeout(() => document.body.classList.remove('print-day'), 500); });

// تصحيح خانة: قائمة صغيرة بالحالات
let cellMenu = null;
function closeCellMenu() { if (cellMenu) { cellMenu.remove(); cellMenu = null; } }
/** معالجة يوم كامل لطالب: غياب بعذر لكل اليوم، إلغاء العذر، مسح كل الحالات */
async function processDay(studentId, date, action, after) {
  const body = { student_id: Number(studentId), date, action };
  if (action === 'excuse') {
    const note = prompt('سبب العذر (اختياري) — مثال: تقرير طبي، ظرف عائلي:', '');
    if (note === null) return;
    body.excuse_note = note;
  }
  if (action === 'clear' && !confirm('مسح كل حالات الطالب في هذا اليوم؟')) return;
  try {
    const r = await api(`${A}/records/day`, { method: 'POST', body });
    toast(action === 'clear' ? `تم مسح ${r.changed} حالة` : action === 'excuse' ? `تم اعتماد العذر (${r.changed} حصة)` : 'تم إلغاء العذر');
    after();
  } catch (ex) { toast(ex.message); }
}
function openMenu(anchor, html, onPick) {
  closeCellMenu();
  cellMenu = document.createElement('div');
  cellMenu.className = 'cell-menu';
  cellMenu.innerHTML = html;
  document.body.appendChild(cellMenu);
  const r = anchor.getBoundingClientRect();
  cellMenu.style.top = `${window.scrollY + r.bottom + 4}px`;
  cellMenu.style.left = `${Math.max(8, Math.min(window.scrollX + r.left + r.width / 2 - cellMenu.offsetWidth / 2, document.documentElement.clientWidth - cellMenu.offsetWidth - 8))}px`;
  cellMenu.addEventListener('click', (ev) => { const s = ev.target.closest('[data-set]'); if (s) onPick(s.dataset.set); });
}
const DAY_MENU = `<button type="button" class="btn btn-sm cell excused" data-set="excuse">غياب بعذر لكل اليوم</button>
  <button type="button" class="btn btn-sm" data-set="unexcuse">إلغاء العذر</button>
  <button type="button" class="btn btn-sm btn-danger" data-set="clear">مسح كل الحالات</button>`;

$('#d-body').addEventListener('click', (e) => {
  const da = e.target.closest('[data-dayact]');
  if (da) {
    e.stopPropagation();
    openMenu(da, DAY_MENU, (act) => { closeCellMenu(); processDay(da.dataset.dayact, $('#d-date').value, act, loadDay); });
    return;
  }
  const b = e.target.closest('.cell');
  if (!b) return;
  e.stopPropagation();
  closeCellMenu();
  if ($('#d-date').value > me.today) return toast('لا يمكن الرصد لتاريخ قادم');
  cellMenu = document.createElement('div');
  cellMenu.className = 'cell-menu';
  const cur = dayData.students.find((x) => x.id === Number(b.dataset.sid))?.marks[b.dataset.p];
  cellMenu.innerHTML = [['', 'حاضر (مسح)'], ['absent', 'غياب'], ['excused', 'غياب بعذر'], ['late', 'تأخير'], ['escape', 'هروب']]
    .map(([t, l]) => `<button type="button" class="btn btn-sm ${t ? `cell ${t}` : ''}" data-set="${t}" ${cur && recClass(cur) === t ? 'aria-pressed="true"' : ''}>${l}</button>`).join('');
  document.body.appendChild(cellMenu);
  const r = b.getBoundingClientRect();
  cellMenu.style.top = `${window.scrollY + r.bottom + 4}px`;
  cellMenu.style.left = `${Math.max(8, window.scrollX + r.left + r.width / 2 - cellMenu.offsetWidth / 2)}px`;
  cellMenu.addEventListener('click', async (ev) => {
    const s = ev.target.closest('[data-set]');
    if (!s) return;
    try {
      const set = s.dataset.set;
      let excuseNote;
      if (set === 'excused') {
        excuseNote = prompt('سبب العذر (اختياري) — مثال: تقرير طبي:', cur?.excuse_note || '');
        if (excuseNote === null) return;
      }
      await api(`${A}/marks`, { method: 'PUT', body: { student_id: Number(b.dataset.sid), period: Number(b.dataset.p), date: $('#d-date').value, type: set || null, excuse_note: excuseNote } });
      closeCellMenu();
      toast('تم الحفظ');
      loadDay();
    } catch (ex) { toast(ex.message); }
  });
});
document.addEventListener('click', (e) => { if (cellMenu && !cellMenu.contains(e.target)) closeCellMenu(); });

/* ---------- المتابعة: البحث عن طالب ---------- */
let findTimer, findResults = [], findIndex = -1, pickedStudent = null;
$('#s-find').addEventListener('input', () => {
  clearTimeout(findTimer);
  const q = $('#s-find').value.trim();
  if (q.length < 2) { $('#s-find-list').classList.add('hidden'); return; }
  findTimer = setTimeout(async () => {
    const isNo = /^\d{3,}$/.test(q);
    const all = await api(`${A}/students?${qs({ status: 'all', q: isNo ? '' : q })}`);
    findResults = (isNo ? all.filter((s) => String(s.student_no || '').includes(q)) : all).slice(0, 20);
    findIndex = -1;
    $('#s-find-list').innerHTML = findResults.length ? findResults.map((s, i) => `<li role="option" data-i="${i}"><span>${esc(s.name)}</span><span class="muted small">${esc(gradeLabel(s.grade))} / ${esc(s.section)}${s.status !== 'active' ? ' · ' + STATUS_LABEL[s.status] : ''}</span></li>`).join('')
      : '<li class="muted small">لا توجد نتائج</li>';
    $('#s-find-list').classList.remove('hidden');
  }, 200);
});
$('#s-find').addEventListener('keydown', (e) => {
  const items = $$('#s-find-list [data-i]');
  if (!items.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    findIndex = (findIndex + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.setAttribute('aria-selected', String(i === findIndex)));
  }
  if (e.key === 'Enter') { e.preventDefault(); pickStudent(findResults[Math.max(0, findIndex)]); }
});
$('#s-find-list').addEventListener('click', (e) => {
  const li = e.target.closest('[data-i]');
  if (li) pickStudent(findResults[Number(li.dataset.i)]);
});
document.addEventListener('click', (e) => { if (!e.target.closest('#s-find, #s-find-list')) $('#s-find-list').classList.add('hidden'); });
$('#s-from').addEventListener('change', () => pickedStudent && pickStudent(pickedStudent));
$('#s-to').addEventListener('change', () => pickedStudent && pickStudent(pickedStudent));

async function pickStudent(s) {
  if (!s) return;
  pickedStudent = s;
  $('#s-find').value = s.name;
  $('#s-find-list').classList.add('hidden');
  const from = $('#s-from').value, to = $('#s-to').value;
  try {
    const d = await api(`${A}/student-reports?${qs({ student_id: s.id, from, to })}`);
    const st = d.students[0];
    const byDay = {};
    st.records.forEach((r) => (byDay[r.date] ||= []).push(r));
    const days = Object.keys(byDay).sort().reverse();
    const sent = isSent(st.id, from, to);
    $('#s-result').innerHTML = `
      <div class="card">
        <div class="row between">
          <div><h2>${esc(st.name)}</h2><p class="muted">${esc(gradeLabel(st.grade))} / شعبة ${esc(st.section)}${st.student_no ? ` · رقم الطالب <bdi>${esc(st.student_no)}</bdi>` : ''} · من <bdi>${esc(d.from)}</bdi> إلى <bdi>${esc(d.to)}</bdi></p></div>
          <div class="row">
            <a class="btn btn-sm" href="/student-report?${qs({ student_id: st.id, from, to })}" target="_blank" rel="noopener">كشف PDF</a>
            <a class="btn btn-sm" href="${A}/students/${st.id}/export.xlsx?${qs({ from, to })}">Excel</a>
            ${st.guardian_phone ? `<button class="btn btn-sm btn-primary" data-wa="${st.id}" type="button">${sent ? '✓ أُرسل' : 'إرسال لولي الأمر'}</button>` : '<span class="muted small">لا يوجد جوال لولي الأمر</span>'}
          </div>
        </div>
        <div class="grid grid-4" style="margin-top:16px">
          <div class="stat absent"><div class="stat-label">غياب (حصص)</div><div class="stat-value num">${st.totals.absent}</div></div>
          <div class="stat"><div class="stat-label">أيام الغياب</div><div class="stat-value num">${st.absentDays}</div></div>
          <div class="stat excused"><div class="stat-label">غياب بعذر</div><div class="stat-value num">${st.totals.excused || 0}</div></div>
          <div class="stat late"><div class="stat-label">تأخير</div><div class="stat-value num">${st.totals.late}</div></div>
          <div class="stat escape"><div class="stat-label">هروب</div><div class="stat-value num">${st.totals.escape}</div></div>
        </div>
      </div>
      <div class="table-wrap" style="margin-top:16px"><table><thead><tr><th>التاريخ</th><th>اليوم</th><th>الحالات</th><th>معالجة</th></tr></thead><tbody>
        ${days.length ? days.map((day) => `<tr><td class="num"><bdi>${esc(day)}</bdi></td><td>${dayName(day)}</td>
          <td><div class="chips">${byDay[day].map((r) => `<span class="badge ${recClass(r)}" title="${esc([r.teacher_name, r.excuse_note && 'العذر: ' + r.excuse_note].filter(Boolean).join(' — '))}">ح${r.period_number} ${recLabel(r)}</span>`).join('')}</div></td>
          <td><button type="button" class="btn btn-ghost btn-sm" data-stday="${esc(day)}">معالجة ▾</button></td></tr>`).join('')
        : '<tr><td colspan="4" class="empty">لا توجد حالات في هذه الفترة ✓</td></tr>'}
      </tbody></table></div>`;
    $('#s-result').classList.remove('hidden');
    const wa = $('#s-result [data-wa]');
    if (wa) wa.addEventListener('click', () => sendToGuardian(st.id, 'wa', from, to));
    $$('#s-result [data-stday]').forEach((btn) => btn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      openMenu(btn, DAY_MENU, (act) => { closeCellMenu(); processDay(st.id, btn.dataset.stday, act, () => pickStudent(s)); });
    }));
  } catch (ex) { toast(ex.message); }
}

loaders.follow = async () => {
  await loadSections();
  fillDayPickers();
  await loadDay().catch((e) => toast(e.message));
};

/* ---------- واتساب ---------- */
const WA_KIND = { daily: 'ملخص يومي', escape: 'هروب (فوري)', test: 'تجربة' };
const WA_STATUS = { sent: ['أُرسلت', 'ok'], failed: ['فشلت', 'absent'], no_phone: ['لا يوجد رقم', 'late'] };

async function loadWhatsapp() {
  const date = $('#wa-log-date').value || me.today;
  const d = await api(`${A}/whatsapp?${qs({ date })}`);
  const s = d.settings;
  const f = $('#wa-form');
  f.phone_id.value = s.phone_id;
  f.token.value = '';
  f.token.placeholder = s.has_token ? 'محفوظ ✓ (اتركه فارغاً لعدم التغيير)' : 'الصق الرمز هنا';
  f.template.value = s.template;
  f.lang.value = s.lang;
  f.send_time.value = s.send_time;
  $$('#wa-form [name=types]').forEach((c) => (c.checked = s.types.includes(c.value)));
  f.escape_now.checked = s.escape_now;
  f.enabled.checked = s.enabled;
  $('#wa-remove-token').classList.toggle('hidden', !s.has_token);
  const st = $('#wa-status');
  st.className = `badge ${s.enabled ? 'ok' : ''}`;
  st.textContent = s.enabled ? `مفعّل — يومياً الساعة ${s.send_time}` : s.ready ? 'جاهز وغير مفعّل' : 'غير مُعدّ';
  if (!s.ready) $('#wa-guide').open = true;
  if (!$('#wa-run-date').value) $('#wa-run-date').value = me.today;
  if (!$('#wa-log-date').value) $('#wa-log-date').value = me.today;

  const c = { sent: 0, failed: 0, no_phone: 0 };
  d.log.forEach((m) => (c[m.status] = (c[m.status] || 0) + 1));
  $('#wa-log-summary').innerHTML = `<span class="badge ok">أُرسلت ${c.sent}</span><span class="badge absent">فشلت ${c.failed}</span><span class="badge late">بدون رقم ${c.no_phone}</span>`;
  const miss = $('#wa-missing');
  miss.textContent = d.missing_phones ? `${d.missing_phones} طالباً بدون رقم جوال لولي الأمر — لن تصلهم رسائل. أضف الأرقام في ملف الطلاب (عمود «جوال ولي الأمر») أو من «تعديل / نقل».` : '';
  miss.classList.toggle('hidden', !d.missing_phones);
  $('#wa-log').innerHTML = d.log.length ? d.log.map((m) => {
    const [label, cls] = WA_STATUS[m.status] || [m.status, ''];
    return `<tr><td class="num small">${new Date(m.created_at.replace(' ', 'T') + 'Z').toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}</td><td>${esc(m.student_name || '—')}</td><td class="num"><bdi>${esc(m.phone || '—')}</bdi></td>
      <td class="small">${WA_KIND[m.kind] || esc(m.kind)}</td><td class="small">${esc(m.details || '')}</td>
      <td><span class="badge ${cls}">${label}</span>${m.error ? `<div class="small muted">${esc(m.error)}</div>` : ''}</td></tr>`;
  }).join('') : '<tr><td colspan="6" class="empty">لا توجد رسائل في هذا اليوم</td></tr>';
}
loaders.whatsapp = () => loadWhatsapp().catch((e) => toast(e.message));
$('#wa-log-date').addEventListener('change', loaders.whatsapp);

$('#wa-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  const body = {
    phone_id: f.phone_id.value, token: f.token.value, template: f.template.value, lang: f.lang.value, send_time: f.send_time.value,
    types: $$('#wa-form [name=types]').filter((c) => c.checked).map((c) => c.value), escape_now: f.escape_now.checked, enabled: f.enabled.checked,
  };
  try {
    await api(`${A}/whatsapp`, { method: 'PUT', body });
    toast(body.enabled ? 'تم الحفظ — الإرسال التلقائي مفعّل' : 'تم الحفظ');
    loaders.whatsapp();
  } catch (ex) { toast(ex.message); }
});
$('#wa-remove-token').addEventListener('click', async () => {
  if (!confirm('حذف رمز الوصول وإيقاف الإرسال التلقائي؟')) return;
  await api(`${A}/whatsapp/token`, { method: 'DELETE' });
  toast('تم الحذف');
  loaders.whatsapp();
});
$('#wa-test-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    await api(`${A}/whatsapp/test`, { method: 'POST', body: { phone: e.target.phone.value } });
    toast('أُرسلت الرسالة التجريبية ✓ تحقق من جوالك');
  } catch (ex) { toast(ex.message); } finally { btn.disabled = false; loaders.whatsapp(); }
});
$('#wa-run').addEventListener('click', async () => {
  const date = $('#wa-run-date').value;
  if (!confirm(`إرسال ملخص يوم ${date} لأولياء الأمور الآن؟`)) return;
  const btn = $('#wa-run');
  btn.disabled = true;
  btn.textContent = 'جارٍ الإرسال…';
  try {
    const r = await api(`${A}/whatsapp/run`, { method: 'POST', body: { date } });
    toast(`أُرسلت ${r.sent}${r.failed ? `، فشلت ${r.failed}` : ''}${r.no_phone ? `، بدون رقم ${r.no_phone}` : ''}${r.skipped ? `، سبق إرسالها ${r.skipped}` : ''}`);
    $('#wa-log-date').value = date;
  } catch (ex) { toast(ex.message); } finally { btn.disabled = false; btn.textContent = 'إرسال الآن'; loaders.whatsapp(); }
});
$('#wa-copy-template').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText($('#wa-template-text').textContent); toast('تم نسخ نص القالب'); } catch { toast('انسخ النص يدوياً'); }
});

/* ---------- السجلات ---------- */
function recordQuery() {
  return qs({ from: $('#r-from').value, to: $('#r-to').value, grade: $('#r-grade').value, section_id: $('#r-section').value, type: $('#r-type').value, q: $('#r-q').value.trim() });
}
async function loadRecords() {
  const d = await api(`${A}/records?${recordQuery()}`);
  $('#r-count').textContent = `${d.records.length} سجل`;
  $('#r-body').innerHTML = d.records.length ? d.records.map((r) => `<tr>
      <td class="num">${r.date}</td><td class="num">${r.period_number}</td><td>${esc(r.student_name)}</td><td>${esc(gradeLabel(r.grade))}</td><td>${esc(r.section)}</td>
      <td><span class="badge ${recClass(r)}">${recLabel(r)}</span></td><td>${esc(r.teacher_name || '—')}</td><td>${esc([r.note, r.excuse_note && 'العذر: ' + r.excuse_note].filter(Boolean).join(' — '))}</td>
      <td><div class="row" style="flex-wrap:nowrap;gap:4px">${r.type === 'absent' ? `<button class="btn btn-ghost btn-sm" data-excuse="${r.id}" data-on="${r.excused ? 0 : 1}" type="button">${r.excused ? 'إلغاء العذر' : 'بعذر'}</button>` : ''}
        <button class="btn btn-ghost btn-sm btn-danger" data-del-record="${r.id}" type="button">مسح</button></div></td></tr>`).join('')
    : '<tr><td colspan="9" class="empty">لا توجد سجلات مطابقة</td></tr>';
}
loaders.records = () => loadRecords().catch((e) => toast(e.message));
$('#r-apply').addEventListener('click', loaders.records);
$('#r-q').addEventListener('keydown', (e) => e.key === 'Enter' && loaders.records());
$('#r-xlsx').addEventListener('click', () => (location.href = `${A}/export.xlsx?${recordQuery()}`));
$('#r-pdf').addEventListener('click', () => window.open(`/report?${recordQuery()}`, '_blank'));
$('#r-body').addEventListener('click', async (e) => {
  const ex = e.target.closest('[data-excuse]');
  if (ex) {
    const on = ex.dataset.on === '1';
    const note = on ? prompt('سبب العذر (اختياري):', '') : '';
    if (note === null) return;
    try {
      await api(`${A}/records/${ex.dataset.excuse}`, { method: 'PATCH', body: { excused: on, excuse_note: note } });
      toast(on ? 'تم اعتماد العذر' : 'تم إلغاء العذر');
      loaders.records();
    } catch (er) { toast(er.message); }
    return;
  }
  const id = e.target.dataset.delRecord;
  if (!id || !confirm('مسح هذا السجل؟')) return;
  await api(`${A}/records/${id}`, { method: 'DELETE' });
  toast('تم الحذف');
  loaders.records();
});

/* ---------- الطلاب ---------- */
const STATUS_LABEL = { active: 'نشط', withdrawn: 'منقطع', transferred: 'منتقل من المدرسة' };
const EVENT_LABEL = { move: 'نقل', withdrawn: 'انقطاع', transferred: 'انتقال من المدرسة', reactivated: 'إعادة تفعيل', created: 'إضافة' };
const selected = new Set();
let studentRows = [];
const secOptions = () => sections.map((s) => `<option value="${s.id}">${esc(gradeLabel(s.grade))} / شعبة ${esc(s.section)}</option>`).join('');

async function loadStudentsTab() {
  await loadSections();
  $('#s-sections').innerHTML = sections.length ? sections.map((s) => `<tr><td>${esc(gradeLabel(s.grade))}</td><td>${esc(s.section)}</td><td class="num">${s.students}</td>
    <td class="num muted">${s.inactive || ''}</td>
    <td><div class="row" style="flex-wrap:nowrap;gap:4px">
      <button class="btn btn-ghost btn-sm" data-edit-section="${s.id}" type="button">تعديل</button>
      <button class="btn btn-ghost btn-sm btn-danger" data-del-section="${s.id}" type="button">حذف</button></div></td></tr>`).join('')
    : '<tr><td colspan="5" class="empty">لم يتم رفع أي قائمة بعد</td></tr>';
  $('#s-bulk-section').innerHTML = '<option value="">نقل إلى شعبة…</option>' + secOptions();
  const counts = await api(`${A}/students/counts`);
  const sel = $('#s-status');
  for (const o of sel.options) {
    const base = { active: 'النشطون', withdrawn: 'المنقطعون', transferred: 'المنتقلون من المدرسة', all: 'الكل' }[o.value];
    const n = o.value === 'all' ? counts.active + counts.withdrawn + counts.transferred : counts[o.value];
    o.textContent = `${base} (${n})`;
  }
  await loadStudentList();
}

async function loadStudentList() {
  studentRows = await api(`${A}/students?${qs({ section_id: $('#s-filter-section').value, q: $('#s-q').value.trim(), status: $('#s-status').value })}`);
  for (const id of [...selected]) if (!studentRows.some((s) => s.id === id)) selected.delete(id);
  const from = me.today.slice(0, 8) + '01';
  $('#s-list').innerHTML = studentRows.length ? studentRows.map((s, i) => `<tr class="${s.status !== 'active' ? 'inactive' : ''} ${selected.has(s.id) ? 'selected' : ''}" data-sid="${s.id}">
    <td><input type="checkbox" class="check" data-pick="${s.id}" ${selected.has(s.id) ? 'checked' : ''} aria-label="تحديد ${esc(s.name)}"></td>
    <td class="num">${i + 1}</td>
    <td>${esc(s.name)} ${s.status !== 'active' ? `<span class="badge ${s.status}" title="${esc(s.status_note || '')}">${STATUS_LABEL[s.status]}${s.status_date ? ` · <bdi>${esc(s.status_date)}</bdi>` : ''}</span>` : ''}</td>
    <td>${esc(gradeLabel(s.grade))}</td><td>${esc(s.section)}</td>
    <td class="num">${esc(s.student_no || '')}</td><td class="num"><bdi>${esc(s.guardian_phone || '')}</bdi></td>
    <td><div class="row" style="flex-wrap:nowrap;gap:4px">
      <button class="btn btn-sm" data-edit-student="${s.id}" type="button">تعديل / نقل</button>
      <a class="btn btn-ghost btn-sm" href="/student-report?${qs({ student_id: s.id, from, to: me.today })}" target="_blank" rel="noopener">كشف</a>
      <button class="btn btn-ghost btn-sm btn-danger" data-del-student="${s.id}" type="button">حذف</button></div></td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">لا يوجد طلاب</td></tr>';
  updateBulk();
}

function updateBulk() {
  $('#s-bulk').classList.toggle('hidden', !selected.size);
  $('#s-bulk-count').textContent = `${selected.size} طالب محدد`;
  $('#s-all').checked = studentRows.length > 0 && studentRows.every((s) => selected.has(s.id));
}

loaders.students = () => loadStudentsTab().catch((e) => toast(e.message));
$('#s-filter-section').addEventListener('change', () => loadStudentList());
$('#s-status').addEventListener('change', () => { selected.clear(); loadStudentList(); });
let sqTimer;
$('#s-q').addEventListener('input', () => { clearTimeout(sqTimer); sqTimer = setTimeout(loadStudentList, 250); });

$('#s-list').addEventListener('change', (e) => {
  const id = Number(e.target.dataset.pick);
  if (!id) return;
  e.target.checked ? selected.add(id) : selected.delete(id);
  e.target.closest('tr').classList.toggle('selected', e.target.checked);
  updateBulk();
});
$('#s-all').addEventListener('change', (e) => {
  studentRows.forEach((s) => (e.target.checked ? selected.add(s.id) : selected.delete(s.id)));
  loadStudentList();
});
$('#s-bulk-clear').addEventListener('click', () => { selected.clear(); loadStudentList(); });
$$('[data-bulk]').forEach((b) => b.addEventListener('click', async () => {
  const action = b.dataset.bulk;
  const body = { ids: [...selected] };
  if (action === 'move') {
    body.action = 'move';
    body.section_id = $('#s-bulk-section').value;
    if (!body.section_id) return toast('اختر الشعبة المراد النقل إليها');
  } else {
    body.action = 'status';
    body.status = action;
    const note = prompt(`${STATUS_LABEL[action]} — السبب أو ملاحظة (اختياري):`, '');
    if (note === null) return;
    body.note = note;
  }
  try {
    const r = await api(`${A}/students/bulk`, { method: 'POST', body });
    toast(`تم تحديث ${r.changed} طالب`);
    selected.clear();
    await loadMe();
    loaders.students();
  } catch (ex) { toast(ex.message); }
}));

/* --- نافذة تعديل الطالب --- */
let editing = null;
async function openStudentDialog(id) {
  const st = await api(`${A}/students/${id}`);
  editing = st;
  $('#st-title').textContent = st.name;
  $('#st-name').value = st.name;
  $('#st-no').value = st.student_no || '';
  $('#st-phone').value = st.guardian_phone || '';
  $('#st-section').innerHTML = secOptions();
  $('#st-section').value = st.section_id;
  $('#st-status').value = st.status;
  $('#st-date').value = me.today;
  $('#st-note').value = '';
  $('#st-events').innerHTML = st.events.length ? st.events.map((ev) => `<li><bdi class="num">${esc(ev.date)}</bdi> — <strong>${EVENT_LABEL[ev.kind] || esc(ev.kind)}</strong>${
    ev.from_text ? ` من ${esc(ev.from_text)}` : ''}${ev.to_text ? ` إلى ${esc(ev.to_text)}` : ''}${ev.note ? ` <span class="muted">(${esc(ev.note)})</span>` : ''}</li>`).join('')
    : '<li class="muted">لا توجد تغييرات</li>';
  $('#st-dialog').showModal();
}
$('#st-dialog').addEventListener('close', async () => {
  if ($('#st-dialog').returnValue !== 'save' || !editing) return;
  const f = Object.fromEntries(new FormData($('#st-form')));
  const body = { name: f.name, student_no: f.student_no, guardian_phone: f.guardian_phone, date: f.date, note: f.note };
  if (Number(f.section_id) !== editing.section_id) body.section_id = f.section_id;
  if (f.status !== editing.status) body.status = f.status;
  try {
    await api(`${A}/students/${editing.id}`, { method: 'PATCH', body });
    toast(body.section_id ? 'تم نقل الطالب' : body.status ? `تم: ${STATUS_LABEL[body.status]}` : 'تم الحفظ');
    await loadMe();
    loaders.students();
  } catch (ex) { toast(ex.message); }
  editing = null;
});

/* --- رفع/تحديث القائمة مع معاينة --- */
let pendingUpload = null;
$('#s-upload').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const mode = fd.get('mode');
  if (mode === 'replace' && !confirm('سيتم حذف جميع الطلاب الحاليين وسجلاتهم. هل أنت متأكد؟')) return;
  const btn = e.target.querySelector('button');
  btn.disabled = true;
  try {
    if (mode === 'sync') {
      pendingUpload = new FormData(e.target); // نفس الملفات والخيارات تُرسل عند التطبيق
      fd.append('dry_run', '1');
      const p = await api(`${A}/students/upload`, { method: 'POST', form: fd });
      renderPreview(p);
    } else {
      const r = await api(`${A}/students/upload`, { method: 'POST', form: fd });
      toast(`تمت إضافة ${r.added} طالب${r.skipped ? ` (تم تجاهل ${r.skipped} مكرر)` : ''} — ${filesText(r.files)}`);
      e.target.reset();
      await loadMe();
      loaders.students();
    }
  } catch (ex) { toast(ex.message); } finally { btn.disabled = false; }
});

function filesText(files) {
  return (files || []).map((f) => `${f.name}: ${f.students} طالب (${f.sections.join('، ')})`).join(' — ');
}

function renderPreview(p) {
  const s = p.summary;
  const list = (title, arr, fmt, open) => arr.length ? `<details class="pv" ${open ? 'open' : ''}><summary>${title} (${arr.length})</summary><ul>${arr.map(fmt).join('')}</ul></details>` : '';
  const box = $('#s-preview');
  box.innerHTML = `
    <h3>معاينة التحديث — لم يُطبق شيء بعد</h3>
    <ul class="muted small" style="margin:8px 0 0;padding-inline-start:20px">${(p.files || []).map((f) => `<li><bdi>${esc(f.name)}</bdi>: ${f.students} طالب — ${f.sections.map(esc).join('، ')}</li>`).join('')}</ul>
    <div class="preview-grid" style="margin-top:12px">
      <div class="stat"><div class="stat-label">بدون تغيير</div><div class="stat-value num">${s.unchanged}</div></div>
      <div class="stat"><div class="stat-label">نقل إلى شعبة أخرى</div><div class="stat-value num">${s.moved}</div></div>
      <div class="stat"><div class="stat-label">طلاب جدد</div><div class="stat-value num">${s.added}</div></div>
      <div class="stat"><div class="stat-label">عائدون (إعادة تفعيل)</div><div class="stat-value num">${s.reactivated}</div></div>
      <div class="stat"><div class="stat-label">غير موجودين في الملف</div><div class="stat-value num">${s.missing}</div></div>
    </div>
    <div class="stack" style="margin-top:16px">
      ${list('سيتم نقلهم', p.moved, (x) => `<li>${esc(x.name)}: ${esc(x.from)} ← ${esc(x.to)}</li>`, true)}
      ${list('طلاب جدد', p.added, (x) => `<li>${esc(x.name)} — ${esc(x.to)}</li>`)}
      ${list('عائدون', p.reactivated, (x) => `<li>${esc(x.name)} — ${esc(x.to)}</li>`)}
      ${list('غير موجودين في الملف الجديد', p.missing, (x) => `<li>${esc(x.name)} — ${esc(x.from)}</li>`, true)}
      ${list('أسماء مكررة لم يمكن تحديدها (تُتجاهل — أضف رقم الطالب لتمييزها)', p.ambiguous, (x) => `<li>${esc(x.name)} — ${esc(x.to)}</li>`)}
    </div>
    ${s.missing ? `<div class="field" style="margin-top:16px;max-width:420px"><label for="pv-missing">ماذا نفعل بالطلاب غير الموجودين في الملف؟</label>
      <select id="pv-missing"><option value="keep">إبقاؤهم كما هم</option><option value="transferred">اعتبارهم منتقلين من المدرسة</option><option value="withdrawn">اعتبارهم منقطعين</option></select></div>` : ''}
    <div class="row" style="margin-top:24px">
      <button class="btn btn-primary" id="pv-apply" type="button">تطبيق التغييرات</button>
      <button class="btn btn-ghost" id="pv-cancel" type="button">إلغاء</button>
    </div>`;
  box.classList.remove('hidden');
  $('#pv-cancel').onclick = () => { box.classList.add('hidden'); pendingUpload = null; };
  $('#pv-apply').onclick = async () => {
    const fd = pendingUpload;
    fd.set('mode', 'sync');
    fd.set('missing_action', $('#pv-missing')?.value || 'keep');
    try {
      const r = await api(`${A}/students/upload`, { method: 'POST', form: fd });
      toast(`تم التحديث: نقل ${r.summary.moved}، جدد ${r.summary.added}، عائدون ${r.summary.reactivated}`);
      box.classList.add('hidden');
      $('#s-upload').reset();
      pendingUpload = null;
      await loadMe();
      loaders.students();
    } catch (ex) { toast(ex.message); }
  };
}

/* --- لصق قائمة أسماء --- */
$('#sp-names').addEventListener('input', (e) => {
  const n = e.target.value.split('\n').filter((l) => l.trim()).length;
  $('#sp-count').textContent = n ? `${n} اسم` : '';
});
$('#s-paste').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await api(`${A}/students/paste`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    toast(`تمت إضافة ${r.added} طالب إلى ${r.section}${r.skipped ? ` (تم تجاهل ${r.skipped} مكرر أو فارغ)` : ''}`);
    $('#sp-names').value = '';
    $('#sp-count').textContent = '';
    await loadMe();
    loaders.students();
  } catch (ex) { toast(ex.message); }
});

$('#s-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`${A}/students`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    toast('تمت الإضافة');
    e.target.reset();
    await loadMe();
    loaders.students();
  } catch (ex) { toast(ex.message); }
});

document.addEventListener('click', async (e) => {
  const d = e.target.dataset || {};
  try {
    if (d.editStudent) return await openStudentDialog(d.editStudent);
    if (d.editSection) {
      const sec = sections.find((s) => s.id === Number(d.editSection));
      const grade = prompt('اسم/رقم الصف:', sec.grade);
      if (grade === null) return;
      const section = prompt('رقم الشعبة:', sec.section);
      if (section === null) return;
      const r = await api(`${A}/sections/${sec.id}`, { method: 'PATCH', body: { grade, section } });
      toast(r.merged ? 'تم دمج الشعبتين' : 'تم التعديل');
      return loaders.students();
    }
    if (d.delStudent && confirm('حذف الطالب نهائياً مع جميع سجلاته؟\nإن كان الطالب انقطع أو انتقل فالأفضل استخدام «تعديل / نقل» وتغيير حالته للحفاظ على سجلاته.')) {
      await api(`${A}/students/${d.delStudent}`, { method: 'DELETE' });
      toast('تم الحذف');
      loaders.students();
    }
    if (d.delSection && confirm('حذف الشعبة وجميع طلابها وسجلاتهم نهائياً؟')) {
      await api(`${A}/sections/${d.delSection}`, { method: 'DELETE' });
      toast('تم الحذف');
      loaders.students();
    }
  } catch (ex) { toast(ex.message); }
});

/* ---------- المعلمون ---------- */
const DEFAULT_SUBJECTS = ['لغة عربية', 'لغة إنجليزية', 'رياضيات', 'فيزياء', 'كيمياء', 'أحياء', 'علوم', 'تربية إسلامية', 'تاريخ', 'جغرافيا',
  'دراسات اجتماعية', 'تقنية المعلومات', 'رياضة مدرسية', 'فنون تشكيلية', 'مهارات موسيقية', 'مهارات حياتية'];
let teachers = [];
const tSelected = new Set();

async function loadTeachers() {
  teachers = await api(`${A}/teachers`);
  for (const id of [...tSelected]) if (!teachers.some((t) => t.id === id)) tSelected.delete(id);
  const subjects = [...new Set([...teachers.map((t) => t.subject).filter(Boolean), ...DEFAULT_SUBJECTS])];
  $('#subjects-list').innerHTML = subjects.map((x) => `<option value="${esc(x)}">`).join('');
  const f = $('#t-filter');
  const cur = f.value;
  const counts = {};
  teachers.forEach((t) => { const k = t.subject || ''; counts[k] = (counts[k] || 0) + 1; });
  f.innerHTML = '<option value="">كل المواد</option>' + Object.keys(counts).sort((a, b) => a.localeCompare(b, 'ar'))
    .map((k) => `<option value="${esc(k || '__none')}">${esc(k || 'بدون مادة')} (${counts[k]})</option>`).join('');
  f.value = cur;
  renderTeachers();
}

function renderTeachers() {
  const q = $('#t-q').value.trim();
  const sub = $('#t-filter').value;
  const list = teachers.filter((t) => (!q || nameMatch(t.name, q)) && (!sub || (sub === '__none' ? !t.subject : t.subject === sub)));
  $('#t-count').textContent = `(${list.length})`;
  $('#t-list').innerHTML = list.length ? list.map((t, i) => `<tr class="${tSelected.has(t.id) ? 'selected' : ''}">
    <td><input type="checkbox" class="check" data-tpick="${t.id}" ${tSelected.has(t.id) ? 'checked' : ''} aria-label="تحديد ${esc(t.name)}"></td>
    <td class="num">${i + 1}</td><td>${esc(t.name)}</td>
    <td>${t.subject ? esc(t.subject) : '<span class="badge late">بدون مادة</span>'}</td>
    <td class="small muted">${esc(t.job || '')}</td>
    <td class="num"><bdi>${esc(t.phone || '')}</bdi></td><td class="num">${t.records}</td>
    <td><div class="row" style="flex-wrap:nowrap;gap:4px">
      <button class="btn btn-sm" data-edit-teacher="${t.id}" type="button">تعديل</button>
      <button class="btn btn-ghost btn-sm btn-danger" data-del-teacher="${t.id}" type="button">حذف</button></div></td></tr>`).join('')
    : '<tr><td colspan="8" class="empty">لا يوجد معلمون</td></tr>';
  $('#t-bulk').classList.toggle('hidden', !tSelected.size);
  $('#t-bulk-count').textContent = `${tSelected.size} معلم محدد`;
  $('#t-all').checked = list.length > 0 && list.every((t) => tSelected.has(t.id));
}

loaders.teachers = () => loadTeachers().catch((e) => toast(e.message));
$('#t-q').addEventListener('input', renderTeachers);
$('#t-filter').addEventListener('change', renderTeachers);
$('#t-list').addEventListener('change', (e) => {
  const id = Number(e.target.dataset.tpick);
  if (!id) return;
  e.target.checked ? tSelected.add(id) : tSelected.delete(id);
  renderTeachers();
});
$('#t-all').addEventListener('change', (e) => {
  const q = $('#t-q').value.trim(), sub = $('#t-filter').value;
  teachers.filter((t) => (!q || nameMatch(t.name, q)) && (!sub || (sub === '__none' ? !t.subject : t.subject === sub)))
    .forEach((t) => (e.target.checked ? tSelected.add(t.id) : tSelected.delete(t.id)));
  renderTeachers();
});
$('#t-bulk-clear').addEventListener('click', () => { tSelected.clear(); renderTeachers(); });
$('#t-bulk-set').addEventListener('click', async () => {
  const subject = $('#t-bulk-subject').value.trim();
  if (!subject) return toast('اكتب المادة أو اخترها');
  try {
    const r = await api(`${A}/teachers/bulk`, { method: 'POST', body: { ids: [...tSelected], action: 'subject', subject } });
    toast(`تم تعيين «${subject}» لـ ${r.changed} معلم`);
    tSelected.clear();
    $('#t-bulk-subject').value = '';
    loaders.teachers();
  } catch (ex) { toast(ex.message); }
});
$('#t-bulk-del').addEventListener('click', async () => {
  if (!confirm(`حذف ${tSelected.size} معلم؟ (تبقى سجلاتهم محفوظة بأسمائهم)`)) return;
  try {
    const r = await api(`${A}/teachers/bulk`, { method: 'POST', body: { ids: [...tSelected], action: 'delete' } });
    toast(`تم حذف ${r.changed} معلم`);
    tSelected.clear();
    await loadMe();
    loaders.teachers();
  } catch (ex) { toast(ex.message); }
});

/* رفع الملف: معاينة ثم تطبيق */
let tPending = null;
$('#t-upload').addEventListener('submit', async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  if (fd.get('mode') === 'replace' && !confirm('سيتم حذف كل المعلمين الحاليين ثم إضافة من في الملف. متابعة؟')) return;
  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true;
  try {
    tPending = new FormData(e.target);
    fd.append('dry_run', '1');
    renderTeacherPreview(await api(`${A}/teachers/upload`, { method: 'POST', form: fd }));
  } catch (ex) { toast(ex.message); } finally { btn.disabled = false; }
});

function renderTeacherPreview(p) {
  const s = p.summary;
  const box = $('#t-preview');
  const subj = Object.entries(p.subjects).sort((a, b) => b[1] - a[1]);
  box.innerHTML = `
    <h3>معاينة — لم يُحفظ شيء بعد</h3>
    <div class="preview-grid" style="margin-top:12px">
      <div class="stat"><div class="stat-label">سيتم استيرادهم</div><div class="stat-value num">${s.importing}</div></div>
      <div class="stat"><div class="stat-label">معلمون في الملف</div><div class="stat-value num">${s.teachers}</div></div>
      <div class="stat"><div class="stat-label">موظفون آخرون</div><div class="stat-value num">${s.others}</div></div>
      <div class="stat"><div class="stat-label">عدد المواد</div><div class="stat-value num">${subj.length}</div></div>
    </div>
    <div class="chips" style="margin-top:16px">${subj.map(([k, n]) => `<span class="badge">${esc(k)} · ${n}</span>`).join('')}</div>
    <div class="stack" style="margin-top:16px">
      <details class="pv"><summary>القائمة (${p.sample.length})</summary><ul>${p.sample.map((t) => `<li>${esc(t.name)} — <strong>${esc(t.subject || 'بدون مادة')}</strong></li>`).join('')}</ul></details>
      ${p.others.length && s.importing === s.teachers ? `<details class="pv"><summary>لن يُستورد: موظفون ليسوا معلمين (${p.others.length})</summary><ul>${p.others.map((t) => `<li>${esc(t.name)} — ${esc(t.job || '')}</li>`).join('')}</ul></details>` : ''}
    </div>
    <div class="row" style="margin-top:24px">
      <button class="btn btn-primary" id="tpv-apply" type="button">استيراد ${s.importing}</button>
      <button class="btn btn-ghost" id="tpv-cancel" type="button">إلغاء</button>
    </div>`;
  box.classList.remove('hidden');
  $('#tpv-cancel').onclick = () => { box.classList.add('hidden'); tPending = null; };
  $('#tpv-apply').onclick = async () => {
    try {
      const r = await api(`${A}/teachers/upload`, { method: 'POST', form: tPending });
      toast(`تمت إضافة ${r.added} معلم${r.updated ? `، وتحديث ${r.updated}` : ''}`);
      box.classList.add('hidden');
      $('#t-upload').reset();
      tPending = null;
      await loadMe();
      loaders.teachers();
    } catch (ex) { toast(ex.message); }
  };
}

/* إدخال جماعي */
$('#tp-names').addEventListener('input', (e) => {
  const n = e.target.value.split('\n').filter((l) => l.trim()).length;
  $('#tp-count').textContent = n ? `${n} اسم` : '';
});
$('#t-paste').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const r = await api(`${A}/teachers/paste`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    toast(`تمت إضافة ${r.added} معلم${r.updated ? `، وتحديث ${r.updated}` : ''}`);
    e.target.reset();
    $('#tp-count').textContent = '';
    await loadMe();
    loaders.teachers();
  } catch (ex) { toast(ex.message); }
});

$('#t-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`${A}/teachers`, { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    toast('تمت الإضافة');
    e.target.reset();
    await loadMe();
    loaders.teachers();
  } catch (ex) { toast(ex.message); }
});

$('#t-list').addEventListener('click', async (e) => {
  const ed = e.target.closest('[data-edit-teacher]');
  const del = e.target.closest('[data-del-teacher]');
  try {
    if (ed) {
      const t = teachers.find((x) => x.id === Number(ed.dataset.editTeacher));
      const subject = prompt(`مادة ${t.name}:`, t.subject || '');
      if (subject === null) return;
      const phone = prompt(`جوال ${t.name}:`, t.phone || '');
      if (phone === null) return;
      await api(`${A}/teachers/${t.id}`, { method: 'PATCH', body: { subject, phone } });
      toast('تم الحفظ');
      loaders.teachers();
    }
    if (del && confirm('حذف المعلم؟ (تبقى سجلاته محفوظة باسمه)')) {
      await api(`${A}/teachers/${del.dataset.delTeacher}`, { method: 'DELETE' });
      toast('تم الحذف');
      await loadMe();
      loaders.teachers();
    }
  } catch (ex) { toast(ex.message); }
});

/* ---------- الحصص ---------- */
let periods = [];
function renderPeriods() {
  $('#p-count').value = periods.length;
  $('#p-list').innerHTML = periods.map((p, i) => `<div class="inline-fields">
      <div class="field" style="flex:0 0 80px"><label>الحصة</label><p class="num" style="min-height:44px;display:flex;align-items:center;font-weight:700">${i + 1}</p></div>
      <div class="field"><label for="ps-${i}">من</label><input id="ps-${i}" type="time" data-i="${i}" data-k="start_time" value="${p.start_time || ''}"></div>
      <div class="field"><label for="pe-${i}">إلى</label><input id="pe-${i}" type="time" data-i="${i}" data-k="end_time" value="${p.end_time || ''}"></div>
    </div>`).join('');
}
loaders.periods = async () => {
  periods = await api(`${A}/periods`);
  renderPeriods();
};
$('#p-count').addEventListener('change', (e) => {
  const n = Math.max(1, Math.min(12, Number(e.target.value) || 1));
  while (periods.length < n) periods.push({ start_time: '', end_time: '' });
  periods.length = n;
  renderPeriods();
});
$('#p-list').addEventListener('change', (e) => {
  const { i, k } = e.target.dataset;
  if (i !== undefined) periods[i][k] = e.target.value;
});
$('#p-save').addEventListener('click', async () => {
  try {
    await api(`${A}/periods`, { method: 'PUT', body: { periods } });
    toast('تم حفظ الحصص');
  } catch (ex) { toast(ex.message); }
});

/* ---------- الإعدادات ---------- */
$('#rotate').addEventListener('click', async () => {
  if (!confirm('سيتوقف الرابط الحالي عن العمل، وستحتاج إرسال الرابط الجديد لجميع المعلمين. متابعة؟')) return;
  await api(`${A}/rotate-link`, { method: 'POST' });
  await loadMe();
  toast('تم إنشاء رابط جديد');
});
$('#set-school').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`${A}/settings`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
    await loadMe();
    toast('تم الحفظ');
  } catch (ex) { toast(ex.message); }
});
$('#set-pass').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await api(`${A}/password`, { method: 'PUT', body: Object.fromEntries(new FormData(e.target)) });
    e.target.reset();
    toast('تم تغيير كلمة المرور');
  } catch (ex) { toast(ex.message); }
});

/* ---------- تشغيل ---------- */
(async () => {
  try {
    await loadMe();
  } catch (e) {
    if (e.status === 401) return location.replace('/');
    if (e.status === 403) return showBlocked(e);
    return toast(e.message);
  }
  if (me.school.must_change_password) await forcePasswordChange();
  const [f, t] = rangeOf('month');
  $('#o-from').value = f; $('#o-to').value = t;
  $('#r-from').value = me.today; $('#r-to').value = me.today;
  await loadSections().catch(() => {});
  let tab = 'overview';
  try { tab = sessionStorage.getItem('tab') || tab; } catch { /* لا شيء */ }
  openTab(tab);
})();
