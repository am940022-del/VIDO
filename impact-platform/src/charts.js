// رسوم HTML متجاوبة. كل علامة تحمل data-tip لعرض القيمة عند المرور أو اللمس
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const Charts = (() => {
  const f = Analysis.f, f1 = x => f(x, 1);
  const legend = a => `<div class="lg">${a.map(([c, t]) => `<span><i class="${c}"></i>${t}</span>`).join('')}</div>`;
  function columns({ groups, max, unit = '', ticks = 4, label }) {
    const y = v => Math.max(0, Math.min(100, v / max * 100));
    return `<div class="plot" role="img" aria-label="${esc(label)}">${Array.from({ length: ticks + 1 }, (_, i) => `<div class="g" style="bottom:${i / ticks * 100}%"><span>${f1(max * i / ticks)}${unit}</span></div>`).join('')}<div class="cols">${groups.map(g => `<div class="grp">${g.bars.map(b => {
      const lo = b.half ? y(b.v - b.half) : 0, hi = b.half ? y(b.v + b.half) : 0, h = y(b.v) || 0.01;
      const tip = `${b.name}: ${f(b.v)}${unit}${b.half ? `\nفترة الثقة 95%: ${f(Math.max(0, b.v - b.half))} إلى ${f(Math.min(max, b.v + b.half))}` : ''}`;
      return `<div class="col ${b.c}" style="height:${h}%" data-tip="${esc(tip)}">${b.half ? `<span class="w" style="bottom:${lo / h * 100}%;height:${(hi - lo) / h * 100}%"></span>` : ''}${b.show ? `<b style="${b.half ? `bottom:${hi / h * 100}%` : ''}">${f1(b.v)}</b>` : ''}</div>`;
    }).join('')}</div>`).join('')}</div></div><div class="xl">${groups.map(g => `<span>${esc(g.name)}</span>`).join('')}</div>`;
  }
  const bars = (d, k, c, name) => ({ v: d.mean, half: d.half, c, name, show: true });
  function means(r) {
    const E = r.exp, C = r.ctrl, g = [], lg = [];
    if (E.pre) {
      g.push({ name: C ? 'التجريبية' : 'متوسط الدرجات', bars: [bars(E.pre, 0, 'c-bl', 'القبلي'), bars(E.post, 0, 'c-b', 'البعدي')] });
      lg.push(['c-bl', C ? 'التجريبية: قبلي' : 'قبلي'], ['c-b', C ? 'التجريبية: بعدي' : 'بعدي']);
      if (C) { g.push({ name: 'الضابطة', bars: [bars(C.pre, 0, 'c-gl', 'القبلي'), bars(C.post, 0, 'c-g', 'البعدي')] }); lg.push(['c-gl', 'الضابطة: قبلي'], ['c-g', 'الضابطة: بعدي']); }
    } else {
      g.push({ name: 'التجريبية', bars: [bars(E.post, 0, 'c-b', 'التجريبية')] }, { name: 'الضابطة', bars: [bars(C.post, 0, 'c-g', 'الضابطة')] });
      lg.push(['c-b', 'التجريبية: بعدي'], ['c-g', 'الضابطة: بعدي']);
    }
    return `<h3>متوسط الدرجات من ${f(r.max)}</h3>${legend(lg)}${columns({ groups: g, max: r.max, label: 'متوسط الدرجات، والقيم في جدول التفاصيل' })}<p class="small muted">الخط العمودي فوق كل عمود يمثل فترة الثقة 95%.</p>`;
  }
  function levels(r) {
    const E = r.exp, C = r.ctrl, two = E.bandsPre ? [[E.bandsPre, 'c-bl', 'قبلي'], [E.bandsPost, 'c-b', 'بعدي']] : [[E.bandsPost, 'c-b', 'التجريبية'], [C.bandsPost, 'c-g', 'الضابطة']];
    const top = Math.max(25, Math.ceil(Math.max(...two.flatMap(t => t[0])) / 20) * 20);
    return `<h3>توزيع مستويات التحصيل${E.pre && C ? ' (التجريبية)' : ''}</h3>${legend(two.map(t => [t[1], t[2]]))}${columns({ max: top, unit: '%', label: 'نسبة الطلبة في كل مستوى تحصيل', groups: Analysis.BANDS.map((b, i) => ({ name: b[0], bars: two.map(t => ({ v: t[0][i], c: t[1], name: `المستوى ${b[0]} (${b[2]})، ${t[2]}` })) })) })}<p class="small muted">أ: 90% فأكثر، ب: 80–89، ج: 65–79، د: 50–64، هـ: أقل من 50.</p>`;
  }
  function pairs(r) {
    if (!r.exp.pairs) return '';
    const p = [...r.exp.pairs].sort((a, b) => (b.post - b.pre) - (a.post - a.pre)), shown = p.slice(0, 60), x = v => v / r.max * 100;
    return `<div><h3>تغيّر كل طالب${r.ctrl ? ' في المجموعة التجريبية' : ''}: ارتفعت درجات ${r.exp.improved} من أصل ${p.length}</h3>${legend([['c-bl', 'قبلي'], ['c-b', 'بعدي']])}<p class="small muted">مرتّبون من الأكثر تحسنًا إلى الأقل، والمحور من 0 (يسارًا) إلى ${f(r.max)} (يمينًا). لا تظهر الأسماء حفاظًا على الخصوصية.</p>
    <div class="pairs">${shown.map((q, i) => `<div class="pair" data-tip="${esc(`قبلي ${f(q.pre)}، بعدي ${f(q.post)}\nالتغير ${f(q.post - q.pre)}`)}"><span>${i + 1}</span><div class="ax"><i class="ci" style="left:${x(Math.min(q.pre, q.post))}%;width:${x(Math.abs(q.post - q.pre))}%"></i><i class="pt a" style="left:${x(q.pre)}%"></i><i class="pt" style="left:${x(q.post)}%"></i></div></div>`).join('')}</div>${p.length > 60 ? `<p class="small muted">يظهر أول 60 من أصل ${p.length}. التحليل يشمل الجميع.</p>` : ''}</div>`;
  }
  function forest(items) { // items: {id,title,sub,r}
    const lo = Math.min(-0.5, ...items.map(i => i.r.main.dLo)), hi = Math.max(1.5, ...items.map(i => i.r.main.dHi)), a = Math.max(-2, Math.floor(lo * 2) / 2), b = Math.min(4, Math.ceil(hi * 2) / 2);
    const x = v => Math.max(0, Math.min(100, (v - a) / (b - a) * 100)), step = b - a > 3 ? 1 : 0.5, tk = [];
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) tk.push(v);
    const grid = tk.map(v => `<i class="v ${v === 0 ? 'z' : ''}" style="left:${x(v)}%"></i>`).join('');
    return `<div class="lg"><span><i class="c-b" style="border-radius:50%"></i>مع مجموعة ضابطة</span><span><i style="border-radius:50%;box-shadow:inset 0 0 0 3px var(--blue)"></i>من دون مجموعة ضابطة</span></div>
    ${items.map(({ id, title, sub, r }) => { const q = r.main; return `<a class="fr" href="#/i/${encodeURIComponent(id)}"><div class="t">${esc(title)}<span>${esc(sub)}، ${r.verdict === 'none' ? 'غير دال' : 'أثر ' + r.level}</span></div><div class="ax" data-tip="${esc(`حجم الأثر d = ${f(q.d)}\nفترة الثقة 95%: ${f(q.dLo)} إلى ${f(q.dHi)}`)}">${grid}<i class="ci" style="left:${x(q.dLo)}%;width:${x(q.dHi) - x(q.dLo)}%"></i><i class="pt ${r.ctrl ? '' : 'o'}" style="left:${x(q.d)}%"></i></div></a>`; }).join('')}
    <div class="fr"><div class="t"></div><div class="ax" style="height:28px">${tk.map(v => `<span class="tk" style="left:${x(v)}%">${f1(v)}</span>`).join('')}</div></div>
    <p class="small muted">كل نقطة تمثل حجم الأثر (d)، والخط فترة الثقة 95%. إذا عبَر الخط الصفر فالأثر غير مؤكد. نحو 0.2 صغير، و0.5 متوسط، و0.8 فأكثر كبير. تميل المبادرات التي بلا مجموعة ضابطة إلى إظهار أثر أكبر، فلا تُقارن بغيرها مباشرة.</p>`;
  }
  const line = (t, v, tracks) => `<div><div class="l"><span>${esc(t)}</span><b>${v}</b></div>${tracks}</div>`;
  const seg = (parts, names, cls, total) => `<div class="trk">${parts.map((v, i) => v ? `<i class="${cls[i]}" style="flex:${v}" data-tip="${esc(`${names[i]}: ${f(v)} (${f(v / total * 100, 0)}%)`)}"></i>` : '').join('')}</div>`;
  const one = (v, max, c, n) => `<div class="trk"><i class="${c}" style="width:${v / max * 100}%;border-radius:4px 0 0 4px" data-tip="${esc(`${n}: ${f(v)}`)}"></i></div>`;
  const obs = r => `<h3>متوسط كل معيار من ${r.scale}</h3>${legend([['c-bl', 'قبل'], ['c-b', 'بعد']])}<div class="hb">${r.rows.map(q => line(q.text, `من ${f(q.before)} إلى ${f(q.after)}`, one(q.before, r.scale, 'c-bl', 'قبل') + one(q.after, r.scale, 'c-b', 'بعد'))).join('')}</div>`;
  const inter = r => `<h3>اتجاه الآراء في كل محور</h3>${legend([['c-b', 'إيجابي'], ['c-n', 'محايد'], ['c-r', 'سلبي']])}<div class="hb">${r.rows.map(q => line(q.text, `${f(q.c[0] / q.total * 100, 0)}% إيجابي`, seg(q.c, ['إيجابي', 'محايد', 'سلبي'], ['c-b', 'c-n', 'c-r'], q.total))).join('')}</div>`;
  const surv = r => { const cl = ['c-b', 'c-bl', 'c-n', 'c-o', 'c-r']; return `<h3>توزيع الإجابات على كل عبارة</h3>${legend(cl.map((c, i) => [c, Analysis.OPT[i]]))}<div class="hb">${r.rows.map(q => line(q.text, `${f(q.mean)} من 5`, seg(q.c, Analysis.OPT, cl, q.total))).join('')}</div>`; };
  const count = a => { const m = Math.max(...a.map(x => x[1])); return `<div class="hb">${a.map(([t, n]) => line(t, n, one(n, m, 'c-b', t))).join('')}</div>`; };
  return { means, levels, pairs, forest, obs, inter, surv, count };
})();
