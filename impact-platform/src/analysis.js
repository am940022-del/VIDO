// تحويل بيانات كل أداة قياس إلى نتائج ونص عربي للأثر
const Analysis = (() => {
  const S = typeof Stats !== 'undefined' ? Stats : require('./stats.js');
  const num = v => {
    if (typeof v === 'number') return Number.isFinite(v) ? v : null;
    const s = String(v ?? '').trim().replace(/[٠-٩]/g, d => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/[٫,،]/g, '.').replace(/[−–]/g, '-');
    return s !== '' && /^-?\d*\.?\d+$|^-?\d+\.$/.test(s) ? Number(s) : null;
  };
  const f = (x, k = 2) => { if (x == null || !Number.isFinite(x)) return '—'; const s = String(+Math.abs(x).toFixed(k)); return (x < 0 && +s !== 0 ? '\u200e-' : '') + s; };
  const pText = p => p < 0.001 ? 'أقل من 0.001' : f(p, 3);
  const BANDS = [['أ', 90, '90–100%'], ['ب', 80, '80–89%'], ['ج', 65, '65–79%'], ['د', 50, '50–64%'], ['هـ', 0, 'أقل من 50%']];
  const bands = (a, max) => {
    const c = BANDS.map(() => 0);
    a.forEach(x => c[BANDS.findIndex(b => x / max * 100 >= b[1])]++);
    return c.map(k => k / a.length * 100);
  };
  const thin = msg => ({ ok: false, msg });

  function clean(rows, need, max) {
    const out = []; let missing = 0, invalid = 0;
    for (const r of rows || []) {
      const raw = need.map(k => String(r[k] ?? '').trim());
      if (raw.every(x => x === '') && !String(r.name ?? '').trim()) continue;
      const v = need.map(k => num(r[k]));
      if (v.some((x, i) => raw[i] !== '' && (x == null || x < 0 || x > max))) invalid++;
      else if (v.some(x => x == null)) missing++;
      else out.push(Object.fromEntries(need.map((k, i) => [k, v[i]])));
    }
    return { rows: out, missing, invalid };
  }

  function test(m) {
    const max = num(m.max);
    if (!(max > 0)) return thin('حدد الدرجة العظمى للاختبار أولًا.');
    const need = m.design === 'postonly' ? ['post'] : ['pre', 'post'];
    const E = clean(m.rows, need, max), C = m.design === 'prepost' ? null : clean(m.ctrl, need, max);
    const excluded = { missing: E.missing + (C ? C.missing : 0), invalid: E.invalid + (C ? C.invalid : 0) };
    if (E.rows.length < 3 || (C && C.rows.length < 3))
      return { ...thin(C ? 'أدخل درجات 3 طلبة على الأقل في كل مجموعة ليظهر التحليل.' : 'أدخل الدرجتين القبلية والبعدية لثلاثة طلبة على الأقل ليظهر التحليل.'), excluded };
    const col = (g, k) => g.rows.map(r => r[k]);
    const post = col(E, 'post'), r = { ok: true, type: 'test', design: m.design, max, excluded, notes: [] };
    r.exp = { post: S.describe(post), bandsPost: bands(post, max) };
    if (need[0] === 'pre') {
      const pre = col(E, 'pre');
      Object.assign(r.exp, { pre: S.describe(pre), bandsPre: bands(pre, max), within: S.paired(pre, post), pairs: E.rows });
      r.exp.improved = E.rows.filter(x => x.post > x.pre).length;
      r.exp.blake = S.blake(r.exp.pre.mean, r.exp.post.mean, max);
    }
    if (C) {
      const cp = col(C, 'post');
      r.ctrl = { post: S.describe(cp), bandsPost: bands(cp, max) };
      if (need[0] === 'pre') {
        const c0 = col(C, 'pre'), e0 = col(E, 'pre');
        Object.assign(r.ctrl, { pre: S.describe(c0), bandsPre: bands(c0, max), within: S.paired(c0, cp) });
        r.ctrl.blake = S.blake(r.ctrl.pre.mean, r.ctrl.post.mean, max);
        r.baseline = S.welch(e0, c0);
        r.main = S.ancova(e0, post, c0, cp);
      } else r.main = S.welch(post, cp);
    } else r.main = r.exp.within;
    if (!r.main) return { ...thin('الدرجات متطابقة ولا يوجد بينها تباين، فلا يمكن إجراء الاختبار الإحصائي. راجع البيانات المدخلة.'), excluded };

    const q = r.main, sig = q.p < 0.05, up = q.diff > 0;
    r.level = S.level(q.d);
    r.verdict = !sig ? 'none' : up ? 'pos' : 'neg';
    r.headline = !sig ? 'لم يثبت فرق دال إحصائيًا' : up ? `تحسّن دال إحصائيًا، وحجم الأثر ${r.level}` : `تراجع دال إحصائيًا، وحجم الأثر ${r.level}`;
    const n = r.exp.post.n, a = r.exp, c = r.ctrl;
    const effect = `وحجم الأثر ${r.level} (d\u00a0=\u00a0${f(q.d)})`;
    if (m.design === 'prepost') {
      r.text = `طُبّق الاختبار قبل المبادرة وبعدها على ${n} من الطلبة، فتغيّر متوسط الدرجات من ${f(a.pre.mean)} إلى ${f(a.post.mean)} من أصل ${f(max)}، أي بفرق ${f(q.diff)} درجة. ` +
        `${sig ? 'وهذا الفرق دال إحصائيًا' : 'وهذا الفرق غير دال إحصائيًا'} عند مستوى 0.05 (قيمة ت = ${f(q.t)}، درجات الحرية = ${f(q.df)}، الدلالة = ${pText(q.p)})، ${effect}. وارتفعت درجات ${a.improved} من أصل ${n}.`;
      r.limit = 'لا توجد مجموعة ضابطة، لذلك قد يعود جزء من التغير إلى التدريس المعتاد أو إلى ألفة الاختبار، وليس إلى المبادرة وحدها.';
    } else if (m.design === 'control') {
      r.text = `قورنت المجموعة التجريبية (${n}) بالمجموعة الضابطة (${c.post.n}). تغيّر متوسط التجريبية من ${f(a.pre.mean)} إلى ${f(a.post.mean)}، ومتوسط الضابطة من ${f(c.pre.mean)} إلى ${f(c.post.mean)}، من أصل ${f(max)}. ` +
        `وبعد ضبط الفروق في الاختبار القبلي بتحليل التباين المصاحب بلغ الفرق بين المجموعتين ${f(q.diff)} درجة ${q.diff >= 0 ? 'لصالح التجريبية' : 'لصالح الضابطة'}، وهو ${sig ? 'دال إحصائيًا' : 'غير دال إحصائيًا'} عند مستوى 0.05 (قيمة ف = ${f(q.F)}، الدلالة = ${pText(q.p)})، ${effect}.`;
      r.limit = 'وجود مجموعة ضابطة يقوّي نسبة الأثر إلى المبادرة. وإذا لم يُوزَّع الطلبة عشوائيًا فتبقى فروق أخرى بين المجموعتين محتملة.';
      if (r.baseline && r.baseline.p < 0.05) r.notes.push(`المجموعتان غير متكافئتين في الاختبار القبلي (الدلالة = ${pText(r.baseline.p)}). ضُبط الفرق إحصائيًا، لكن تُفسَّر النتيجة بحذر.`);
      if (q.slopesP < 0.05) r.notes.push('يختلف الأثر باختلاف مستوى الطالب القبلي (ميول الانحدار غير متجانسة)، فالفرق المعروض متوسط عام لا ينطبق على جميع المستويات.');
    } else {
      r.text = `قورنت درجات الاختبار البعدي للمجموعة التجريبية (${n}) بالمجموعة الضابطة (${c.post.n})، فبلغ المتوسطان ${f(a.post.mean)} و${f(c.post.mean)} من أصل ${f(max)}، بفرق ${f(q.diff)} درجة. ` +
        `وهذا الفرق ${sig ? 'دال إحصائيًا' : 'غير دال إحصائيًا'} عند مستوى 0.05 (قيمة ت = ${f(q.t)}، درجات الحرية = ${f(q.df, 1)}، الدلالة = ${pText(q.p)})، ${effect}.`;
      r.limit = 'لا يوجد اختبار قبلي، لذلك لا يمكن التأكد من أن المجموعتين كانتا متكافئتين قبل المبادرة.';
    }
    if (!sig) r.notes.push('عدم الدلالة لا يعني انعدام الأثر؛ قد يكون عدد الطلبة قليلًا أو مدة التطبيق قصيرة.');
    if (sig && up && a.blake != null && a.blake < 1.2) r.notes.push(`نسبة الكسب المعدل لبلاك (${f(a.blake)}) أقل من الحد المقبول 1.2: التحسن مثبت إحصائيًا، لكن ما زال هناك مجال كبير للوصول إلى الدرجة العظمى.`);
    if (n < 15 || (c && c.post.n < 15)) r.notes.push('حجم العينة صغير (أقل من 15 في مجموعة واحدة على الأقل)، فالنتيجة أولية.');
    return r;
  }

  function observation(m) {
    const scale = num(m.scale) || 5, bad = v => v != null && (v < 1 || v > scale);
    let invalid = 0;
    const rows = (m.rows || []).filter(r => String(r.text || '').trim()).map(r => ({ text: r.text, before: num(r.before), after: num(r.after) }))
      .filter(r => { if (bad(r.before) || bad(r.after)) { invalid++; return false; } return r.before != null && r.after != null; });
    const excluded = { missing: 0, invalid };
    if (!rows.length) return { ...thin(`أدخل معيارًا واحدًا على الأقل مع متوسط التقدير قبل المبادرة وبعدها (من 1 إلى ${scale}).`), excluded };
    const b = S.mean(rows.map(r => r.before)), a = S.mean(rows.map(r => r.after)), up = rows.filter(r => r.after > r.before).length;
    const best = [...rows].sort((x, y) => (y.after - y.before) - (x.after - x.before))[0];
    const flat = Math.abs(a - b) < 0.005;
    return { ok: true, type: 'observation', rows, scale, before: b, after: a, up, excluded, notes: [], verdict: flat ? 'none' : a > b ? 'pos' : 'neg',
      headline: flat ? 'لم يتغير متوسط الملاحظة' : `${a > b ? 'ارتفع' : 'انخفض'} متوسط الملاحظة من ${f(b)} إلى ${f(a)} من ${scale}`,
      text: `${num(m.n) ? `شملت الملاحظة ${f(num(m.n))} من الطلبة. ` : ''}تغيّر المتوسط العام لبطاقة الملاحظة من ${f(b)} إلى ${f(a)} من أصل ${scale}، وتحسّن ${up} من أصل ${rows.length} من المعايير.${best.after > best.before ? ` وكان أكبر تحسن في معيار «${best.text}» بفرق ${f(best.after - best.before)}.` : ''}`,
      limit: 'هذه مقارنة وصفية بلا اختبار دلالة. ويزيد الثقة بها أن يلاحظ شخصان بالبطاقة نفسها.' };
  }

  function interview(m) {
    const rows = (m.rows || []).filter(r => String(r.text || '').trim()).map(r => { const c = ['pos', 'neu', 'neg'].map(k => Math.max(0, num(r[k]) || 0)); return { text: r.text, c, total: S.sum(c) }; }).filter(r => r.total);
    if (!rows.length) return thin('أدخل محورًا واحدًا على الأقل مع عدد الآراء الإيجابية والمحايدة والسلبية.');
    const t = [0, 1, 2].map(i => S.sum(rows.map(r => r.c[i]))), all = S.sum(t), pct = t.map(x => x / all * 100);
    const top = [...rows].sort((x, y) => y.c[0] / y.total - x.c[0] / x.total)[0], low = [...rows].sort((x, y) => y.c[2] / y.total - x.c[2] / x.total)[0];
    return { ok: true, type: 'interview', rows, pct, all, notes: [], verdict: pct[0] >= 60 ? 'pos' : pct[2] > pct[0] ? 'neg' : 'none', headline: `${f(pct[0], 0)}% من الآراء إيجابية`,
      text: `${num(m.n) ? `أُجريت المقابلات مع ${f(num(m.n))} من المشاركين. ` : ''}توزعت ${f(all)} من الآراء المصنفة بين ${f(pct[0], 0)}% إيجابية و${f(pct[1], 0)}% محايدة و${f(pct[2], 0)}% سلبية. وكان المحور الأعلى إيجابية «${top.text}»${low.c[2] ? `، والأكثر حاجة إلى المتابعة «${low.text}»` : ''}.`,
      limit: 'نتائج المقابلات تفسر كيف حدث الأثر ولماذا، ولا تقيس مقداره. يُستحسن دعمها باختبار أو ملاحظة.' };
  }

  const OPT = ['أوافق بشدة', 'أوافق', 'محايد', 'لا أوافق', 'لا أوافق بشدة'];
  function survey(m) {
    const rows = (m.rows || []).filter(r => String(r.text || '').trim()).map(r => {
      const c = [0, 1, 2, 3, 4].map(i => Math.max(0, num((r.c || [])[i]) || 0)), total = S.sum(c);
      return { text: r.text, c, total, mean: total ? S.sum(c.map((k, i) => k * (5 - i))) / total : 0 };
    }).filter(r => r.total);
    if (!rows.length) return thin('أدخل عبارة واحدة على الأقل مع عدد المجيبين عن كل خيار.');
    const avg = S.mean(rows.map(r => r.mean)), agree = S.sum(rows.map(r => r.c[0] + r.c[1])) / S.sum(rows.map(r => r.total)) * 100;
    const lv = avg >= 4.2 ? 'مرتفع جدًا' : avg >= 3.4 ? 'مرتفع' : avg >= 2.6 ? 'متوسط' : avg >= 1.8 ? 'منخفض' : 'منخفض جدًا';
    const s = [...rows].sort((x, y) => y.mean - x.mean);
    return { ok: true, type: 'survey', rows, avg, agree, notes: [], verdict: avg >= 3.4 ? 'pos' : avg < 2.6 ? 'neg' : 'none', headline: `مستوى الموافقة ${lv}: ${f(avg)} من 5`,
      text: `بلغ المتوسط العام للاستبانة ${f(avg)} من 5 بمستوى ${lv}، وبلغت نسبة الموافقة ${f(agree, 0)}%. وأعلى العبارات «${s[0].text}» بمتوسط ${f(s[0].mean)}${s.length > 1 ? `، وأدناها «${s[s.length - 1].text}» بمتوسط ${f(s[s.length - 1].mean)}` : ''}.`,
      limit: 'تقيس الاستبانة آراء المشاركين ورضاهم، ولا تقيس تعلّمهم مباشرة.' };
  }

  const run = m => ({ test, observation, interview, survey })[m.type](m);
  function impactText(ini) {
    const rs = (ini.measures || []).map(run).filter(r => r.ok);
    if (!rs.length) return '';
    const pos = rs.filter(r => r.verdict === 'pos').length;
    const out = rs.map(r => r.text);
    if (rs.length > 1) out.push(pos === rs.length ? `واتفقت أدوات القياس كلها (${rs.length}) على اتجاه إيجابي، وهذا يعزز الثقة بالنتيجة.` : `ولم تتفق أدوات القياس كلها؛ فقد أشارت ${pos} من أصل ${rs.length} إلى نتيجة إيجابية، ويحتاج الاختلاف إلى تفسير.`);
    out.push('حدود النتيجة: ' + [...new Set(rs.map(r => r.limit))].join(' '));
    return out.join('\n\n');
  }
  return { num, f, pText, run, impactText, BANDS, OPT };
})();
if (typeof module !== 'undefined') module.exports = Analysis;
