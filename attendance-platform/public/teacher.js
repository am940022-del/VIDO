'use strict';
/*
 * واجهة المعلم — مصممة ليكون الرصد في ثوانٍ:
 *  - ضغطة واحدة على زر الحالة بجانب اسم الطالب (بدون نوافذ أو تأكيد).
 *  - لا يُرسل شيء حتى يضغط المعلم «حفظ» في أعلى القائمة: التغييرات تبقى مسودة على الجهاز
 *    (لا تضيع إن أُغلقت الصفحة)، وتُرسل كلها في طلب واحد عند الحفظ.
 *  - بيانات المدرسة تُعرض فوراً من ذاكرة الجهاز ثم تُحدّث في الخلفية.
 *  - زر «متابعة آخر صف» والحصة الحالية تُختار تلقائياً حسب الوقت.
 */
const token = location.pathname.split('/').filter(Boolean)[1] || '';
const base = `/api/t/${encodeURIComponent(token)}`;
const K = { info: `info:${token}`, teacher: `teacher:${token}`, last: `last:${token}`, queue: `queue:${token}` };
const state = { info: null, grades: new Map(), grade: null, sectionId: null, period: null, students: [], current: null };

function lsGet(k, json) {
  try { const v = localStorage.getItem(k); return json ? (v ? JSON.parse(v) : null) : v; } catch { return null; }
}
function lsSet(k, v) {
  try { localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch { /* لا شيء */ }
}

/* ---------------- التنقل (يدعم زر الرجوع في الجوال) ---------------- */
function show(view, push = true) {
  for (const v of ['grades', 'pick', 'list']) $(`#view-${v}`).classList.toggle('hidden', v !== view);
  window.scrollTo(0, 0);
  if (push && history.state?.view !== view) history.pushState({ view }, '');
}
window.addEventListener('popstate', async (e) => {
  const v = e.state?.view || 'grades';
  if (v !== 'list' && !$('#view-list').classList.contains('hidden') && !(await guardLeave())) {
    history.pushState({ view: 'list' }, ''); // البقاء في القائمة
    return;
  }
  if (v === 'list' && !state.sectionId) return show('grades', false);
  if (v === 'pick' && !state.grade) return show('grades', false);
  show(v, false);
});

function fail(msg) {
  const el = $('#error');
  el.textContent = msg;
  el.classList.remove('hidden');
}

function currentPeriod(periods) {
  const now = new Date();
  const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const p = periods.find((x) => x.start_time && x.end_time && hm >= x.start_time && hm <= x.end_time);
  return p ? p.number : null;
}

/* ---------------- تحميل بيانات المدرسة ---------------- */
function applyInfo(info) {
  state.info = info;
  document.title = `رصد الحضور — ${info.school}`;
  $('#school-name').textContent = info.school;
  setBrandLogo(info.logo_url);
  $('#today').textContent = fmtDate(info.today, true);

  renderPicker();

  state.grades = new Map();
  for (const s of info.sections) {
    if (!state.grades.has(s.grade)) state.grades.set(s.grade, []);
    state.grades.get(s.grade).push(s);
  }
  const tiles = $('#grade-tiles');
  tiles.innerHTML = '';
  for (const [grade, secs] of state.grades) {
    const b = document.createElement('button');
    b.className = 'tile';
    b.type = 'button';
    const n = secs.reduce((a, s) => a + s.students, 0);
    b.innerHTML = `<strong>${esc(gradeLabel(grade))}</strong><span>${secs.length} شعب · ${n} طالب</span>`;
    b.addEventListener('click', () => openGrade(grade));
    tiles.appendChild(b);
  }
  $('#no-grades').classList.toggle('hidden', state.grades.size > 0);
  renderResume();
}

function renderResume() {
  const last = lsGet(K.last, true);
  const box = $('#resume');
  const sec = last && state.info.sections.find((s) => s.id === last.sectionId);
  if (!sec) return box.classList.add('hidden');
  const p = currentPeriod(state.info.periods) || last.period;
  box.innerHTML = `<span class="grow"><span class="muted small">متابعة آخر صف</span><br><strong>${esc(gradeLabel(sec.grade))} — ${esc(sectionLabel(sec.section))}</strong> · الحصة ${p}</span><span aria-hidden="true">←</span>`;
  box.onclick = async () => {
    if (!(await guardLeave())) return;
    state.grade = sec.grade;
    state.sectionId = sec.id;
    state.period = p;
    openList();
  };
  box.classList.remove('hidden');
}

async function init() {
  const cached = lsGet(K.info, true);
  if (cached) { applyInfo(cached); show('grades', false); history.replaceState({ view: 'grades' }, ''); }
  try {
    const fresh = await api(`${base}/info`);
    lsSet(K.info, fresh);
    applyInfo(fresh);
    if (!cached) { show('grades', false); history.replaceState({ view: 'grades' }, ''); }
  } catch (e) {
    if (e.status === 404 || e.status === 403) {
      try { localStorage.removeItem(K.info); } catch { /* لا شيء */ }
      $$('main > section').forEach((s) => s.classList.add('hidden'));
    }
    if (e.status === 404 || e.status === 403 || !cached) fail(e.message);
  }
  // مسودات يوم سابق لم تُحفظ لا تُرسل (حتى لا تُسجَّل بتاريخ خاطئ)
  const today = (lsGet(K.info, true) || {}).today;
  const q = getQueue();
  if (today && q.some((x) => x.date !== today)) {
    setQueue(q.filter((x) => x.date === today));
    toast('تم تجاهل تغييرات غير محفوظة من يوم سابق');
  }
}

/* ---------------- اختيار الشعبة والحصة ---------------- */
function openGrade(grade) {
  state.grade = grade;
  state.sectionId = null;
  if (state.period == null) state.period = currentPeriod(state.info.periods);
  $('#pick-grade').textContent = gradeLabel(grade);
  const secs = state.grades.get(grade);

  const chips = $('#section-chips');
  chips.innerHTML = '';
  for (const s of secs) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'chip';
    c.textContent = s.section;
    c.title = `${sectionLabel(s.section)} — ${s.students} طالب`;
    c.setAttribute('aria-label', sectionLabel(s.section));
    c.setAttribute('aria-pressed', 'false');
    c.addEventListener('click', () => {
      state.sectionId = s.id;
      $$('.chip', chips).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
      maybeOpen();
    });
    chips.appendChild(c);
  }

  const pchips = $('#period-chips');
  pchips.innerHTML = '';
  for (const p of state.info.periods) {
    const c = document.createElement('button');
    c.type = 'button';
    c.className = 'chip';
    c.textContent = p.number;
    if (p.start_time) c.title = `${p.start_time} - ${p.end_time || ''}`;
    c.setAttribute('aria-pressed', String(p.number === state.period));
    c.addEventListener('click', () => {
      state.period = p.number;
      $$('.chip', pchips).forEach((x) => x.setAttribute('aria-pressed', String(x === c)));
      maybeOpen();
    });
    pchips.appendChild(c);
  }
  $('#pick-hint').textContent = state.period
    ? `الحصة ${state.period} محددة — اضغط على الشعبة لفتح القائمة مباشرة`
    : 'اختر الشعبة والحصة وستفتح القائمة مباشرة';
  show('pick');
}

// تُفتح القائمة بمجرد اكتمال الاختيار، دون زر إضافي
function maybeOpen() {
  if (state.sectionId && state.period) openList();
}

/* ---------------- قائمة الطلاب ---------------- */
async function openList() {
  try {
    const data = await api(`${base}/sections/${state.sectionId}/students?period=${state.period}`);
    state.students = data.students;
    // إظهار المسودة التي لم تُحفظ بعد
    for (const q of getQueue()) {
      if (q.period !== state.period) continue;
      const s = state.students.find((x) => x.id === q.student_id);
      if (s) s.status = q.type;
    }
    state.checked = data.checked;
    lsSet(K.last, { sectionId: state.sectionId, period: state.period });
    $('#crumbs').innerHTML = `<strong>${esc(gradeLabel(data.section.grade))}</strong><span class="sep">‹</span><span>${esc(sectionLabel(data.section.section))}</span><span class="sep">‹</span><span>الحصة ${data.period}</span>`;
    renderList();
    updateSaveBar();
    show('list');
  } catch (e) {
    toast(e.message);
  }
}

const TYPES = ['absent', 'late', 'escape'];
const SHORT = { absent: 'غائب', late: 'متأخر', escape: 'هارب' };

function rowHtml(s, i) {
  const others = (s.other || '').split(',').filter(Boolean).map((x) => {
    const [p, t] = x.split(':');
    return `<span class="badge ${esc(t)}" title="${TYPE_LABEL[t] || ''} في الحصة ${esc(p)}">ح${esc(p)}</span>`;
  }).join('');
  const btns = TYPES.map((t) => `<button type="button" class="mark ${t}" data-id="${s.id}" data-type="${t}" aria-pressed="${s.status === t}">${SHORT[t]}</button>`).join('');
  const dirty = getQueue().some((q) => q.student_id === s.id && q.period === state.period);
  return `<div class="srow ${s.status || ''} ${dirty ? 'dirty' : ''}" data-row="${s.id}">
    <button type="button" class="sname" data-note="${s.id}" title="إضافة ملاحظة"><span class="idx num">${i + 1}</span><span class="name">${esc(s.name)}</span>${others ? `<span class="others">${others}</span>` : ''}</button>
    <div class="marks" role="group" aria-label="حالة ${esc(s.name)}">${btns}</div>
  </div>`;
}

function renderList() {
  $('#students').innerHTML = state.students.length
    ? state.students.map((s, i) => rowHtml(s, i)).join('')
    : '<p class="empty">لا يوجد طلاب في هذه الشعبة</p>';
  renderSummary();
}

function renderRow(s) {
  const el = $(`[data-row="${s.id}"]`);
  if (el) el.outerHTML = rowHtml(s, state.students.indexOf(s));
  renderSummary();
}

function renderSummary() {
  if ($('#save-btn')) updateSaveBar();
  const c = { absent: 0, late: 0, escape: 0 };
  state.students.forEach((s) => s.status && c[s.status]++);
  const present = state.students.length - c.absent - c.escape;
  $('#summary').innerHTML = `<span class="badge">العدد ${state.students.length}</span><span class="badge">الحاضرون ${present}</span>` +
    TYPES.map((k) => `<span class="badge ${k}">${TYPE_LABEL[k]} ${c[k]}</span>`).join('');
}

/* ضغطة واحدة تحدد الحالة، والضغط مرة أخرى على نفس الزر يلغيها */
$('#students').addEventListener('click', (e) => {
  const m = e.target.closest('.mark');
  if (m) {
    const s = state.students.find((x) => x.id === Number(m.dataset.id));
    setStatus(s, s.status === m.dataset.type ? null : m.dataset.type);
    if (navigator.vibrate) navigator.vibrate(12);
    return;
  }
  const n = e.target.closest('[data-note]');
  if (n) openSheet(state.students.find((x) => x.id === Number(n.dataset.note)));
});

function setStatus(s, type, note) {
  s.status = type;
  enqueue({ student_id: s.id, period: state.period, type, note: note || undefined, date: state.info.today });
  renderRow(s);
}

/* ---------------- المسودة والحفظ اليدوي ---------------- */
function getQueue() { return lsGet(K.queue, true) || []; }
function setQueue(q) { lsSet(K.queue, q); }

function enqueue(item) {
  // آخر تغيير لنفس الطالب والحصة يلغي ما قبله
  const q = getQueue().filter((x) => !(x.student_id === item.student_id && x.period === item.period));
  q.push(item);
  setQueue(q);
  setSaveState(null);
  updateSaveBar();
}

function updateSaveBar() {
  const n = getQueue().length;
  // «لا يوجد غياب»: يظهر عندما لا توجد تغييرات ولا حالات مسجلة في هذه الحصة
  const anyCase = state.students.some((s) => s.status);
  $('#none-btn').classList.toggle('hidden', n > 0 || anyCase || !!state.checked);
  $('#checked-note').classList.toggle('hidden', !state.checked || n > 0);
  $('#checked-note').textContent = state.checked ? `✓ تم رصد هذه الحصة${anyCase ? '' : ' — لا يوجد غياب'}` : '';
  const btn = $('#save-btn');
  btn.disabled = n === 0;
  btn.textContent = n ? `حفظ (${n})` : 'حفظ';
  $('#discard-btn').classList.toggle('hidden', n === 0);
  $('#save-bar').classList.toggle('has-changes', n > 0);
  if (n && !$('#save-state').dataset.state) $('#save-state').textContent = `${n} تغيير غير محفوظ`;
  if (!n && !$('#save-state').dataset.state) $('#save-state').textContent = 'لا توجد تغييرات';
}

let saving = null;
function save() {
  if (saving) return saving;
  const q = getQueue();
  if (!q.length) return Promise.resolve(true);
  setSaveState('saving');
  $('#save-btn').disabled = true;
  saving = (async () => {
    try {
      await api(`${base}/marks`, { method: 'POST', body: { teacher_id: lsGet(K.teacher) || null, items: q, check: { section_id: state.sectionId, period: state.period } } });
      state.checked = { teacher_name: null, created_at: new Date().toISOString() };
      const sent = new Set(q.map((x) => JSON.stringify(x)));
      setQueue(getQueue().filter((x) => !sent.has(JSON.stringify(x))));
      setSaveState('saved');
      if (navigator.vibrate) navigator.vibrate([20, 40, 20]);
      renderList();
      return true;
    } catch (e) {
      if (e.status === 404 || e.status === 403) fail(e.message);
      setSaveState('failed');
      return false;
    } finally {
      saving = null;
      updateSaveBar();
    }
  })();
  return saving;
}

/** قبل مغادرة القائمة: إن وُجدت تغييرات غير محفوظة يُسأل المعلم */
async function guardLeave() {
  const n = getQueue().length;
  if (!n) return true;
  if (!confirm(`لديك ${n} تغيير غير محفوظ.\nاضغط «موافق» للحفظ ثم المتابعة، أو «إلغاء» للبقاء في الصفحة.`)) return false;
  return save();
}

function setSaveState(s) {
  const el = $('#save-state');
  const txt = { saving: 'جارٍ الحفظ…', saved: '✓ تم الحفظ', failed: 'لم يُحفظ — تحقق من الاتصال واضغط «حفظ» مرة أخرى' };
  el.textContent = s ? txt[s] : '';
  if (s) el.dataset.state = s; else delete el.dataset.state;
  if (s === 'saved') setTimeout(() => { if ($('#save-state').dataset.state === 'saved') { setSaveState(null); updateSaveBar(); } }, 4000);
}

$('#save-btn').addEventListener('click', () => save());
$('#none-btn').addEventListener('click', async () => {
  const sec = state.info.sections.find((x) => x.id === state.sectionId);
  if (!confirm(`تأكيد: جميع طلاب ${gradeLabel(sec.grade)} — ${sectionLabel(sec.section)} حاضرون في الحصة ${state.period}؟`)) return;
  try {
    await api(`${base}/check`, { method: 'POST', body: { teacher_id: lsGet(K.teacher) || null, section_id: state.sectionId, period: state.period } });
    state.checked = { teacher_name: null, created_at: new Date().toISOString() };
    setSaveState('saved');
    updateSaveBar();
    toast('✓ تم: لا يوجد غياب في هذه الحصة');
  } catch (e) { toast(e.message); }
});
$('#discard-btn').addEventListener('click', async () => {
  if (!confirm('تراجع عن كل التغييرات غير المحفوظة؟')) return;
  setQueue([]);
  setSaveState(null);
  await openList();
});
window.addEventListener('beforeunload', (e) => {
  if (getQueue().length) { e.preventDefault(); e.returnValue = ''; }
});

/* ---------------- نافذة الملاحظة (بالضغط على اسم الطالب) ---------------- */
function openSheet(s) {
  state.current = s;
  $('#sheet-name').textContent = s.name;
  $('#sheet-note').value = '';
  $$('.choice').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.type === s.status)));
  $('#sheet-clear').classList.toggle('hidden', !s.status);
  $('#sheet').classList.remove('hidden');
}
function closeSheet() {
  $('#sheet').classList.add('hidden');
  state.current = null;
}
$$('.choice').forEach((b) => b.addEventListener('click', () => {
  if (!state.current) return;
  setStatus(state.current, b.dataset.type, $('#sheet-note').value.trim());
  closeSheet();
}));
$('#sheet-clear').addEventListener('click', () => { if (state.current) setStatus(state.current, null); closeSheet(); });
$('#sheet-cancel').addEventListener('click', closeSheet);
$('#sheet').addEventListener('click', (e) => { if (e.target.id === 'sheet') closeSheet(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeSheet(); });

/* ---------------- أحداث عامة ---------------- */
/* ---------------- قائمة منسدلة مع بحث (تُستخدم للمعلمين وللطلاب) ---------------- */
function makePicker({ root, items, label, matches, onChoose, selectedId }) {
  const btn = $('.picker-btn', root), panel = $('.picker-panel', root), input = $('input', root), list = $('.picker-list', root);
  const ctl = {
    render() {
      const q = input.value.trim();
      const sel = selectedId();
      const found = items().filter((it) => !q || matches(it, q));
      list.innerHTML = found.length
        ? found.map((it) => `<li role="option" tabindex="-1" data-pid="${it.id}" aria-selected="${it.id === sel}">${label(it)}</li>`).join('')
        : '<li class="muted small" aria-disabled="true">لا يوجد اسم مطابق</li>';
    },
    open() {
      panel.classList.remove('hidden');
      btn.setAttribute('aria-expanded', 'true');
      input.value = '';
      ctl.render();
      input.focus();
    },
    close() {
      panel.classList.add('hidden');
      btn.setAttribute('aria-expanded', 'false');
    },
  };
  const choose = (id) => { ctl.close(); onChoose(items().find((x) => x.id === id)); };
  btn.addEventListener('click', () => (panel.classList.contains('hidden') ? ctl.open() : ctl.close()));
  input.addEventListener('input', ctl.render);
  input.addEventListener('keydown', (e) => {
    const first = $('[data-pid]', list);
    if (e.key === 'Enter' && first) choose(Number(first.dataset.pid));
    if (e.key === 'ArrowDown' && first) { e.preventDefault(); first.focus(); }
  });
  list.addEventListener('click', (e) => {
    const li = e.target.closest('[data-pid]');
    if (li) choose(Number(li.dataset.pid));
  });
  list.addEventListener('keydown', (e) => {
    const li = e.target.closest('[data-pid]');
    if (!li) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(Number(li.dataset.pid)); }
    if (e.key === 'ArrowDown') { e.preventDefault(); li.nextElementSibling?.focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); (li.previousElementSibling || input).focus(); }
  });
  document.addEventListener('click', (e) => { if (!root.contains(e.target)) ctl.close(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') ctl.close(); });
  return ctl;
}

/* المعلم: يُحفظ اختياره على الجهاز */
makePicker({
  root: $('#picker'),
  items: () => state.info?.teachers || [],
  selectedId: () => Number(lsGet(K.teacher)) || null,
  matches: (t, q) => nameMatch(t.name, q) || nameMatch(t.subject, q),
  label: (t) => `<span>${esc(t.name)}</span>${t.subject ? `<span class="muted small">${esc(t.subject)}</span>` : ''}`,
  onChoose: (t) => {
    lsSet(K.teacher, String(t.id));
    renderPicker();
    toast(`مرحباً ${t.name}`);
  },
});

function renderPicker() {
  const teachers = state.info.teachers;
  $('#teacher-bar').classList.toggle('hidden', !teachers.length);
  const id = Number(lsGet(K.teacher)) || null;
  const t = teachers.find((x) => x.id === id);
  if (id && !t) { try { localStorage.removeItem(K.teacher); } catch { /* لا شيء */ } }
  $('#picker-value').textContent = t ? t.name : 'اختر اسمك';
  $('#picker-btn').classList.toggle('empty', !t);
}

/* الطالب: اختيار من القائمة المنسدلة ثم تحديد الحالة مباشرة */
makePicker({
  root: $('#student-picker'),
  items: () => state.students,
  selectedId: () => null,
  matches: (s, q) => nameMatch(s.name, q),
  label: (s) => `<span><span class="muted num">${state.students.indexOf(s) + 1}.</span> ${esc(s.name)}</span>${s.status ? `<span class="badge ${s.status}">${TYPE_LABEL[s.status]}</span>` : ''}`,
  onChoose: (s) => openSheet(s),
});

$('#back-grades').addEventListener('click', () => history.back());
$('#change-pick').addEventListener('click', async () => { if (await guardLeave()) openGrade(state.grade); });

init();
