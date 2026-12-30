// محرك التحليل الإحصائي — دوال صِرفة بلا اعتماد على الواجهة
const Stats = (() => {
  const sum = a => a.reduce((s, x) => s + x, 0);
  const mean = a => sum(a) / a.length;
  const variance = a => { const m = mean(a); return sum(a.map(x => (x - m) ** 2)) / (a.length - 1); };
  const sd = a => Math.sqrt(variance(a));

  function logGamma(x) {
    const c = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.001208650973866179, -0.000005395239384953];
    let y = x, s = 1.000000000190015;
    const t = x + 5.5 - (x + 0.5) * Math.log(x + 5.5);
    for (const k of c) s += k / ++y;
    return -t + Math.log(2.5066282746310005 * s / x);
  }
  function betacf(a, b, x) {
    const tiny = 1e-300;
    let c = 1, d = 1 - (a + b) * x / (a + 1);
    d = 1 / (Math.abs(d) < tiny ? tiny : d);
    let h = d;
    for (let m = 1; m <= 500; m++) {
      let k = m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m));
      d = 1 + k * d; c = 1 + k / c;
      d = 1 / (Math.abs(d) < tiny ? tiny : d); c = Math.abs(c) < tiny ? tiny : c;
      h *= d * c;
      k = -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1));
      d = 1 + k * d; c = 1 + k / c;
      d = 1 / (Math.abs(d) < tiny ? tiny : d); c = Math.abs(c) < tiny ? tiny : c;
      const del = d * c; h *= del;
      if (Math.abs(del - 1) < 1e-14) break;
    }
    return h;
  }
  function ibeta(a, b, x) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
    return x < (a + 1) / (a + b + 2) ? bt * betacf(a, b, x) / a : 1 - bt * betacf(b, a, 1 - x) / b;
  }
  const tP = (t, df) => ibeta(df / 2, 0.5, df / (df + t * t));           // دلالة ثنائية الطرف
  const fP = (F, d1, d2) => ibeta(d2 / 2, d1 / 2, d2 / (d2 + d1 * F));
  function tCrit(df, alpha = 0.05) {
    let lo = 0, hi = 1000;
    for (let i = 0; i < 100; i++) { const m = (lo + hi) / 2; tP(m, df) > alpha ? lo = m : hi = m; }
    return (lo + hi) / 2;
  }
  const describe = a => {
    const m = mean(a), s = sd(a);
    return { n: a.length, mean: m, sd: s, min: Math.min(...a), max: Math.max(...a), half: tCrit(a.length - 1) * s / Math.sqrt(a.length) };
  };
  // الفرق + الخطأ المعياري => اختبار ت وفترة ثقة وحجم أثر معياري
  function finish(kind, diff, se, df, unit) {
    if (!(se > 1e-10) || !(unit > 1e-10)) return null;
    const t = diff / se, h = tCrit(df) * se;
    return { kind, diff, se, df, t, p: tP(t, df), lo: diff - h, hi: diff + h, d: diff / unit, dLo: (diff - h) / unit, dHi: (diff + h) / unit, eta2: t * t / (t * t + df) };
  }
  function paired(pre, post) {
    const g = post.map((x, i) => x - pre[i]);
    return finish('paired', mean(g), sd(g) / Math.sqrt(g.length), g.length - 1, Math.sqrt((variance(pre) + variance(post)) / 2));
  }
  const pooledSd = (a, b) => Math.sqrt(((a.length - 1) * variance(a) + (b.length - 1) * variance(b)) / (a.length + b.length - 2));
  function welch(a, b) {
    const x = variance(a) / a.length, y = variance(b) / b.length;
    return finish('welch', mean(a) - mean(b), Math.sqrt(x + y), (x + y) ** 2 / (x * x / (a.length - 1) + y * y / (b.length - 1)), pooledSd(a, b));
  }
  // تحليل التباين المصاحب: مقارنة البعدي بعد ضبط أثر القبلي
  function ancova(x1, y1, x2, y2) {
    const S = (u, v) => { const a = mean(u), b = mean(v); return sum(u.map((k, i) => (k - a) * (v[i] - b))); };
    const xx1 = S(x1, x1), xx2 = S(x2, x2), xy1 = S(x1, y1), xy2 = S(x2, y2), yy = S(y1, y1) + S(y2, y2);
    const xx = xx1 + xx2, N = x1.length + x2.length;
    if (!(xx > 1e-10)) return null;
    const slope = (xy1 + xy2) / xx, sse = yy - (xy1 + xy2) ** 2 / xx, df = N - 3, dx = mean(x1) - mean(x2);
    const r = finish('ancova', mean(y1) - mean(y2) - slope * dx, Math.sqrt(sse / df * (1 / x1.length + 1 / x2.length + dx * dx / xx)), df, pooledSd(y1, y2));
    if (!r) return null;
    const grand = mean([...x1, ...x2]);
    r.F = r.t ** 2; r.slope = slope;
    r.adj1 = mean(y1) - slope * (mean(x1) - grand);
    r.adj2 = mean(y2) - slope * (mean(x2) - grand);
    if (xx1 > 1e-10 && xx2 > 1e-10 && N > 5) { // تجانس ميول الانحدار
      const sep = yy - xy1 ** 2 / xx1 - xy2 ** 2 / xx2;
      if (sep > 1e-10) r.slopesP = fP(Math.max(0, sse - sep) / (sep / (N - 4)), 1, N - 4);
    }
    return r;
  }
  // نسبة الكسب المعدل لبلاك (المدى 0–2، والحد المقبول 1.2)
  const blake = (pre, post, max) => pre < max ? (post - pre) / (max - pre) + (post - pre) / max : null;
  const level = d => { const a = Math.abs(d); return a >= 0.8 ? 'كبير' : a >= 0.5 ? 'متوسط' : a >= 0.2 ? 'صغير' : 'ضئيل'; };
  return { sum, mean, sd, describe, paired, welch, ancova, blake, level, tP, fP, tCrit };
})();
if (typeof module !== 'undefined') module.exports = Stats;
