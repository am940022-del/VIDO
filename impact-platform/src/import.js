// قراءة ملفات xlsx و csv محليًا في المتصفح دون مكتبات
const Importer = (() => {
  function delimited(text) {
    text = text.replace(/^\ufeff/, '');
    const first = text.split('\n')[0], sep = first.includes('\t') ? '\t' : first.split(';').length > first.split(',').length ? ';' : ',';
    const rows = [[]]; let cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"' && cell === '') q = true;
      else if (c === sep) { rows.at(-1).push(cell); cell = ''; }
      else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
      else if (c !== '\r') cell += c;
    }
    rows.at(-1).push(cell);
    while (rows.length && rows.at(-1).every(x => !x.trim())) rows.pop();
    return rows;
  }
  async function unzip(buf) {
    const d = new DataView(buf), files = {}; let e = buf.byteLength - 22;
    while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('zip');
    let p = d.getUint32(e + 16, true);
    for (let n = d.getUint16(e + 10, true); n--;) {
      const nl = d.getUint16(p + 28, true), name = new TextDecoder().decode(new Uint8Array(buf, p + 46, nl));
      files[name] = { m: d.getUint16(p + 10, true), size: d.getUint32(p + 20, true), at: d.getUint32(p + 42, true) };
      p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
    }
    return async name => {
      const z = files[name]; if (!z) return null;
      const s = z.at + 30 + d.getUint16(z.at + 26, true) + d.getUint16(z.at + 28, true), raw = new Uint8Array(buf, s, z.size);
      const txt = z.m === 0 ? new TextDecoder().decode(raw) : await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
      return new DOMParser().parseFromString(txt, 'text/xml');
    };
  }
  async function xlsx(buf) {
    const get = await unzip(buf), all = (n, t) => n ? [...n.getElementsByTagNameNS('*', t)] : [];
    const wb = await get('xl/workbook.xml'), rel = await get('xl/_rels/workbook.xml.rels'), sh = all(wb, 'sheet')[0];
    const rid = sh && [...sh.attributes].find(a => a.localName === 'id' && a.prefix)?.value;
    const target = all(rel, 'Relationship').find(x => x.getAttribute('Id') === rid)?.getAttribute('Target') || 'worksheets/sheet1.xml';
    const text = n => all(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const shared = all(await get('xl/sharedStrings.xml'), 'si').map(text);
    const doc = await get(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
    return all(doc, 'row').map(row => {
      const out = [];
      all(row, 'c').forEach((c, i) => {
        const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/), k = ref ? [...ref[0]].reduce((s, ch) => s * 26 + ch.charCodeAt(0) - 64, 0) - 1 : i;
        const v = all(c, 'v')[0]?.textContent ?? '', t = c.getAttribute('t');
        out[k] = t === 's' ? shared[+v] ?? '' : t === 'inlineStr' ? text(c) : v;
      });
      return Array.from(out, x => x ?? '');
    }).filter(r => r.some(x => String(x).trim()));
  }
  // يتعرف على أعمدة: الاسم، القبلي، البعدي، المجموعة
  function map(rows, postOnly) {
    const find = (r, re) => r.findIndex(c => re.test(String(c)));
    const h = rows.slice(0, 15).findIndex(r => r.some(c => /قبل|بعد|\bpre|\bpost/i.test(c)) && r.every(c => Analysis.num(c) == null));
    let body = rows, name, pre, post, group = -1;
    if (h >= 0) { const r = rows[h]; body = rows.slice(h + 1); name = find(r, /اسم|طالب|name|student/i); pre = find(r, /قبل|\bpre/i); post = find(r, /بعد|\bpost/i); group = find(r, /مجموع|group/i); }
    else {
      const w = Math.max(0, ...rows.map(r => r.length)), nums = [];
      name = -1;
      for (let k = 0; k < w; k++) {
        const v = rows.map(r => String(r[k] ?? '').trim()).filter(Boolean), n = v.map(Analysis.num);
        if (!v.length) continue;
        if (n.filter(x => x != null).length < v.length / 2) { if (name < 0) name = k; }
        else nums.push({ k, serial: v.length > 2 && n.every((x, i) => x === n[0] + i) && n[0] === 1 });
      }
      const want = postOnly ? 1 : 2, use = nums.length > want ? nums.filter((x, i) => !(i === 0 && x.serial)) : nums;
      pre = postOnly ? -1 : use[0]?.k ?? -1; post = postOnly ? use[0]?.k ?? -1 : use[1]?.k ?? -1;
    }
    const at = (r, k) => k >= 0 ? String(r[k] ?? '').trim() : '', main = [], ctrl = [];
    for (const r of body) {
      const o = { name: at(r, name), pre: at(r, pre), post: at(r, post) };
      if (!o.name && !o.pre && !o.post) continue;
      (group >= 0 && /ضابط|control/i.test(at(r, group)) ? ctrl : main).push(o);
    }
    return { main, ctrl, grouped: group >= 0, found: post >= 0 && (postOnly || pre >= 0) };
  }
  // Excel العربي قد يحفظ csv بترميز windows-1256
  const decode = b => { try { return new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return new TextDecoder('windows-1256').decode(b); } };
  const read = async file => /\.xlsx$/i.test(file.name) ? xlsx(await file.arrayBuffer()) : delimited(decode(await file.arrayBuffer()));
  return { delimited, read, map };
})();
if (typeof module !== 'undefined') module.exports = Importer;
