const { f, num } = Analysis, $ = (s, r = document) => r.querySelector(s), main = $('#main');
const SPECS = ['التربية الإسلامية', 'اللغة العربية', 'اللغة الإنجليزية', 'الرياضيات', 'العلوم', 'الدراسات الاجتماعية', 'تقنية المعلومات', 'الفنون التشكيلية', 'الرياضة المدرسية', 'المهارات الموسيقية', 'المهارات الحياتية', 'التوجيه المهني', 'الإرشاد الاجتماعي والنفسي', 'مصادر التعلم', 'صعوبات التعلم', 'الإدارة المدرسية'];
const TYPES = {
  test: ['الاختبارات', 'درجات قبلية وبعدية، مع مجموعة ضابطة أو بدونها'],
  observation: ['الملاحظة', 'بطاقة معايير تُقدَّر قبل المبادرة وبعدها'],
  interview: ['المقابلة', 'آراء مصنفة في محاور: إيجابي ومحايد وسلبي'],
  survey: ['الاستبانة', 'عبارات بمقياس من خمسة خيارات'],
};
const DESIGNS = { control: ['قبلي وبعدي مع مجموعة ضابطة', 'الأقوى في إثبات الأثر'], prepost: ['قبلي وبعدي لمجموعة واحدة', 'عند تعذر وجود مجموعة ضابطة'], postonly: ['بعدي فقط مع مجموعة ضابطة', 'إذا لم يُطبَّق اختبار قبلي'] };
const FIELDS = ['id', 'title', 'specialty', 'owner', 'period', 'target', 'count', 'summary', 'goals', 'steps', 'impact', 'next', 'link'];

/* ---------- البيانات ---------- */
const str = (v, n = 5000) => String(v ?? '').slice(0, n);
const blankRow = t => t === 'survey' ? { text: '', c: ['', '', '', '', ''] } : t === 'interview' ? { text: '', pos: '', neu: '', neg: '' } : t === 'observation' ? { text: '', before: '', after: '' } : { name: '', pre: '', post: '' };
const blanks = (t, n) => Array.from({ length: n }, () => blankRow(t));
const newMeasure = type => ({ type, title: '', ...(type === 'test' ? { design: 'control', max: '20', rows: blanks('test', 10), ctrl: blanks('test', 10) } : { n: '', scale: '5', quotes: '', rows: blanks(type, 4) }) });
function normalize(o) {
  if (!o || typeof o !== 'object') return null;
  const r = Object.fromEntries(FIELDS.map(k => [k, str(o[k])]));
  r.id ||= newId(); r.demo = !!o.demo; r.rev = Number(o.rev) || 0; r.updatedAt = Number(o.updatedAt) || 0;
  const row = (t, q) => { const b = blankRow(t); for (const k in b) b[k] = k === 'c' ? [0, 1, 2, 3, 4].map(i => str(q?.c?.[i], 20)) : str(q?.[k], 500); return b; };
  r.measures = (Array.isArray(o.measures) ? o.measures : []).filter(m => m && Object.hasOwn(TYPES, m.type)).map(m => {
    const list = a => (Array.isArray(a) ? a : []).slice(0, 2000).map(q => row(m.type, q));
    return { type: m.type, title: str(m.title, 300), rows: list(m.rows), ...(m.type === 'test' ? { design: Object.hasOwn(DESIGNS, m.design) ? m.design : 'prepost', max: str(m.max, 20), ctrl: list(m.ctrl) } : { n: str(m.n, 20), scale: ['3', '4', '5'].includes(String(m.scale)) ? String(m.scale) : '5', quotes: str(m.quotes) }) };
  });
  return r;
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
class Conflict extends Error {}
// نسخة للإرسال أو النشر: بلا أسماء طلبة
const nameless = i => ({ ...i, measures: i.measures.map(m => m.type === 'test' ? { ...m, rows: m.rows.map(r => ({ ...r, name: '' })), ctrl: m.ctrl.map(r => ({ ...r, name: '' })) } : m) });
const UPLOAD = 'https://github.com/am940022-del/VIDO/upload/claude/beautiful-hamilton-e1q7ow/docs';
const GONE = 'afifa-impact-deleted', readLS = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch { return d; } };
const KEY = 'afifa-impact-v1', CODE = 'afifa-impact-code';
const Store = {
  mode: 'local', items: [], published: [],
  isPublic(i) { return this.published.some(p => p.id === i.id && p.updatedAt >= i.updatedAt); },
  async sheet(path, opt) { // Google يقبل طلبًا بسيطًا من نوع نص فقط
    const id = path.split('/')[1], action = { PUT: 'save', DELETE: 'delete' }[opt.method] || 'list';
    const res = await fetch(BACKEND_URL, { method: 'POST', body: JSON.stringify({ code: sessionStorage.getItem(CODE) || '', action, id: id && decodeURIComponent(id), item: opt.body && JSON.parse(opt.body) }) });
    const r = await res.json();
    if (r.status === 409) throw new Conflict();
    if (r.status !== 200) throw Object.assign(new Error('http'), { status: r.status });
    return r.data;
  },
  async api(path, opt = {}) {
    if (this.mode === 'sheet') return this.sheet(path, opt);
    const res = await fetch('api/' + path, { ...opt, headers: { 'content-type': 'application/json', 'x-school-code': encodeURIComponent(sessionStorage.getItem(CODE) || '') } });
    if (res.status === 409) throw new Conflict();
    if (!res.ok) throw Object.assign(new Error('http'), { status: res.status });
    return res.json();
  },
  async init() {
    if (BACKEND_URL) this.mode = 'sheet';
    else if (location.protocol.startsWith('http')) {
      try { const r = await fetch('api/health'); if (r.ok && (await r.json()).app === 'impact') this.mode = 'server'; } catch { }
    }
    if (this.mode === 'local' && location.protocol.startsWith('http')) {
      try { const r = await fetch('data.json', { cache: 'no-cache' }), a = r.ok ? await r.json() : []; if (Array.isArray(a)) this.published = a.map(normalize).filter(Boolean); } catch { }
    }
    await this.load();
  },
  async load() {
    let raw = [];
    if (this.mode !== 'local') raw = await this.api('initiatives');
    else raw = readLS(KEY, []);
    if (!Array.isArray(raw)) raw = [];
    this.items = raw.map(normalize).filter(Boolean);
    if (this.mode === 'local') { // الأحدث يغلب، والنسخة المحلية عند التساوي
      const gone = readLS(GONE, {});
      for (const p of this.published) {
        const k = this.items.findIndex(i => i.id === p.id);
        if (k < 0) { if (!(gone[p.id] >= p.updatedAt)) this.items.push(p); } else if (p.updatedAt > this.items[k].updatedAt) this.items[k] = p;
      }
    }
  },
  persist(next) { localStorage.setItem(KEY, JSON.stringify(next.filter(i => !this.published.includes(i)))); this.items = next; },
  async save(i, keepTime) {
    i = { ...i, updatedAt: keepTime && i.updatedAt || Date.now() };
    if (this.mode !== 'local') i = normalize(await this.api('initiatives/' + encodeURIComponent(i.id), { method: 'PUT', body: JSON.stringify(i) }));
    else await this.load(); // قد تكون نافذة أخرى حفظت بيانات جديدة
    const rest = this.items.filter(x => x.id !== i.id);
    this.mode !== 'local' ? this.items = [i, ...rest] : this.persist([i, ...rest]);
    return i;
  },
  async remove(id) {
    if (this.mode !== 'local') await this.api('initiatives/' + encodeURIComponent(id), { method: 'DELETE' });
    else { await this.load(); localStorage.setItem(GONE, JSON.stringify({ ...readLS(GONE, {}), [id]: Date.now() })); }
    const rest = this.items.filter(x => x.id !== id);
    this.mode !== 'local' ? this.items = rest : this.persist(rest);
  },
};
async function guard(fn) {
  try { return await fn(); } catch (e) {
    if (e.status === 401) { login(); return; }
    toast(e instanceof Conflict ? 'عُدّلت هذه المبادرة من جهاز آخر بعد فتحك لها. انسخ تعديلاتك ثم أعد تحميل الصفحة.' : e.name === 'QuotaExceededError' ? 'مساحة التخزين في المتصفح ممتلئة. صدّر نسخة ثم احذف مبادرات قديمة.' : 'لم يتم الحفظ. تحقق من الاتصال ثم حاول مرة أخرى.', 7000);
  }
}

/* ---------- أدوات العرض ---------- */
let toastT; const toast = (m, ms = 3500) => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms); };
const chip = rs => { const v = new Set(rs.map(x => x.r.verdict)), k = v.size > 1 ? 'mix' : [...v][0]; return `<span class="chip ${k === 'mix' ? 'none' : k}">${{ pos: '▲ نتيجة إيجابية', neg: '▼ نتيجة سلبية', none: '● نتيجة غير حاسمة', mix: '● نتائج متباينة' }[k]}</span>`; };
const demoChip = i => i.demo ? '<span class="chip demo">مثال ببيانات مصطنعة</span>' : '';
const results = i => i.measures.map(m => ({ m, r: Analysis.run(m) }));
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };

/* ---------- الصفحات ---------- */
function home() {
  const all = Store.items, n = all.length;
  if (!n) return `<div class="stack-l"><section class="stack"><h1>كل مبادرة لها أثر. هنا نقيسه.</h1><p>يسجل كل تخصص مبادرته ونبذة عنها وطريقة قياس أثرها. تحلل المنصة البيانات وترسمها وتكتب صياغة الأثر.</p><div class="row"><a class="btn pri" href="#/new">أضف أول مبادرة</a><button class="btn" data-act="examples">استعرض بأمثلة</button><a class="btn quiet" href="#/guide">كيف نقيس الأثر؟</a></div><p class="small muted">الأمثلة ببيانات مصطنعة، ويمكن حذفها في أي وقت.</p></section></div>`;
  const rs = all.map(i => ({ i, rs: results(i).filter(x => x.r.ok) })), measured = rs.filter(x => x.rs.length).length;
  const tests = rs.flatMap(({ i, rs }) => rs.filter(x => x.r.type === 'test').map(({ m, r }) => ({ id: i.id, title: i.title, sub: i.specialty + (m.title ? `، ${m.title}` : '') + (i.demo ? ' (مثال)' : ''), r }))).sort((a, b) => b.r.main.d - a.r.main.d);
  const by = {}, tools = {}; all.forEach(i => { by[i.specialty] = (by[i.specialty] || 0) + 1; i.measures.forEach(m => tools[TYPES[m.type][0]] = (tools[TYPES[m.type][0]] || 0) + 1); });
  const ent = o => Object.entries(o).sort((a, b) => b[1] - a[1]);
  return `<div class="stack-l"><section><h1>أثر مبادرات المدرسة</h1><div class="facts"><div><b>${n}</b><span>المبادرات المسجلة</span></div><div><b>${ent(by).length}</b><span>التخصصات المشاركة</span></div><div><b>${measured}</b><span>المبادرات المقيسة</span></div><div><b>${f(Stats.sum(all.map(i => num(i.count) || 0)))}</b><span>مجموع المستفيدين</span></div></div>
  ${all.some(i => i.demo) ? '<div class="row noprint" style="margin-top:16px"><span class="chip demo">تشمل الأرقام أمثلة مصطنعة</span><button class="btn quiet" data-act="clear-demo">احذف الأمثلة</button></div>' : ''}</section>
  ${tests.length ? `<section class="card stack"><h2>حجم الأثر في المبادرات المقيسة بالاختبارات</h2>${Charts.forest(tests)}</section>` : ''}
  <div class="two"><section class="card"><h2>المبادرات في كل تخصص</h2>${Charts.count(ent(by))}</section>${ent(tools).length ? `<section class="card"><h2>أدوات القياس المستخدمة</h2>${Charts.count(ent(tools))}</section>` : ''}</div>
  <section class="card"><div class="row sp"><h2>أحدث المبادرات</h2><a href="#/all">عرض الكل</a></div>${list([...all].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5))}</section></div>`;
}
const list = a => `<ul class="list">${a.map(i => { const rs = results(i).filter(x => x.r.ok); return `<li class="ini"><div><a href="#/i/${encodeURIComponent(i.id)}">${esc(i.title)}</a><div class="small muted">${[i.specialty, i.target, i.period].filter(Boolean).map(esc).join('، ')}</div>${rs.length ? `<div class="small">${rs.map(x => `${TYPES[x.m.type][0]}: ${esc(x.r.headline)}`).join('<br>')}</div>` : ''}</div><div class="side">${demoChip(i)}${rs.length ? chip(rs) : '<span class="chip none">لم يُقَس بعد</span>'}</div></li>`; }).join('')}</ul>`;
const filt = { q: '', s: '' };
const filtered = () => { const q = filt.q.trim(), a = Store.items.filter(i => (!filt.s || i.specialty === filt.s) && (!q || [i.title, i.summary, i.owner, i.specialty].some(x => x.includes(q)))); return a.length ? list(a) : '<p class="muted">لا توجد مبادرات مطابقة. غيّر كلمة البحث أو التخصص.</p>'; };
function all() {
  return `<div class="stack"><div class="row sp"><h1>المبادرات</h1><div class="row"><button class="btn" data-act="export">تصدير نسخة</button><label class="btn" tabindex="0">استيراد نسخة<input type="file" accept=".json" data-file="backup" hidden></label></div></div>
  ${Store.mode === 'local' ? '<details class="card"><summary>كيف تظهر المبادرة للجميع؟</summary><ol class="notes"><li>يحفظ التخصص مبادرته، ثم يضغط في صفحتها «تنزيل ملف المبادرة» ويرسله إلى المشرف على المنصة.</li><li>يستورد المشرف الملفات هنا بزر «استيراد نسخة»، فتُدمج.</li><li>يضغط المشرف «تجهيز ملف النشر»، ثم يرفع الملف <bdi>data.json</bdi> إلى GitHub.</li></ol><p class="small muted">ملف النشر لا يشمل الأمثلة ولا أسماء الطلبة. وما يُنشر يستطيع أي شخص رؤيته، فراجع النصوص والأقوال أولًا.</p><div class="row" style="margin-top:16px"><button class="btn" data-act="publish">تجهيز ملف النشر</button><a class="btn quiet" href="${UPLOAD}" target="_blank" rel="noopener">فتح صفحة الرفع في GitHub</a></div></details>' : ''}
  ${Store.items.length ? `<div class="form"><label class="fld"><span>بحث</span><input data-filter="q" value="${esc(filt.q)}" type="search"></label><label class="fld"><span>التخصص</span><select data-filter="s"><option value="">كل التخصصات</option>${[...new Set(Store.items.map(i => i.specialty))].map(s => `<option ${s === filt.s ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select></label></div><div class="card" id="list">${filtered()}</div>` : '<div class="card stack"><p>لم تُسجل مبادرات بعد.</p><a class="btn pri" href="#/new">أضف أول مبادرة</a></div>'}</div>`;
}

function excludedNote(r) {
  const e = r.excluded || {}, a = [];
  if (e.missing) a.push(`استُبعد ${e.missing} من الطلبة لنقص إحدى الدرجات.`);
  if (e.invalid) a.push(`استُبعد ${e.invalid} من الصفوف لأن القيمة غير صالحة أو خارج المدى المسموح.`);
  return a;
}
function analysisView(m, r, full) {
  if (!r.ok) return `<p class="muted">${esc(r.msg)}</p>${excludedNote(r).map(x => `<p class="small">${x}</p>`).join('')}`;
  const notes = [...excludedNote(r), ...r.notes], q = r.main;
  let body = '';
  if (r.type === 'test') {
    const fr = (n, a, b) => `<tr><th>${n}</th><td>${a.n}</td><td>${f(a.mean)}</td><td>${f(a.sd)}</td><td>${f(a.min)}</td><td>${f(a.max)}</td></tr>`, E = r.exp, C = r.ctrl;
    const key = [[(q.diff > 0 ? '\u200e+' : '') + f(q.diff), C ? (q.kind === 'ancova' ? 'فرق المجموعتين بعد ضبط القبلي' : 'فرق المجموعتين') : 'فرق المتوسطين'], [f(q.d), `حجم الأثر (d)، ${r.level}`], [Analysis.pText(q.p), 'الدلالة (المطلوب أقل من 0.05)'], ...(E.blake != null ? [[f(E.blake), `نسبة بلاك (المقبول 1.2 فأكثر)`]] : [])];
    const wr = (n, w) => w ? `<tr><th>${n}</th><td>${f(w.diff)}</td><td>${f(w.lo)} إلى ${f(w.hi)}</td><td>${f(w.t)}</td><td>${f(w.df, 1)}</td><td>${Analysis.pText(w.p)}</td><td>${f(w.d)}</td><td>${f(w.eta2)}</td></tr>` : '';
    body = `<div class="key">${key.map(([a, b]) => `<div><b>${a}</b><span>${b}</span></div>`).join('')}</div><div class="two"><div>${Charts.means(r)}</div><div>${Charts.levels(r)}</div></div>${Charts.pairs(r)}
    <details><summary>جدول التفاصيل الإحصائية</summary><div class="stack"><div class="scroll"><table><thead><tr><th>القياس</th><th>العدد</th><th>المتوسط</th><th>الانحراف المعياري</th><th>الأدنى</th><th>الأعلى</th></tr></thead><tbody>${E.pre ? fr('التجريبية: قبلي', E.pre) : ''}${fr('التجريبية: بعدي', E.post)}${C ? (C.pre ? fr('الضابطة: قبلي', C.pre) : '') + fr('الضابطة: بعدي', C.post) : ''}</tbody></table></div>
    <div class="scroll"><table><thead><tr><th>الاختبار الإحصائي</th><th>الفرق</th><th>فترة الثقة 95%</th><th>ت</th><th>درجات الحرية</th><th>الدلالة</th><th>d</th><th>مربع إيتا</th></tr></thead><tbody>${wr({ ancova: 'التباين المصاحب (ANCOVA)', welch: 'ت لعينتين مستقلتين (Welch)', paired: 'ت لعينتين مرتبطتين' }[q.kind], q)}${C ? wr('تغيّر التجريبية (ت مرتبطة)', E.within) + wr('تغيّر الضابطة (ت مرتبطة)', C.within) + wr('تكافؤ القبلي بين المجموعتين', r.baseline) : ''}</tbody></table></div>${q.kind === 'ancova' ? `<p class="small muted">المتوسطان البعديان المعدلان: التجريبية ${f(q.adj1)}، الضابطة ${f(q.adj2)}. قيمة ف = ${f(q.F)}.</p>` : ''}</div></details>`;
  } else body = { observation: Charts.obs, interview: Charts.inter, survey: Charts.surv }[r.type](r) + (r.type === 'interview' && m.quotes ? `<div><h3>من أقوال المشاركين</h3><p class="pre">${esc(m.quotes)}</p></div>` : '');
  return `<div class="stack"><div class="verdict ${r.verdict}">${esc(r.headline)}</div>${full ? '' : `<p>${esc(r.text)}</p>`}${body}${notes.length ? `<ul class="notes small">${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul>` : ''}${full ? '' : `<p class="small muted">${esc(r.limit)}</p>`}</div>`;
}
function report(i) {
  const sec = (t, k) => i[k] ? `<div><h3>${t}</h3><p class="pre">${esc(i[k])}</p></div>` : '', text = i.impact || Analysis.impactText(i);
  return `<article class="stack-l"><header><div class="row">${demoChip(i)}</div><h1>${esc(i.title)}</h1><p class="muted">${[i.specialty, i.owner, i.target, i.count && `عدد المستفيدين: ${i.count}`, i.period].filter(Boolean).map(esc).join('، ')}</p>
  <div class="row noprint" style="margin-top:16px"><button class="btn pri" data-act="print">طباعة أو حفظ PDF</button><a class="btn" href="#/edit/${encodeURIComponent(i.id)}">تعديل</a><button class="btn del" data-act="delete" data-id="${esc(i.id)}">حذف</button></div>
  ${Store.mode === 'local' && !i.demo && !Store.isPublic(i) ? `<div class="live noprint stack" style="margin-top:16px;background:#fbf2dc"><p>هذه النسخة محفوظة في جهازك فقط. لتظهر للجميع، نزّل ملفها وأرسله إلى المشرف على المنصة.</p><button class="btn" data-act="send" data-id="${esc(i.id)}">تنزيل ملف المبادرة</button></div>` : ''}</header>
  <section class="card stack">${sec('نبذة عن المبادرة', 'summary')}${sec('الأهداف', 'goals')}${sec('خطوات التنفيذ', 'steps')}${/^https?:\/\//i.test(i.link) ? `<p><a href="${esc(i.link)}" target="_blank" rel="noopener noreferrer">الشواهد والصور</a></p>` : ''}</section>
  ${text ? `<section class="card stack"><h2>الأثر</h2><p class="pre">${esc(text)}</p></section>` : ''}
  ${results(i).map(({ m, r }) => `<section class="card stack"><div><h2>${esc(m.title || TYPES[m.type][0])}</h2><p class="small muted">${TYPES[m.type][0]}${m.type === 'test' ? '، ' + DESIGNS[m.design][0] : ''}</p></div>${analysisView(m, r, true)}</section>`).join('') || '<section class="card stack"><p>لم تُضف أداة قياس لهذه المبادرة بعد.</p></section>'}
  ${i.next ? `<section class="card">${sec('التوصيات والخطوات القادمة', 'next')}</section>` : ''}</article>`;
}

/* ---------- محرر المبادرة ---------- */
let draft = null, dirty = false, tab = {};
const inp = (path, v, x = '') => `<input data-p="${path}" value="${esc(v)}" ${x}>`;
function gridView(m, k) {
  if (m.type === 'test') {
    const key = m.design !== 'prepost' && tab[k] === 'ctrl' ? 'ctrl' : 'rows', po = m.design === 'postonly', max = num(m.max);
    const c = (r, i, p, l) => { const n = num(r[p]), bad = String(r[p]).trim() && (n == null || n < 0 || n > max); return `<td>${inp(`${k}.${key}.${i}.${p}`, r[p], `inputmode="decimal" aria-label="${l} ${i + 1}" ${bad ? 'class="bad"' : ''}`)}</td>`; };
    return `${m.design !== 'prepost' ? `<div class="row" role="group" aria-label="المجموعة">${[['rows', 'المجموعة التجريبية'], ['ctrl', 'المجموعة الضابطة']].map(([v, t]) => `<button type="button" class="btn ${v === key ? 'pri' : ''}" aria-pressed="${v === key}" data-act="tab" data-k="${k}" data-v="${v}">${t}</button>`).join('')}</div>` : ''}
    <p class="small muted">انسخ الأعمدة من Excel والصقها في أول خانة، أو ارفع ملف xlsx أو csv فيه أعمدة: الاسم، القبلي، البعدي، المجموعة (تجريبية أو ضابطة).</p>
    <div class="row"><label class="btn" tabindex="0">رفع ملف درجات<input type="file" accept=".xlsx,.csv" data-file="grades" data-k="${k}" hidden></label><button type="button" class="btn quiet" data-act="template">تنزيل قالب</button><button type="button" class="btn quiet" data-act="clear-rows" data-k="${k}">مسح الدرجات</button></div>
    <div class="grid"><table><thead><tr><th></th><th>الاسم (اختياري)</th>${po ? '' : '<th>القبلي</th>'}<th>البعدي</th></tr></thead><tbody>${m[key].map((r, i) => `<tr><td class="n">${i + 1}</td><td>${inp(`${k}.${key}.${i}.name`, r.name, `aria-label="اسم الطالب ${i + 1}"`)}</td>${po ? '' : c(r, i, 'pre', 'الدرجة القبلية')}${c(r, i, 'post', 'الدرجة البعدية')}</tr>`).join('')}</tbody></table></div><button type="button" class="btn quiet" data-act="add-rows" data-k="${k}" data-key="${key}" data-n="10">أضف 10 صفوف</button>`;
  }
  const cols = { observation: [['before', 'قبل'], ['after', 'بعد']], interview: [['pos', 'إيجابي'], ['neu', 'محايد'], ['neg', 'سلبي']], survey: Analysis.OPT.map((t, i) => ['c.' + i, t]) }[m.type], first = { observation: 'المعيار', interview: 'المحور', survey: 'العبارة' }[m.type];
  return `<p class="small muted">${{ observation: `اكتب متوسط تقدير الطلبة في كل معيار من 1 إلى ${m.scale}.`, interview: 'صنّف إجابات كل محور، ثم اكتب عدد الآراء في كل اتجاه.', survey: 'اكتب عدد من اختاروا كل إجابة.' }[m.type]}</p><div class="grid q"><table><thead><tr><th></th><th>${first}</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}<th></th></tr></thead><tbody>${m.rows.map((r, i) => `<tr><td class="n">${i + 1}</td><td>${inp(`${k}.rows.${i}.text`, r.text, `aria-label="${first} ${i + 1}"`)}</td>${cols.map(([p, t]) => `<td>${inp(`${k}.rows.${i}.${p}`, p[1] === '.' ? r.c[p[2]] : r[p], `inputmode="decimal" aria-label="${t}، ${first} ${i + 1}"`)}</td>`).join('')}<td><button type="button" class="x" data-act="del-row" data-k="${k}" data-i="${i}" aria-label="حذف الصف ${i + 1}">×</button></td></tr>`).join('')}</tbody></table></div><button type="button" class="btn quiet" data-act="add-rows" data-k="${k}" data-key="rows" data-n="1">أضف صفًا</button>`;
}
const measureView = (m, k) => `<section class="card stack" data-m="${k}"><div class="row sp"><h2>${TYPES[m.type][0]}</h2><button type="button" class="btn del" data-act="del-measure" data-k="${k}">حذف الأداة</button></div>
  <div class="form"><label class="fld"><span>عنوان الأداة</span>${inp(`${k}.title`, m.title, `placeholder="${{ test: 'مثال: اختبار وحدة الكسور', observation: 'مثال: بطاقة ملاحظة التعاون', interview: 'مثال: مقابلة أولياء الأمور', survey: 'مثال: استبانة الرضا' }[m.type]}"`)}</label>
  ${m.type === 'test' ? `<label class="fld"><span>الدرجة العظمى</span>${inp(`${k}.max`, m.max, 'inputmode="decimal"')}</label>` : `<label class="fld"><span>عدد المشاركين</span>${inp(`${k}.n`, m.n, 'inputmode="numeric"')}</label>`}
  ${m.type === 'observation' ? `<label class="fld"><span>مقياس التقدير</span><select data-p="${k}.scale" data-re="1">${['3', '4', '5'].map(s => `<option value="${s}" ${m.scale === s ? 'selected' : ''}>من 1 إلى ${s}</option>`).join('')}</select></label>` : ''}</div>
  ${m.type === 'test' ? `<fieldset><legend>تصميم القياس</legend><div class="pick">${Object.entries(DESIGNS).map(([v, t]) => `<label><input type="radio" name="d${k}" value="${v}" data-p="${k}.design" data-re="1" ${m.design === v ? 'checked' : ''}><b>${t[0]}</b><span>${t[1]}</span></label>`).join('')}</div></fieldset>` : ''}
  ${gridView(m, k)}
  ${m.type === 'interview' ? `<label class="fld"><span>أقوال مختارة</span><textarea rows="3" data-p="${k}.quotes">${esc(m.quotes)}</textarea><small>اكتبها من دون أسماء.</small></label>` : ''}
  <div class="live" id="live${k}">${analysisView(m, Analysis.run(m))}</div></section>`;
function editor() {
  const d = draft, fld = (k, t, x = '', full) => `<label class="fld ${full ? 'full' : ''}"><span>${t}</span>${inp(k, d[k], x)}</label>`, area = (k, t, rows, hint) => `<label class="fld full"><span>${t}</span><textarea rows="${rows}" data-p="${k}">${esc(d[k])}</textarea>${hint ? `<small>${hint}</small>` : ''}</label>`;
  return `<form class="stack-l" id="ed" novalidate><h1>${Store.items.some(i => i.id === d.id) ? 'تعديل المبادرة' : 'مبادرة جديدة'}</h1>
  <section class="card stack"><h2>بيانات المبادرة</h2><div class="form">${fld('title', 'اسم المبادرة', 'required')}${fld('specialty', 'التخصص', 'required list="specs"')}<datalist id="specs">${SPECS.map(s => `<option value="${s}">`).join('')}</datalist>${fld('owner', 'المنفذون')}${fld('period', 'فترة التنفيذ', 'placeholder="مثال: الفصل الأول 2026/2027"')}${fld('target', 'الفئة المستهدفة', 'placeholder="مثال: الصف السابع"')}${fld('count', 'عدد المستفيدين', 'inputmode="numeric"')}${area('summary', 'نبذة عن المبادرة', 3)}${area('goals', 'الأهداف', 2, 'اكتب هدفًا يمكن قياسه، مثل: رفع متوسط الفهم القرائي بمقدار درجتين.')}${area('steps', 'خطوات التنفيذ', 3)}${fld('link', 'رابط الشواهد والصور', 'type="url" dir="ltr" placeholder="https://"', true)}</div></section>
  ${d.measures.map(measureView).join('')}
  <section class="card stack"><h2>${d.measures.length ? 'أضف أداة قياس أخرى' : 'كيف قستم الأثر؟'}</h2><p class="muted">${d.measures.length ? 'اتفاق أكثر من أداة على النتيجة نفسها يعزز الثقة بها.' : 'اختر أداة القياس، ويمكنك إضافة أكثر من واحدة.'} <a href="#/guide">أي أداة تناسبنا؟</a></p><div class="pick">${Object.entries(TYPES).map(([k, t]) => `<button type="button" data-act="add-measure" data-v="${k}"><b>${t[0]}</b><span>${t[1]}</span></button>`).join('')}</div></section>
  <section class="card stack"><h2>صياغة الأثر</h2><div class="live"><p class="pre" id="auto">${esc(autoText())}</p></div><button type="button" class="btn" data-act="use-auto">انسخ الصياغة إلى الخانة لتعديلها</button><div class="form">${area('impact', 'الصياغة المعتمدة', 6, 'إذا تركتها فارغة تظهر الصياغة التلقائية وتتحدث مع البيانات.')}${area('next', 'التوصيات والخطوات القادمة', 3)}</div></section>
  <div class="bar row noprint"><button class="btn pri">حفظ المبادرة</button><button type="button" class="btn quiet" data-act="cancel">إلغاء</button></div></form>`;
}
const autoText = () => Analysis.impactText(draft) || 'ستظهر هنا صياغة الأثر تلقائيًا بعد إدخال بيانات القياس.';
function setPath(p, v) {
  const a = p.split('.'); if (a.length === 1) { draft[a[0]] = v; return; }
  let o = draft.measures[a[0]]; for (const k of a.slice(1, -1)) o = o[k]; o[a.at(-1)] = v;
}
const live = k => { const m = draft.measures[k]; $('#live' + k).innerHTML = analysisView(m, Analysis.run(m)); $('#auto').textContent = autoText(); };
const redraw = (k, focus) => { const s = $(`[data-m="${k}"]`), g = $('.grid', s)?.scrollTop; s.outerHTML = measureView(draft.measures[k], k); $('#auto').textContent = autoText(); const n = $(`[data-m="${k}"]`); if (g) $('.grid', n).scrollTop = g; if (focus) $(focus, n)?.focus(); };

function guide() {
  const row = (...c) => `<tr>${c.map((x, i) => i ? `<td>${x}</td>` : `<th>${x}</th>`).join('')}</tr>`, tb = (h, r) => `<div class="scroll"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${r.join('')}</tbody></table></div>`;
  return `<div class="stack-l"><section class="stack"><h1>كيف نقيس الأثر؟</h1><p>الأثر هو التغير الذي حدث بسبب المبادرة، وليس عدد الأنشطة ولا عدد الحضور. ولقياسه نحتاج إلى مقارنة: قبل وبعد، أو مجموعة شاركت بأخرى لم تشارك.</p></section>
  <section class="card stack"><h2>خطوات القياس</h2><ol class="notes"><li><b>حدد التغير المطلوب</b> بعبارة واحدة: من سيتغير، وفي ماذا، وبأي مقدار.</li><li><b>قِس قبل أن تبدأ.</b> القياس القبلي لا يمكن تعويضه لاحقًا.</li><li><b>اختر مجموعة ضابطة إن أمكن:</b> صف مشابه يدرس المحتوى نفسه من دون المبادرة.</li><li><b>نفّذ المبادرة</b> وسجّل الملاحظات خلالها.</li><li><b>قِس بعدها بالأداة نفسها</b> وفي ظروف مشابهة.</li><li><b>أدخل البيانات في المنصة</b> واقرأ النتيجة مع حدودها.</li></ol></section>
  <section class="card stack"><h2>أي أداة تناسب مبادرتك؟</h2>${tb(['ما تريد قياسه', 'الأداة', 'ما تحتاج إليه'], [row('التحصيل والمعرفة', 'اختبار قبلي وبعدي', 'درجات الطلبة، ويُفضَّل وجود مجموعة ضابطة'), row('السلوك والمهارات العملية', 'الملاحظة', 'بطاقة من 4 إلى 8 معايير واضحة'), row('الأسباب والتجارب الشخصية', 'المقابلة', '6 إلى 12 مشاركًا وأسئلة مفتوحة'), row('الرضا والاتجاهات', 'الاستبانة', 'عبارات قصيرة وعدد كافٍ من المجيبين')])}</section>
  <section class="card stack"><h2>كيف تقرأ نتيجة الاختبار؟</h2>${tb(['المؤشر', 'السؤال الذي يجيب عنه', 'طريقة القراءة'], [row('الدلالة (p)', 'هل يمكن تفسير الفرق بالصدفة؟', 'أقل من 0.05: الفرق دال إحصائيًا'), row('حجم الأثر (d)', 'ما مقدار الفرق؟', 'نحو 0.2 صغير، 0.5 متوسط، 0.8 فأكثر كبير'), row('فترة الثقة 95%', 'ما مدى دقة التقدير؟', 'كلما ضاقت زادت الدقة'), row('نسبة الكسب المعدل لبلاك', 'هل المبادرة فعالة مقارنة بأقصى كسب ممكن؟', '1.2 فأكثر مقبولة، والمدى من 0 إلى 2')])}</section>
  <section class="card stack"><h2>أي اختبار إحصائي تستخدمه المنصة؟</h2>${tb(['التصميم', 'الاختبار'], [row('قبلي وبعدي لمجموعة واحدة', 'اختبار ت لعينتين مرتبطتين'), row('قبلي وبعدي مع مجموعة ضابطة', 'تحليل التباين المصاحب (ANCOVA) لضبط الفروق القبلية'), row('بعدي فقط مع مجموعة ضابطة', 'اختبار ت لعينتين مستقلتين (Welch)')])}</section></div>`;
}

/* ---------- التنقل ---------- */
function login(bad) {
  $('#nav').innerHTML = '<span style="min-height:44px"></span>';
  main.innerHTML = `<form class="card stack login" id="login"><h1>دخول المنصة</h1><label class="fld"><span>رمز المدرسة</span><input type="password" name="code" required autocomplete="current-password"></label>${bad ? `<p role="alert" style="color:var(--bad)">${bad}</p>` : ''}<button class="btn pri">دخول</button></form>`;
  $('input', main).focus();
}
let current = '';
function route() {
  const h = location.hash || '#/';
  if (h === current) return;
  if (dirty && !confirm('لم تحفظ التعديلات. هل تريد الخروج من دون حفظ؟')) { history.replaceState(null, '', current); return; }
  dirty = false; current = h; render(); scrollTo(0, 0);
}
function render() {
  const [, p, raw] = (location.hash || '#/').split('/'); let id = ''; try { id = decodeURIComponent(raw || ''); } catch { }
  const it = Store.items.find(i => i.id === id);
  $('#nav').innerHTML = [['', 'لوحة الأثر'], ['all', 'المبادرات'], ['guide', 'دليل القياس']].map(([k, t]) => `<a href="#/${k}" ${(p || '') === k ? 'aria-current="page"' : ''}>${t}</a>`).join('') + '<a class="btn" href="#/new">أضف مبادرة</a>';
  if (p === 'new' || (p === 'edit' && it)) { draft = p === 'new' ? normalize({}) : structuredClone(it); tab = {}; draft.measures.forEach(m => { if (m.type === 'test') for (const k of ['rows', 'ctrl']) while (m[k].length < 5) m[k].push(blankRow('test')); }); }
  main.innerHTML = p === 'all' ? all() : p === 'guide' ? guide() : p === 'new' || (p === 'edit' && it) ? editor() : p === 'i' && it ? report(it) : p === 'i' || p === 'edit' ? '<div class="card stack"><h1>لم نجد هذه المبادرة</h1><p>ربما حُذفت أو سُجلت في جهاز آخر.</p><a class="btn" href="#/all">كل المبادرات</a></div>' : home();
}
addEventListener('hashchange', route);
addEventListener('beforeunload', e => { if (dirty) e.preventDefault(); });
$('#skip').onclick = e => { e.preventDefault(); main.focus(); };

const actions = {
  print: () => print(),
  examples: () => guard(async () => { for (const e of [...EXAMPLES].reverse()) await Store.save(normalize(e)); render(); }),
  'clear-demo': () => guard(async () => { for (const i of Store.items.filter(i => i.demo)) await Store.remove(i.id); render(); toast('حُذفت الأمثلة'); }),
  delete: b => { const i = Store.items.find(x => x.id === b.dataset.id); if (i && confirm(`هل تريد حذف مبادرة «${i.title}»؟`)) guard(async () => { await Store.remove(i.id); location.hash = '#/all'; toast('حُذفت المبادرة'); }); },
  export: () => download(`مبادرات-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(Store.items, null, 1), 'application/json'),
  send: b => { const i = Store.items.find(x => x.id === b.dataset.id); download(`مبادرة-${i.title.replace(/[\\/:*?"<>|]/g, ' ').slice(0, 60)}.json`, JSON.stringify([nameless(i)], null, 1), 'application/json'); },
  publish: () => { const a = Store.items.filter(i => !i.demo).map(nameless); if (!a.length && !confirm('لا توجد مبادرات غير الأمثلة. هل تريد ملفًا فارغًا؟')) return; download('data.json', JSON.stringify(a, null, 1), 'application/json'); toast(`جُهز الملف وفيه ${a.length} من المبادرات`, 5000); },
  template: () => download('قالب-الدرجات.csv', '\ufeffالاسم,القبلي,البعدي,المجموعة\r\nطالب 1,10,15,تجريبية\r\nطالب 2,11,12,ضابطة\r\n', 'text/csv'),
  tab: b => { tab[b.dataset.k] = b.dataset.v; redraw(+b.dataset.k, `[data-v="${b.dataset.v}"]`); },
  'add-rows': b => { const m = draft.measures[b.dataset.k], k = b.dataset.key, n = m[k].length; m[k].push(...blanks(m.type, +b.dataset.n)); dirty = true; redraw(+b.dataset.k, `[data-p^="${b.dataset.k}.${k}.${n}."]`); },
  'del-row': b => { const m = draft.measures[b.dataset.k]; m.rows.splice(+b.dataset.i, 1); if (!m.rows.length) m.rows.push(blankRow(m.type)); dirty = true; redraw(+b.dataset.k); },
  'clear-rows': b => { if (!confirm('هل تريد مسح درجات المجموعتين في هذه الأداة؟')) return; const m = draft.measures[b.dataset.k]; m.rows = blanks('test', 10); m.ctrl = blanks('test', 10); dirty = true; redraw(+b.dataset.k); },
  'add-measure': b => { draft.measures.push(newMeasure(b.dataset.v)); dirty = true; tab = {}; const k = draft.measures.length - 1; main.innerHTML = editor(); const s = $(`[data-m="${k}"]`); s.scrollIntoView(); $('input', s).focus({ preventScroll: true }); },
  'del-measure': b => { if (!confirm('هل تريد حذف هذه الأداة وبياناتها؟')) return; draft.measures.splice(+b.dataset.k, 1); tab = {}; dirty = true; main.innerHTML = editor(); },
  'use-auto': () => { const t = Analysis.impactText(draft); if (!t) return toast('أدخل بيانات القياس أولًا'); if (draft.impact && draft.impact !== t && !confirm('سيُستبدل النص الموجود في الخانة. هل تريد المتابعة؟')) return; draft.impact = t; $('[data-p="impact"]').value = t; dirty = true; },
  cancel: () => { location.hash = Store.items.some(i => i.id === draft.id) ? '#/i/' + encodeURIComponent(draft.id) : '#/all'; },
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) actions[b.dataset.act](b); });
document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('label.btn')) { e.preventDefault(); $('input', e.target).click(); } });
main.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.filter) { filt[t.dataset.filter] = t.value; $('#list').innerHTML = filtered(); return; }
  if (!t.dataset.p) return;
  dirty = true; setPath(t.dataset.p, t.value);
  const k = t.dataset.p.split('.')[0], m = draft.measures[k];
  if (!t.dataset.p.includes('.')) return;
  if (t.dataset.re) return redraw(+k, t.type === 'radio' ? `[value="${t.value}"]` : 'select');
  if (m.type === 'test' && /\.(pre|post)$/.test(t.dataset.p)) { const n = num(t.value); t.classList.toggle('bad', !!t.value.trim() && (n == null || n < 0 || n > num(m.max))); }
  live(k);
});
main.addEventListener('change', async e => {
  const t = e.target, file = t.files?.[0]; if (!file) return;
  try {
    if (t.dataset.file === 'backup') {
      const a = JSON.parse(await file.text()); if (!Array.isArray(a)) throw 0;
      let added = 0, updated = 0, kept = 0;
      await guard(async () => { for (const i of a.map(normalize).filter(x => x && x.title)) { const old = Store.items.find(x => x.id === i.id); if (old && old.updatedAt >= i.updatedAt) { kept++; continue; } await Store.save({ ...i, rev: old ? old.rev : 0 }, true); old ? updated++ : added++; } render(); toast(`أُضيفت ${added}، حُدّثت ${updated}، بقيت كما هي ${kept}`); });
    } else {
      const k = +t.dataset.k, m = draft.measures[k], r = Importer.map(await Importer.read(file), m.design === 'postonly');
      if (!r.found || !(r.main.length + r.ctrl.length)) return toast('لم نجد أعمدة الدرجات. سمِّ الأعمدة: الاسم، القبلي، البعدي.', 6000);
      if (r.grouped && m.design === 'prepost' && r.ctrl.length) m.design = 'control';
      const key = m.design !== 'prepost' && tab[k] === 'ctrl' && !r.grouped ? 'ctrl' : 'rows';
      if ((m[key].some(x => x.pre || x.post) || (r.grouped && m.ctrl.some(x => x.pre || x.post))) && !confirm('ستُستبدل الدرجات الحالية بدرجات الملف. هل تريد المتابعة؟')) return;
      m[key] = r.main.length ? r.main : blanks('test', 5); if (r.grouped) m.ctrl = r.ctrl.length ? r.ctrl : blanks('test', 5);
      dirty = true; redraw(k); toast(r.grouped ? `التجريبية ${r.main.length}، الضابطة ${r.ctrl.length}` : `أُدخلت درجات ${r.main.length} من الطلبة`);
    }
  } catch { toast('تعذرت قراءة الملف. تأكد من نوعه ثم حاول مرة أخرى.', 6000); } finally { t.value = ''; }
});
main.addEventListener('paste', e => {
  const p = e.target.dataset?.p, text = e.clipboardData.getData('text/plain');
  if (!p || !e.target.closest('.grid') || !/[\t\n]/.test(text.trim())) return;
  e.preventDefault();
  const [k, key, i, ...rest] = p.split('.'), m = draft.measures[k], cols = { test: m.design === 'postonly' ? ['name', 'post'] : ['name', 'pre', 'post'], observation: ['text', 'before', 'after'], interview: ['text', 'pos', 'neu', 'neg'], survey: ['text', 'c.0', 'c.1', 'c.2', 'c.3', 'c.4'] }[m.type], c0 = cols.indexOf(rest.join('.'));
  text.replace(/\r/g, '').replace(/\n+$/, '').split('\n').forEach((line, y) => { const r = +i + y; while (m[key].length <= r) m[key].push(blankRow(m.type)); line.split('\t').forEach((v, x) => { const c = cols[c0 + x]; if (c) setPath(`${k}.${key}.${r}.${c}`, v.trim()); }); });
  dirty = true; redraw(+k);
});
main.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'login') { sessionStorage.setItem(CODE, e.target.code.value.trim()); const b = $('button', e.target); b.disabled = true; b.textContent = 'جارٍ الدخول…'; return Store.load().then(render, x => login(x.status === 401 ? 'الرمز غير صحيح.' : x.status === 429 ? 'محاولات كثيرة. انتظر دقيقة ثم حاول.' : 'تعذر الاتصال بالخادم.')); }
  const miss = ['title', 'specialty'].find(k => !draft[k].trim());
  if (miss) { toast(miss === 'title' ? 'اكتب اسم المبادرة' : 'اختر التخصص'); return $(`[data-p="${miss}"]`).focus(); }
  const btn = $('.bar .pri'); btn.disabled = true;
  guard(async () => {
    const o = structuredClone(draft); o.title = o.title.trim(); o.specialty = o.specialty.trim();
    o.measures.forEach(m => { const full = r => Object.values(r).flat().some(v => String(v).trim()); m.rows = m.rows.filter(full); if (m.ctrl) m.ctrl = m.ctrl.filter(full); if (m.type !== 'test' && !m.rows.length) m.rows = blanks(m.type, 1); });
    const s = await Store.save(o); dirty = false; location.hash = '#/i/' + encodeURIComponent(s.id); toast('حُفظت المبادرة');
  }).finally(() => { btn.disabled = false; });
});
const tip = $('#tip');
document.addEventListener('pointerover', e => { const t = e.target.closest?.('[data-tip]'); if (!t) { tip.hidden = true; return; } tip.textContent = t.dataset.tip; tip.hidden = false; const r = t.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight; tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px'; tip.style.top = (r.top - h - 8 < 0 ? r.bottom + 8 : r.top - h - 8) + 'px'; });
addEventListener('scroll', () => { tip.hidden = true; }, true);

main.innerHTML = '<p class="muted">جارٍ تحميل المبادرات…</p>';
Store.init().then(() => { current = location.hash || '#/'; render(); }, e => e.status === 401 || e.status === 429 ? login() : (main.innerHTML = '<div class="card"><h1>تعذر الاتصال بالخادم</h1><p>أعد تحميل الصفحة بعد قليل.</p></div>'));
