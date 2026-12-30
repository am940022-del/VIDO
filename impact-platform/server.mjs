// خادم مشترك بلا مكتبات: صفحة واحدة + ملف بيانات JSON، ومحمي برمز المدرسة
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { timingSafeEqual, createHash } from 'node:crypto';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CODE = process.env.SCHOOL_CODE || '', PORT = +process.env.PORT || 3000;
if (CODE.length < 8) { console.error('Set SCHOOL_CODE (8 characters or more) before starting.'); process.exit(1); }
const FILE = process.env.DATA_FILE || fileURLToPath(new URL('./data/initiatives.json', import.meta.url));
const page = readFileSync(new URL('./dist/index.html', import.meta.url));
mkdirSync(dirname(FILE), { recursive: true });
let db = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { items: {}, deleted: [] };
const commit = next => { writeFileSync(FILE + '.tmp', JSON.stringify(next), { mode: 0o600 }); renameSync(FILE + '.tmp', FILE); db = next; };

const hash = s => createHash('sha256').update(s).digest(), want = hash(CODE);
let fails = [];
const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(JSON.stringify(body)); };
async function body(req) {
  const parts = []; let n = 0;
  for await (const c of req) { n += c.length; if (n > 2e6) throw Object.assign(new Error(), { status: 413 }); parts.push(c); }
  try { return JSON.parse(Buffer.concat(parts)); } catch { throw Object.assign(new Error(), { status: 400 }); }
}
createServer(async (req, res) => {
  try {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/' && req.method === 'GET') { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'self'; base-uri 'none'; form-action 'self'" }); return res.end(page); }
    if (path === '/api/health') return send(res, 200, { app: 'impact' });
    if (!path.startsWith('/api/')) return send(res, 404, {});
    fails = fails.filter(t => t > Date.now() - 60000);
    let code = ''; try { code = decodeURIComponent(req.headers['x-school-code'] || ''); } catch { }
    if (!timingSafeEqual(hash(code), want)) { // الرمز الصحيح لا يتأثر بمحاولات غيره
      if (fails.length >= 30) return send(res, 429, {});
      if (code) fails.push(Date.now());
      return send(res, 401, {});
    }
    if (path === '/api/initiatives' && req.method === 'GET') return send(res, 200, Object.values(db.items));
    const id = path.match(/^\/api\/initiatives\/([\w-]{1,64})$/)?.[1];
    if (!id || id === '__proto__') return send(res, 404, {});
    if (req.method === 'PUT') {
      const o = await body(req);
      if (!o || typeof o !== 'object' || Array.isArray(o) || typeof o.title !== 'string' || !o.title.trim()) return send(res, 400, {});
      const old = Object.hasOwn(db.items, id) ? db.items[id] : null;
      if (old && old.rev !== o.rev) return send(res, 409, {});
      const saved = { ...o, id, rev: (old?.rev || 0) + 1, updatedAt: Date.now() };
      commit({ ...db, items: { ...db.items, [id]: saved } });
      return send(res, 200, saved);
    }
    if (req.method === 'DELETE') { // يبقى المحذوف في ملف البيانات لاسترجاعه عند الخطأ
      if (Object.hasOwn(db.items, id)) { const { [id]: gone, ...items } = db.items; commit({ items, deleted: [...db.deleted, { ...gone, deletedAt: Date.now() }].slice(-200) }); }
      return send(res, 200, {});
    }
    send(res, 405, {});
  } catch (e) { if (!e.status) console.error(e); send(res, e.status || 500, {}); }
}).listen(PORT, () => console.log('http://localhost:' + PORT));
