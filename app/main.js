'use strict';
process.removeAllListeners('warning'); // nasconde l'avviso "SQLite è sperimentale" su Node 22

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const { execFile } = require('node:child_process');
const store = require('./db');
const csv = require('./csv');
const updates = require('./aggiorna');

const PORT = Number(process.env.PORT || 4173);
const URL_APP = `http://localhost:${PORT}`;
const PUBLIC = path.join(__dirname, 'public');
const { VERSION } = updates; // da versione.json, uguale ad APP_VERSION in public/ui.js
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

const routes = [];
const route = (method, pattern, handler) => routes.push({ method, re: new RegExp(`^${pattern}$`), handler });

route('GET', '/api/bootstrap', () => ({
  version: VERSION,
  settings: store.settings(),
  lossReasons: store.LOSS_REASONS,
  categories: store.all('SELECT * FROM categories ORDER BY name COLLATE NOCASE'),
  suppliers: store.all('SELECT * FROM suppliers ORDER BY name COLLATE NOCASE'),
  customers: store.all(`SELECT c.*, COUNT(s.id) AS sales, COALESCE(SUM(s.total),0) AS spent, MAX(s.ts) AS last
    FROM customers c LEFT JOIN sales s ON s.customer_id=c.id AND s.cancelled_at IS NULL GROUP BY c.id ORDER BY c.name COLLATE NOCASE`),
  products: store.products(),
  boughtFrom: store.boughtFrom(),
  dataDir: store.DATA_DIR,
}));
route('POST', '/api/images', ({ body }) => store.saveImage(body.data));
route('GET', '/api/products/archived', () => store.products({ archived: true }));
route('POST', '/api/products', ({ body }) => store.saveProduct(body));
route('POST', '/api/products/(\\d+)/archive', ({ params, body }) => store.setArchived(params[0], body.archived));

route('POST', '/api/categories', ({ body }) => store.saveSimple('categories', ['name', 'parent_id'], body));
route('POST', '/api/suppliers', ({ body }) => store.saveSimple('suppliers', ['name', 'phone', 'email', 'vat_number', 'address', 'city', 'cap', 'notes'], body));
route('POST', '/api/customers', ({ body }) => store.saveSimple('customers', ['name', 'phone', 'email', 'notes'], body));
route('DELETE', '/api/(categories|suppliers|customers)/(\\d+)', ({ params }) => store.tx(() => {
  store.run(`DELETE FROM ${params[0]} WHERE id=?`, Number(params[1]));
}));

route('POST', '/api/sales', ({ body }) => store.createSale(body));
route('GET', '/api/sales', ({ query }) => store.all(
  `SELECT s.id, s.ts, s.total, s.discount, s.method, s.cancelled_at, c.name AS customer,
     (SELECT group_concat(name || CASE WHEN detail<>'' THEN ' (' || detail || ')' ELSE '' END, ', ') FROM sale_items WHERE sale_id=s.id) AS summary,
     (SELECT COALESCE(SUM(total),0) FROM returns WHERE sale_id=s.id) AS returned
   FROM sales s LEFT JOIN customers c ON c.id=s.customer_id
   WHERE substr(s.ts,1,10) BETWEEN ? AND ? ORDER BY s.id DESC`,
  query.get('from') || '0000-00-00', query.get('to') || '9999-99-99'));
route('GET', '/api/sales/(\\d+)', ({ params }) => store.saleDetail(params[0]));
route('POST', '/api/sales/(\\d+)/return', ({ params, body }) => store.returnSale(params[0], body));
route('POST', '/api/sales/(\\d+)/cancel', ({ params }) => store.cancelSale(params[0]));

route('POST', '/api/purchases', ({ body }) => store.createPurchase(body));
route('GET', '/api/purchases', () => store.all(
  `SELECT pu.*, s.name AS supplier,
     (SELECT group_concat(p.name || ' ×' || replace(rtrim(rtrim(printf('%.3f', i.qty), '0'), '.'), '.', ','), ', ') FROM purchase_items i JOIN variants v ON v.id=i.variant_id
      JOIN products p ON p.id=v.product_id WHERE i.purchase_id=pu.id) AS summary
   FROM purchases pu LEFT JOIN suppliers s ON s.id=pu.supplier_id ORDER BY pu.id DESC LIMIT 500`));

route('POST', '/api/losses', ({ body }) => store.createLoss(body));
route('GET', '/api/inventories', () => store.inventories());
route('POST', '/api/inventories', ({ body }) => store.saveInventory(body));
route('POST', '/api/inventories/(\\d+)/apply', ({ params, body }) => store.applyInventory(params[0], body.selection));
route('GET', '/api/item-stats', () => store.itemStats());
route('GET', '/api/products/(\\d+)/stats', ({ params }) => store.productStats(params[0]));
route('DELETE', '/api/inventories/(\\d+)', ({ params }) => store.deleteInventory(params[0]));
route('GET', '/api/movements', () => store.all(
  `SELECT m.*, p.name, p.unit, v.size, v.color FROM movements m JOIN variants v ON v.id=m.variant_id
   JOIN products p ON p.id=v.product_id ORDER BY m.id DESC LIMIT 500`));

route('GET', '/api/expenses', () => store.all('SELECT * FROM expenses ORDER BY day DESC, id DESC LIMIT 1000'));
route('POST', '/api/expenses', ({ body }) => store.saveExpense(body));
route('DELETE', '/api/expenses/(\\d+)', ({ params }) => store.tx(() => { store.run('DELETE FROM expenses WHERE id=?', Number(params[0])); }));

route('GET', '/api/workshops', () => store.workshops());
route('POST', '/api/workshops', ({ body }) => store.saveWorkshop(body));
route('POST', '/api/workshops/(\\d+)/cancel', ({ params, body }) => store.cancelWorkshop(params[0], body.cancelled));
route('DELETE', '/api/workshops/(\\d+)', ({ params }) => store.deleteWorkshop(params[0]));
route('POST', '/api/bookings', ({ body }) => store.saveBooking(body));
route('POST', '/api/bookings/(\\d+)/cancel', ({ params, body }) => store.cancelBooking(params[0], body.cancelled));
route('POST', '/api/bookings/(\\d+)/pay', ({ params, body }) => store.payBooking(params[0], body));
route('DELETE', '/api/bookings/(\\d+)', ({ params }) => store.deleteBooking(params[0]));
route('GET', '/api/calendar', ({ query }) => store.calendar(query.get('from'), query.get('to')));
route('GET', '/api/arrivals', () => store.arrivals());
route('POST', '/api/events', ({ body }) => store.saveEvent(body));
route('POST', '/api/events/(\\d+)/done', ({ params, body }) => store.eventDone(params[0], body.done));
route('DELETE', '/api/events/(\\d+)', ({ params }) => store.deleteEvent(params[0]));
route('GET', '/api/overview', () => store.overview());

route('GET', '/api/stats', ({ query }) => store.stats(query.get('from'), query.get('to')));
route('GET', '/api/closure', ({ query }) => store.closure(query.get('day')));
route('POST', '/api/closure', ({ body }) => store.saveClosure(body));

route('POST', '/api/settings', ({ body }) => {
  const allowed = ['shop_name', 'shop_address', 'shop_vat', 'shop_phone', 'receipt_footer', 'backup_dir'];
  const dir = store.text(body.backup_dir);
  if (dir && !(path.isAbsolute(dir) && fs.existsSync(dir) && fs.statSync(dir).isDirectory())) {
    store.fail('La cartella per la copia esterna non esiste');
  }
  return store.tx(() => {
    for (const key of allowed) {
      if (key in body) {
        store.run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
          key, store.text(body[key]));
      }
    }
  });
});

route('GET', '/api/update', () => updates.status());
route('POST', '/api/update/check', () => updates.check());
route('POST', '/api/update/install', async () => {
  const out = await updates.install();
  setTimeout(() => shutdown(75), 500); // l'avviatore riparte con la nuova versione
  return out;
});
route('GET', '/api/backups', () => store.listBackups());
route('POST', '/api/backups', () => store.backup('manuale'));
route('POST', '/api/restore', ({ body }) => store.restore(body.name));
route('GET', '/api/backup/download', () => {
  const { name } = store.backup('scaricato');
  return { file: fs.readFileSync(path.join(store.BACKUP_DIR, name)), name, type: 'application/octet-stream' };
});

route('GET', '/api/export/(products|sales|movements)', ({ params }) => ({
  file: csv.exportCsv(params[0]), name: `${params[0]}-${store.now().slice(0, 10)}.csv`, type: 'text/csv; charset=utf-8',
}));
route('POST', '/api/import/products', ({ body }) => csv.importProducts(body.csv));

function send(res, status, data, headers = {}) {
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:",
    ...headers,
  });
  res.end(data);
}
const json = (res, status, data) => send(res, status, JSON.stringify(data ?? { ok: true }), { 'Content-Type': 'application/json' });

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 10e6) { reject(new store.UserError('File troppo grande')); req.destroy(); }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks)) : {}); }
      catch { reject(new store.UserError('Richiesta non valida')); }
    });
  });
}

const server = http.createServer(async (req, res) => {
  try {
    // Solo questo computer: rifiuta nomi host diversi e richieste partite da altri siti.
    if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return send(res, 403, 'Vietato');
    const url = new URL(req.url, URL_APP);
    if (url.pathname.startsWith('/api/')) {
      if (req.method !== 'GET' && req.headers['x-gestionale'] !== '1') return send(res, 403, 'Vietato');
      if (req.headers['sec-fetch-site'] === 'cross-site') return send(res, 403, 'Vietato');
      for (const r of routes) {
        const m = r.method === req.method && url.pathname.match(r.re);
        if (!m) continue;
        const body = req.method === 'POST' ? await readBody(req) : {};
        const out = await r.handler({ params: m.slice(1), query: url.searchParams, body });
        if (out?.file !== undefined) {
          return send(res, 200, out.file, { 'Content-Type': out.type, 'Content-Disposition': `attachment; filename="${out.name}"` });
        }
        return json(res, 200, out);
      }
      return json(res, 404, { error: 'Non trovato' });
    }
    if (url.pathname.startsWith('/immagini/')) {
      const name = url.pathname.slice('/immagini/'.length);
      const image = store.IMAGE_NAME.test(name) && path.join(store.IMAGE_DIR, name);
      if (!image || !fs.existsSync(image)) return send(res, 404, 'Non trovato');
      return send(res, 200, fs.readFileSync(image), { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=31536000, immutable' });
    }
    const file = path.join(PUBLIC, url.pathname === '/' ? 'index.html' : path.basename(url.pathname));
    if (!fs.existsSync(file)) return send(res, 404, 'Non trovato');
    return send(res, 200, fs.readFileSync(file), { 'Content-Type': `${TYPES[path.extname(file)] || 'text/plain'}; charset=utf-8` });
  } catch (e) {
    if (e instanceof store.UserError) return json(res, 400, { error: e.message });
    console.error(e);
    return json(res, 500, { error: 'Errore interno: ' + e.message });
  }
});

function openBrowser() {
  if (process.env.NO_BROWSER) return;
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_APP]]
    : process.platform === 'darwin' ? ['open', [URL_APP]] : ['xdg-open', [URL_APP]];
  execFile(cmd, args, () => {});
}

function safeBackup(tag) {
  try {
    const { extraError } = store.backup(tag);
    if (extraError) console.error(extraError);
  } catch (e) { console.error('Backup non riuscito:', e.message); }
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Il gestionale risulta già aperto. Vai su ${URL_APP}`);
    openBrowser();
    setTimeout(() => process.exit(0), 1000);
  } else throw e;
});

server.listen(PORT, '127.0.0.1', () => {
  safeBackup('avvio');
  updates.autoCheck();
  process.send?.('pronto');
  setInterval(() => { if (store.isDirty()) safeBackup('auto'); }, 60 * 60 * 1000).unref();
  console.log(`\nGestionale avviato: ${URL_APP}\nDati salvati in: ${store.DATA_DIR}\nLascia aperta questa finestra mentre lavori.\n`);
  openBrowser();
});

function shutdown(code = 0) {
  if (store.isDirty()) safeBackup('chiusura');
  store.close();
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => shutdown());
process.on('disconnect', () => shutdown()); // l'avviatore è stato chiuso
