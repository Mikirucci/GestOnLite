'use strict';
// Database e logica del negozio. Importi in centesimi (interi), quantità con max 3 decimali.
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

// Con gli aggiornamenti il codice può stare in "versioni/N": la cartella principale la indica l'avviatore.
const BASE_DIR = process.env.GESTIONALE_BASE || path.join(__dirname, '..');
const DATA_DIR = path.resolve(process.env.GESTIONALE_DATI || path.join(BASE_DIR, 'dati'));
const DB_FILE = path.join(DATA_DIR, 'gestionale.db');
const BACKUP_DIR = path.join(DATA_DIR, 'backup');
const KEEP_BACKUPS = 60;
const IMAGE_DIR = path.join(DATA_DIR, 'immagini');
const IMAGE_NAME = /^[a-f0-9]{40}\.jpg$/;

const SCHEMA = `
CREATE TABLE settings(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE categories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL);
CREATE TABLE suppliers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, vat_number TEXT, notes TEXT);
CREATE TABLE customers(id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT, email TEXT, notes TEXT);
CREATE TABLE products(
  id INTEGER PRIMARY KEY, name TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  brand TEXT, description TEXT, unit TEXT NOT NULL DEFAULT 'pz',
  price INTEGER NOT NULL DEFAULT 0, cost INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 22,
  archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE variants(
  id INTEGER PRIMARY KEY, product_id INTEGER NOT NULL REFERENCES products(id),
  size TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '', barcode TEXT UNIQUE,
  price INTEGER, stock REAL NOT NULL DEFAULT 0, min_stock REAL NOT NULL DEFAULT 0,
  archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE movements(
  id INTEGER PRIMARY KEY, variant_id INTEGER NOT NULL REFERENCES variants(id), ts TEXT NOT NULL,
  type TEXT NOT NULL, qty REAL NOT NULL, unit_cost INTEGER NOT NULL DEFAULT 0, note TEXT, ref INTEGER);
CREATE TABLE sales(
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, subtotal INTEGER NOT NULL, discount INTEGER NOT NULL, total INTEGER NOT NULL,
  method TEXT NOT NULL, cash INTEGER NOT NULL DEFAULT 0, card INTEGER NOT NULL DEFAULT 0, other INTEGER NOT NULL DEFAULT 0,
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL, note TEXT, cancelled_at TEXT, request_id TEXT UNIQUE);
CREATE TABLE sale_items(
  id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), variant_id INTEGER NOT NULL REFERENCES variants(id),
  name TEXT NOT NULL, detail TEXT, unit TEXT NOT NULL, qty REAL NOT NULL, unit_price INTEGER NOT NULL,
  discount INTEGER NOT NULL, net INTEGER NOT NULL, unit_cost INTEGER NOT NULL, vat INTEGER NOT NULL,
  returned REAL NOT NULL DEFAULT 0);
CREATE TABLE returns(id INTEGER PRIMARY KEY, sale_id INTEGER NOT NULL REFERENCES sales(id), ts TEXT NOT NULL,
  total INTEGER NOT NULL, method TEXT NOT NULL, note TEXT);
CREATE TABLE return_items(id INTEGER PRIMARY KEY, return_id INTEGER NOT NULL REFERENCES returns(id),
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id), qty REAL NOT NULL, amount INTEGER NOT NULL, restock INTEGER NOT NULL);
CREATE TABLE purchases(id INTEGER PRIMARY KEY, ts TEXT NOT NULL, supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL,
  doc TEXT, total INTEGER NOT NULL, note TEXT);
CREATE TABLE purchase_items(id INTEGER PRIMARY KEY, purchase_id INTEGER NOT NULL REFERENCES purchases(id),
  variant_id INTEGER NOT NULL REFERENCES variants(id), qty REAL NOT NULL, unit_cost INTEGER NOT NULL);
CREATE TABLE expenses(id INTEGER PRIMARY KEY, day TEXT NOT NULL, category TEXT, description TEXT, amount INTEGER NOT NULL);
CREATE TABLE closures(day TEXT PRIMARY KEY, opening INTEGER NOT NULL, counted INTEGER NOT NULL, expected INTEGER NOT NULL,
  note TEXT, ts TEXT NOT NULL);
CREATE INDEX i_mov ON movements(variant_id, ts);
CREATE INDEX i_sales ON sales(ts);
CREATE INDEX i_items ON sale_items(sale_id);
CREATE INDEX i_var ON variants(product_id);
`;

let db;
let dirty = false;
let inode;

// Se la cartella "dati" viene spostata o sostituita a programma aperto, si scriverebbe in un file fantasma.
function assertData() {
  let now;
  try { now = fs.statSync(DB_FILE).ino; } catch { now = null; }
  if (now !== inode) {
    fail('La cartella dei dati è stata spostata o sostituita mentre il gestionale era aperto. Chiudi il gestionale e riaprilo.');
  }
}

function open() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  db = new DatabaseSync(DB_FILE);
  // FULL + fullfsync: ogni vendita è su disco prima di rispondere, anche se salta la corrente.
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA fullfsync=ON; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  const version = db.prepare('PRAGMA user_version').get().user_version;
  inode = fs.statSync(DB_FILE).ino;
  if (version === 0) tx(() => { db.exec(SCHEMA); db.exec('PRAGMA user_version=1'); });
  // Prima di cambiare un database già in uso se ne salva una copia.
  if (version > 0 && version < 6) backup('prima-aggiornamento');
  if (version < 2) {
    tx(() => {
      db.exec('ALTER TABLE products ADD COLUMN image TEXT; ALTER TABLE variants ADD COLUMN image TEXT; PRAGMA user_version=2');
    });
  }
  if (version < 3) {
    tx(() => {
      db.exec(`CREATE TABLE inventories(id INTEGER PRIMARY KEY, name TEXT NOT NULL, filters TEXT NOT NULL, items TEXT NOT NULL,
        created_at TEXT NOT NULL, updated_at TEXT NOT NULL, applied_at TEXT); PRAGMA user_version=3`);
    });
  }
  if (version < 4) {
    // Per le righe già esistenti la data è certa solo se c'è la giacenza iniziale, scritta quando la riga è nata.
    // Le altre restano senza data: meglio "non registrata" che una data inventata.
    tx(() => {
      db.exec(`ALTER TABLE suppliers ADD COLUMN address TEXT; ALTER TABLE suppliers ADD COLUMN city TEXT; ALTER TABLE suppliers ADD COLUMN cap TEXT;
        ALTER TABLE products ADD COLUMN updated_at TEXT; ALTER TABLE variants ADD COLUMN created_at TEXT; ALTER TABLE variants ADD COLUMN updated_at TEXT;
        UPDATE variants SET created_at = (SELECT MIN(ts) FROM movements m WHERE m.variant_id=variants.id AND m.type='iniziale');
        PRAGMA user_version=4`);
    });
  }
  if (version < 5) {
    // Solo aggiunte: se si torna alla versione precedente, quella continua a funzionare con questo database.
    tx(() => {
      db.exec(`CREATE TABLE workshops(id INTEGER PRIMARY KEY, title TEXT NOT NULL, image TEXT, description TEXT, dates TEXT NOT NULL,
          place TEXT, teacher TEXT, capacity INTEGER, price INTEGER NOT NULL DEFAULT 0, vat INTEGER NOT NULL DEFAULT 22,
          product_id INTEGER NOT NULL REFERENCES products(id), created_at TEXT NOT NULL, updated_at TEXT, cancelled_at TEXT);
        CREATE TABLE bookings(id INTEGER PRIMARY KEY, workshop_id INTEGER NOT NULL REFERENCES workshops(id), first_name TEXT NOT NULL, last_name TEXT,
          phone TEXT, email TEXT, contact TEXT, note TEXT, price INTEGER, created_at TEXT NOT NULL, cancelled_at TEXT);
        CREATE TABLE booking_payments(sale_id INTEGER PRIMARY KEY REFERENCES sales(id), booking_id INTEGER NOT NULL REFERENCES bookings(id));
        CREATE TABLE events(id INTEGER PRIMARY KEY, type TEXT NOT NULL, day TEXT NOT NULL, time TEXT, title TEXT NOT NULL, note TEXT,
          supplier_id INTEGER REFERENCES suppliers(id) ON DELETE SET NULL, purchase_id INTEGER REFERENCES purchases(id),
          created_at TEXT NOT NULL, done_at TEXT);
        ALTER TABLE expenses ADD COLUMN workshop_id INTEGER REFERENCES workshops(id);
        CREATE INDEX i_bookings ON bookings(workshop_id);
        CREATE INDEX i_payments ON booking_payments(booking_id);
        CREATE INDEX i_events ON events(day);
        PRAGMA user_version=5`);
    });
  }
  // Gli iscritti ai workshop diventano anche clienti, compresi quelli già inseriti.
  if (version < 6) {
    tx(() => {
      db.exec('ALTER TABLE bookings ADD COLUMN customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL');
      for (const b of db.prepare('SELECT * FROM bookings ORDER BY id').all()) linkCustomer(b);
      db.exec('PRAGMA user_version=6');
    });
  }
}

const all = (sql, ...a) => db.prepare(sql).all(...a);
const get = (sql, ...a) => db.prepare(sql).get(...a);
const run = (sql, ...a) => db.prepare(sql).run(...a);

function tx(fn) {
  assertData();
  db.exec('BEGIN IMMEDIATE');
  try {
    const out = fn();
    db.exec('COMMIT');
    dirty = true;
    return out;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}

class UserError extends Error {}
const fail = (msg) => { throw new UserError(msg); };

const pad = (n) => String(n).padStart(2, '0');
function now(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
const text = (v, max = 500) => String(v ?? '').trim().slice(0, max);
const money = (v, label = 'Importo') => {
  const n = Math.round(Number(v ?? 0));
  if (!Number.isFinite(n) || n < 0) fail(`${label} non valido`);
  return n;
};
const round3 = (n) => Math.round(n * 1000) / 1000;
const quantity = (v, { zero = false } = {}) => {
  const n = round3(Number(v));
  if (!Number.isFinite(n) || n < 0 || (!zero && n === 0)) fail('Quantità non valida');
  return n;
};
const idOrNull = (v) => (v ? Number(v) : null);

// ---------- backup ----------
function settings() {
  return Object.fromEntries(all('SELECT key, value FROM settings').map((r) => [r.key, r.value]));
}

// Le foto hanno per nome la loro impronta e non cambiano mai: basta copiare quelle nuove.
function copyImages(target) {
  fs.mkdirSync(target, { recursive: true });
  for (const n of fs.readdirSync(IMAGE_DIR)) {
    const to = path.join(target, n);
    if (IMAGE_NAME.test(n) && !fs.existsSync(to)) fs.copyFileSync(path.join(IMAGE_DIR, n), to);
  }
}

function saveImage(dataUrl) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl || '');
  const bytes = match && Buffer.from(match[1], 'base64');
  if (!bytes || bytes[0] !== 0xff || bytes[1] !== 0xd8) fail('Immagine non valida');
  if (bytes.length > 3e6) fail('Immagine troppo grande');
  assertData();
  const name = crypto.createHash('sha1').update(bytes).digest('hex') + '.jpg';
  fs.mkdirSync(IMAGE_DIR, { recursive: true });
  fs.writeFileSync(path.join(IMAGE_DIR, name), bytes, { flush: true });
  dirty = true;
  return { name };
}
const imageName = (v) => (IMAGE_NAME.test(v || '') ? v : null);

function backup(tag = 'auto') {
  assertData();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  copyImages(path.join(BACKUP_DIR, 'immagini'));
  const d = new Date();
  const stamp = now(d).replace(/[-:]/g, '').replace(' ', '-');
  let name = `gestionale-${stamp}-${tag}.db`;
  for (let i = 2; fs.existsSync(path.join(BACKUP_DIR, name)); i++) name = `gestionale-${stamp}-${tag}-${i}.db`;
  const file = path.join(BACKUP_DIR, name);
  db.prepare('VACUUM INTO ?').run(file);
  dirty = false;
  const old = listBackups().slice(KEEP_BACKUPS);
  for (const b of old) fs.rmSync(path.join(BACKUP_DIR, b.name), { force: true });
  let extraError = null;
  const extra = settings().backup_dir;
  if (extra) {
    try {
      fs.copyFileSync(file, path.join(extra, name));
      copyImages(path.join(extra, 'immagini'));
    }
    catch (e) { extraError = `Copia nella cartella esterna non riuscita: ${e.code || e.message}`; }
  }
  return { name, extraError };
}

function listBackups() {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  return fs.readdirSync(BACKUP_DIR)
    .filter((n) => /^gestionale-[\w-]+\.db$/.test(n))
    .map((n) => {
      const s = fs.statSync(path.join(BACKUP_DIR, n));
      return { name: n, size: s.size, date: now(s.mtime) };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

function copyBackImages() {
  const from = path.join(BACKUP_DIR, 'immagini');
  if (!fs.existsSync(from)) return;
  for (const n of fs.readdirSync(from)) {
    const to = path.join(IMAGE_DIR, n);
    if (IMAGE_NAME.test(n) && !fs.existsSync(to)) fs.copyFileSync(path.join(from, n), to);
  }
}

function restore(name) {
  if (!listBackups().some((b) => b.name === name)) fail('Backup non trovato');
  const source = path.join(BACKUP_DIR, name);
  const check = new DatabaseSync(source, { readOnly: true });
  const ok = check.prepare('PRAGMA integrity_check').get().integrity_check === 'ok';
  check.close();
  if (!ok) fail('Il file di backup è danneggiato');
  // Copia in un file temporaneo prima: la rotazione del backup di sicurezza potrebbe cancellare l'originale.
  const tmp = DB_FILE + '.ripristino';
  fs.copyFileSync(source, tmp);
  backup('prima-del-ripristino');
  db.close();
  for (const s of ['-wal', '-shm']) fs.rmSync(DB_FILE + s, { force: true });
  fs.renameSync(tmp, DB_FILE);
  copyBackImages();
  open();
}

// ---------- anagrafiche ----------
function saveSimple(table, fields, body) {
  const values = fields.map((f) => (f === 'parent_id' ? idOrNull(body[f]) : text(body[f])));
  if (!values[0]) fail('Il nome è obbligatorio');
  return tx(() => {
    if (body.id) {
      if (table === 'categories' && Number(body.parent_id) === Number(body.id)) fail('Una categoria non può contenere se stessa');
      run(`UPDATE ${table} SET ${fields.map((f) => `${f}=?`).join(',')} WHERE id=?`, ...values, Number(body.id));
      return { id: Number(body.id) };
    }
    const r = run(`INSERT INTO ${table}(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`, ...values);
    return { id: Number(r.lastInsertRowid) };
  });
}

// ---------- prodotti ----------
function ean13(variantId) {
  const base = '20' + String(variantId).padStart(10, '0'); // prefisso 20: codici interni al negozio
  const sum = [...base].reduce((s, d, i) => s + Number(d) * (i % 2 ? 3 : 1), 0);
  return base + ((10 - (sum % 10)) % 10);
}

function move(variantId, type, qty, unitCost, note, ref) {
  run('INSERT INTO movements(variant_id, ts, type, qty, unit_cost, note, ref) VALUES(?,?,?,?,?,?,?)',
    variantId, now(), type, qty, unitCost, note || null, ref ?? null);
  run('UPDATE variants SET stock = ROUND(stock + ?, 3) WHERE id=?', qty, variantId);
}

const variantById = (id) => get(
  `SELECT v.*, p.name, p.unit, p.vat, p.cost, COALESCE(v.price, p.price) AS sell_price, p.archived AS p_archived
   FROM variants v JOIN products p ON p.id = v.product_id WHERE v.id = ?`, Number(id)) || fail('Articolo non trovato');

function saveProductInTx(body) {
  const name = text(body.name, 200);
  if (!name) fail('Il nome del prodotto è obbligatorio');
  const unit = ['pz', 'm', 'kg', 'servizio'].includes(body.unit) ? body.unit : 'pz';
  const vat = Number(body.vat ?? 22);
  if (!(vat >= 0 && vat <= 100)) fail('IVA non valida');
  const cost = money(body.cost, 'Costo');
  const values = [name, idOrNull(body.category_id), idOrNull(body.supplier_id), text(body.brand, 100),
    text(body.description, 2000), unit, money(body.price, 'Prezzo'), cost, vat, imageName(body.image)];
  let id = idOrNull(body.id);
  const previous = id ? get('SELECT * FROM products WHERE id=?', id) : null;
  if (id) {
    run(`UPDATE products SET name=?, category_id=?, supplier_id=?, brand=?, description=?, unit=?, price=?, cost=?, vat=?, image=?,
         archived=0 WHERE id=?`, ...values, id);
    const fields = ['name', 'category_id', 'supplier_id', 'brand', 'description', 'unit', 'price', 'cost', 'vat', 'image'];
    if (previous && fields.some((f, n) => (previous[f] ?? '') !== (values[n] ?? ''))) run('UPDATE products SET updated_at=? WHERE id=?', now(), id);
  } else {
    id = Number(run(`INSERT INTO products(name, category_id, supplier_id, brand, description, unit, price, cost, vat, image, created_at)
         VALUES(?,?,?,?,?,?,?,?,?,?,?)`, ...values, now()).lastInsertRowid);
  }
  const list = body.variants?.length ? body.variants : [{}];
  const keep = new Set();
  const seen = new Set();
  for (const v of list) {
    const size = text(v.size, 40);
    const color = text(v.color, 40);
    const key = `${size}|${color}`.toLowerCase();
    if (seen.has(key)) fail(`Variante ripetuta: ${size} ${color}`);
    seen.add(key);
    const barcode = text(v.barcode, 64) || null;
    if (barcode) {
      const other = get('SELECT p.name FROM variants v JOIN products p ON p.id=v.product_id WHERE v.barcode=? AND v.id IS NOT ?',
        barcode, idOrNull(v.id));
      if (other) fail(`Il codice ${barcode} è già usato da "${other.name}"`);
    }
    const price = v.price === null || v.price === undefined || v.price === '' ? null : money(v.price, 'Prezzo variante');
    const min = quantity(v.min_stock || 0, { zero: true });
    let vid = idOrNull(v.id);
    const before = vid ? get('SELECT * FROM variants WHERE id=? AND product_id=?', vid, id) : null;
    if (vid) {
      if (!before) fail('Variante non valida');
      run('UPDATE variants SET size=?, color=?, barcode=?, price=?, min_stock=?, archived=0 WHERE id=?',
        size, color, barcode, price, min, vid);
    } else {
      vid = Number(run('INSERT INTO variants(product_id, size, color, barcode, price, min_stock, created_at) VALUES(?,?,?,?,?,?,?)',
        id, size, color, barcode, price, min, now()).lastInsertRowid);
      // Una riga aggiunta a un prodotto esistente conta come modifica del prodotto.
      if (previous) run('UPDATE products SET updated_at=? WHERE id=?', now(), id);
      const initial = quantity(v.initial || 0, { zero: true });
      if (initial && unit !== 'servizio') move(vid, 'iniziale', initial, cost, 'Giacenza iniziale');
    }
    // Quantità corretta a mano: resta scritta nei movimenti.
    if (before && unit !== 'servizio' && (v.stock ?? '') !== '') {
      const fix = round3(quantity(v.stock, { zero: true }) - before.stock);
      if (fix) {
        move(vid, 'rettifica', fix, cost, 'Correzione dalla scheda prodotto');
        run('UPDATE products SET updated_at=? WHERE id=?', now(), id);
      }
    }
    if (!barcode) {
      let code = ean13(vid);
      for (let n = 1; get('SELECT 1 FROM variants WHERE barcode=? AND id<>?', code, vid); n++) code = ean13(vid + n * 1e7);
      run('UPDATE variants SET barcode=? WHERE id=?', code, vid);
    }
    run('UPDATE variants SET image=? WHERE id=?', imageName(v.image), vid);
    if (before) {
      const after = get('SELECT * FROM variants WHERE id=?', vid);
      if (['size', 'color', 'barcode', 'price', 'min_stock', 'image', 'stock'].some((f) => before[f] !== after[f])) {
        run('UPDATE variants SET updated_at=? WHERE id=?', now(), vid);
      }
    }
    keep.add(vid);
  }
  // Le varianti tolte si archiviano (lo storico resta) e liberano il codice a barre.
  for (const v of all('SELECT id FROM variants WHERE product_id=? AND archived=0', id)) {
    if (!keep.has(v.id)) run('UPDATE variants SET archived=1, barcode=NULL WHERE id=?', v.id);
  }
  return { id };
}
const saveProduct = (body) => tx(() => saveProductInTx(body));

function products({ archived = false } = {}) {
  const rows = all(`SELECT p.*, c.name AS category FROM products p LEFT JOIN categories c ON c.id=p.category_id
                    WHERE p.archived=? AND p.id NOT IN (SELECT product_id FROM workshops) ORDER BY p.name COLLATE NOCASE`, archived ? 1 : 0);
  const byProduct = new Map(rows.map((p) => [p.id, Object.assign(p, { variants: [] })]));
  for (const v of all('SELECT * FROM variants WHERE archived=0 ORDER BY id')) byProduct.get(v.product_id)?.variants.push(v);
  return rows;
}

const setArchived = (id, value) => tx(() => { run('UPDATE products SET archived=? WHERE id=?', value ? 1 : 0, Number(id)); });

// ---------- vendite ----------
const createSale = (body) => tx(() => createSaleInTx(body));
function createSaleInTx(body) {
  const lines = body.items || [];
  if (!lines.length) fail('Il carrello è vuoto');
  const requestId = text(body.request_id, 64) || null;
  {
    // Un doppio clic o un invio ripetuto non deve registrare due vendite.
    const done = requestId && get('SELECT id FROM sales WHERE request_id=?', requestId);
    if (done) return saleDetail(done.id);
    const items = lines.map((l) => {
      const v = variantById(l.variant_id);
      const qty = quantity(l.qty);
      const unitPrice = money(l.unit_price ?? v.sell_price, 'Prezzo');
      const gross = Math.round(unitPrice * qty);
      const discount = money(l.discount, 'Sconto');
      if (discount > gross) fail(`Lo sconto su "${v.name}" supera il prezzo`);
      return { v, qty, unitPrice, discount, net: gross - discount };
    });
    const subtotal = items.reduce((s, i) => s + i.net, 0);
    const discount = money(body.discount, 'Sconto');
    if (discount > subtotal) fail('Lo sconto supera il totale');
    const total = subtotal - discount;
    // Lo sconto sul totale si divide tra le righe, così resi e statistiche per categoria tornano al centesimo.
    let before = 0;
    let given = 0;
    for (const i of items) {
      before += i.net;
      const upTo = subtotal ? Math.round((discount * before) / subtotal) : 0;
      i.net -= upTo - given;
      given = upTo;
    }
    const method = ['contanti', 'carta', 'misto', 'altro'].includes(body.method) ? body.method : fail('Scegli il metodo di pagamento');
    let cash = 0, card = 0, other = 0;
    if (method === 'contanti') cash = total;
    else if (method === 'carta') card = total;
    else if (method === 'altro') other = total;
    else {
      cash = money(body.cash, 'Contanti');
      if (cash > total) fail('I contanti superano il totale');
      card = total - cash;
    }
    const saleId = Number(run(`INSERT INTO sales(ts, subtotal, discount, total, method, cash, card, other, customer_id, note, request_id)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, now(), subtotal, discount, total, method, cash, card, other,
      idOrNull(body.customer_id), text(body.note), requestId).lastInsertRowid);
    for (const i of items) {
      const detail = [i.v.size, i.v.color].filter(Boolean).join(' / ');
      run(`INSERT INTO sale_items(sale_id, variant_id, name, detail, unit, qty, unit_price, discount, net, unit_cost, vat)
           VALUES(?,?,?,?,?,?,?,?,?,?,?)`, saleId, i.v.id, i.v.name, detail, i.v.unit, i.qty, i.unitPrice, i.discount,
        i.net, i.v.cost, i.v.vat);
      if (i.v.unit !== 'servizio') move(i.v.id, 'vendita', -i.qty, i.v.cost, null, saleId);
    }
    return saleDetail(saleId);
  }
}

function saleDetail(id) {
  const sale = get(`SELECT s.*, c.name AS customer FROM sales s LEFT JOIN customers c ON c.id=s.customer_id WHERE s.id=?`,
    Number(id)) || fail('Vendita non trovata');
  sale.items = all('SELECT * FROM sale_items WHERE sale_id=? ORDER BY id', sale.id);
  sale.returns = all('SELECT * FROM returns WHERE sale_id=? ORDER BY id', sale.id);
  return sale;
}

function returnSale(id, body) {
  return tx(() => {
    const sale = saleDetail(id);
    if (sale.cancelled_at) fail('La vendita è annullata');
    const method = ['contanti', 'carta', 'altro', 'buono'].includes(body.method) ? body.method : fail('Scegli come rimborsi');
    const chosen = [];
    for (const r of body.items || []) {
      if (!Number(r.qty)) continue;
      const item = sale.items.find((i) => i.id === Number(r.sale_item_id)) || fail('Riga non trovata');
      const qty = quantity(r.qty);
      if (qty > round3(item.qty - item.returned)) fail(`Stai rendendo più di quanto venduto: ${item.name}`);
      const amount = Math.round((item.net * (item.returned + qty)) / item.qty) - Math.round((item.net * item.returned) / item.qty);
      item.returned = round3(item.returned + qty);
      chosen.push({ item, qty, amount, restock: r.restock !== false });
    }
    if (!chosen.length) fail('Indica cosa viene reso');
    const total = chosen.reduce((s, c) => s + c.amount, 0);
    const returnId = Number(run('INSERT INTO returns(sale_id, ts, total, method, note) VALUES(?,?,?,?,?)',
      sale.id, now(), total, method, text(body.note)).lastInsertRowid);
    for (const c of chosen) {
      run('INSERT INTO return_items(return_id, sale_item_id, qty, amount, restock) VALUES(?,?,?,?,?)',
        returnId, c.item.id, c.qty, c.amount, c.restock ? 1 : 0);
      run('UPDATE sale_items SET returned=? WHERE id=?', c.item.returned, c.item.id);
      if (c.restock && c.item.unit !== 'servizio') move(c.item.variant_id, 'reso', c.qty, c.item.unit_cost, 'Reso cliente', sale.id);
    }
    return saleDetail(sale.id);
  });
}

function cancelSale(id) {
  return tx(() => {
    const sale = saleDetail(id);
    if (sale.cancelled_at) fail('Vendita già annullata');
    if (sale.returns.length) fail('Questa vendita ha dei resi: non si può annullare');
    run('UPDATE sales SET cancelled_at=? WHERE id=?', now(), sale.id);
    for (const i of sale.items) {
      if (i.unit !== 'servizio') move(i.variant_id, 'annullo', i.qty, i.unit_cost, 'Vendita annullata', sale.id);
    }
    return saleDetail(sale.id);
  });
}

// ---------- magazzino e acquisti ----------
function createPurchase(body) {
  if (!body.items?.length) fail('Aggiungi almeno un articolo');
  return tx(() => {
    const items = body.items.map((l) => ({ v: variantById(l.variant_id), qty: quantity(l.qty), cost: money(l.unit_cost, 'Costo') }));
    const total = items.reduce((s, i) => s + Math.round(i.qty * i.cost), 0);
    const id = Number(run('INSERT INTO purchases(ts, supplier_id, doc, total, note) VALUES(?,?,?,?,?)',
      now(), idOrNull(body.supplier_id), text(body.doc, 100), total, text(body.note)).lastInsertRowid);
    for (const i of items) {
      if (i.v.unit === 'servizio') fail(`"${i.v.name}" è un servizio, non ha magazzino`);
      run('INSERT INTO purchase_items(purchase_id, variant_id, qty, unit_cost) VALUES(?,?,?,?)', id, i.v.id, i.qty, i.cost);
      run('UPDATE products SET cost=? WHERE id=?', i.cost, i.v.product_id); // ultimo costo d'acquisto
      move(i.v.id, 'carico', i.qty, i.cost, null, id);
    }
    // Se era merce attesa, sul calendario diventa arrivata.
    if (body.event_id) run('UPDATE events SET done_at=?, purchase_id=? WHERE id=? AND purchase_id IS NULL', now(), id, Number(body.event_id));
    return { id };
  });
}

const LOSS_REASONS = ['Furto', 'Danneggiato', 'Scaduto', 'Omaggio', 'Uso interno', 'Smarrito'];

function createLoss(body) {
  return tx(() => {
    const v = variantById(body.variant_id);
    if (v.unit === 'servizio') fail('Un servizio non ha magazzino');
    const reason = LOSS_REASONS.includes(body.reason) ? body.reason : fail('Scegli il motivo');
    move(v.id, 'perdita', -quantity(body.qty), v.cost, [reason, text(body.note)].filter(Boolean).join(' - '));
    return { ok: true };
  });
}

// ---------- inventari salvati ----------
const parseInventory = (r) => ({ ...r, filters: JSON.parse(r.filters), items: JSON.parse(r.items) });
// Una correzione a mano fatta dopo aver contato un pezzo non va corretta una seconda volta.
// "m" è l'ultimo movimento esistente al momento del conteggio.
function withFixes(inv) {
  if (inv.applied_at) return inv;
  const items = inv.items.map((i) => ({ ...i, e: round3(i.e + get(`SELECT COALESCE(SUM(qty),0) AS q FROM movements
    WHERE variant_id=? AND type='rettifica' AND id>?`, i.variant_id, i.m ?? 0).q) }));
  return { ...inv, items };
}
const inventories = () => all('SELECT * FROM inventories ORDER BY applied_at IS NOT NULL, updated_at DESC, id DESC').map(parseInventory).map(withFixes);
function inventory(id) {
  const row = get('SELECT * FROM inventories WHERE id=?', Number(id)) || fail('Inventario non trovato');
  return parseInventory(row);
}

// "e" è la quantità che risultava quando il pezzo è stato contato: la differenza resta giusta
// anche se tra il conteggio e l'applicazione si vende qualcosa.
function saveInventory(body) {
  return tx(() => {
    const before = body.id ? inventory(body.id) : null;
    if (before?.applied_at) fail('Questo inventario è già stato applicato');
    const old = new Map((before?.items || []).map((i) => [i.variant_id, i]));
    const items = (body.items || []).map((l) => {
      const v = variantById(l.variant_id);
      const n = quantity(l.n, { zero: true });
      const kept = old.get(v.id);
      if (kept && kept.n === n) return { variant_id: v.id, n, e: kept.e, m: kept.m };
      return { variant_id: v.id, n, e: v.stock, m: get('SELECT COALESCE(MAX(id),0) AS m FROM movements').m };
    });
    const name = text(body.name, 80) || 'Inventario';
    const filters = JSON.stringify(Object.fromEntries(Object.entries(body.filters || {}).map(([k, v]) => [text(k, 20), text(v, 100)])));
    if (before) {
      run('UPDATE inventories SET name=?, filters=?, items=?, updated_at=? WHERE id=?', name, filters, JSON.stringify(items), now(), before.id);
      return { id: before.id };
    }
    return { id: Number(run('INSERT INTO inventories(name, filters, items, created_at, updated_at) VALUES(?,?,?,?,?)',
      name, filters, JSON.stringify(items), now(), now()).lastInsertRowid) };
  });
}

function applyInventory(id, selection) {
  return tx(() => {
    const inv = withFixes(inventory(id));
    if (inv.applied_at) fail('Questo inventario è già stato applicato');
    let changed = 0;
    const done = [];
    const counted = new Map(inv.items.map((i) => [i.variant_id, i]));
    for (const id of new Set([...(selection || []).map(Number), ...counted.keys()])) {
      const v = variantById(id);
      if (v.unit === 'servizio' || v.archived || v.p_archived) continue;
      const i = counted.get(id) || { variant_id: id, n: null, e: v.stock };
      // Fotografia di nomi, prezzi e costi: il resoconto resta leggibile anche se il prodotto cambia.
      const info = get(`SELECT p.brand, c.name AS category, s.name AS supplier FROM products p LEFT JOIN categories c ON c.id=p.category_id
        LEFT JOIN suppliers s ON s.id=COALESCE(p.supplier_id, (SELECT pu.supplier_id FROM purchase_items pi JOIN purchases pu ON pu.id=pi.purchase_id
          WHERE pi.variant_id=? AND pu.supplier_id IS NOT NULL ORDER BY pu.id DESC LIMIT 1)) WHERE p.id=?`, id, v.product_id);
      const diff = i.n === null ? 0 : round3(i.n - i.e);
      if (diff) { move(v.id, 'inventario', diff, v.cost, `Inventario "${inv.name}"`, inv.id); changed++; }
      done.push({ ...i, product_id: v.product_id, name: v.name, label: [v.size, v.color].filter(Boolean).join(' / '), size: v.size, color: v.color,
        barcode: v.barcode, cost: v.cost, price: v.sell_price, vat: v.vat, brand: info.brand || '', category: info.category || '', supplier: info.supplier || '' });
    }
    if (!done.some((i) => i.n !== null)) fail('Nessun articolo contato');
    run('UPDATE inventories SET items=?, applied_at=?, updated_at=? WHERE id=?', JSON.stringify(done), now(), now(), inv.id);
    return { changed };
  });
}

const deleteInventory = (id) => tx(() => { run('DELETE FROM inventories WHERE id=?', Number(id)); });

// Storia di ogni articolo: riordini (carichi registrati), vendite al netto dei resi, perdite.
function itemStats(productId) {
  const only = productId ? 'AND v.product_id=?' : '';
  const args = productId ? [Number(productId)] : [];
  const out = {};
  const merge = (rows) => { for (const { v, ...r } of rows) Object.assign(out[v] ||= {}, r); };
  merge(all(`SELECT i.variant_id AS v, COUNT(DISTINCT i.purchase_id) AS reorders, ROUND(SUM(i.qty),3) AS reordered, MAX(pu.ts) AS last_reorder
    FROM purchase_items i JOIN purchases pu ON pu.id=i.purchase_id JOIN variants v ON v.id=i.variant_id WHERE 1 ${only} GROUP BY i.variant_id`, ...args));
  merge(all(`SELECT i.variant_id AS v, pu.supplier_id AS last_supplier FROM purchase_items i JOIN purchases pu ON pu.id=i.purchase_id
    JOIN variants v ON v.id=i.variant_id WHERE pu.supplier_id IS NOT NULL ${only} ORDER BY pu.id`, ...args));
  merge(all(`SELECT i.variant_id AS v, ROUND(SUM(i.qty - i.returned),3) AS sold,
    CAST(ROUND(SUM(i.net * (i.qty - i.returned) / i.qty)) AS INTEGER) AS revenue, MAX(s.ts) AS last_sale
    FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN variants v ON v.id=i.variant_id WHERE s.cancelled_at IS NULL ${only} GROUP BY i.variant_id`, ...args));
  merge(all(`SELECT m.variant_id AS v, ROUND(SUM(-m.qty),3) AS lost FROM movements m JOIN variants v ON v.id=m.variant_id
    WHERE m.type='perdita' ${only} GROUP BY m.variant_id`, ...args));
  return out;
}

function productStats(id) {
  return {
    variants: itemStats(id),
    reorders: get(`SELECT COUNT(DISTINCT i.purchase_id) AS n FROM purchase_items i JOIN variants v ON v.id=i.variant_id WHERE v.product_id=?`, Number(id)).n,
    movements: all(`SELECT m.*, v.size, v.color FROM movements m JOIN variants v ON v.id=m.variant_id WHERE v.product_id=? ORDER BY m.id DESC LIMIT 300`, Number(id)),
  };
}

// Fornitori da cui ogni articolo è stato comprato (per i filtri).
function boughtFrom() {
  const out = {};
  for (const r of all(`SELECT DISTINCT i.variant_id AS v, p.supplier_id AS s FROM purchase_items i
      JOIN purchases p ON p.id=i.purchase_id WHERE p.supplier_id IS NOT NULL`)) (out[r.v] ||= []).push(r.s);
  return out;
}

// ---------- spese e cassa ----------
const isDay = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

function saveExpense(body) {
  if (!isDay(body.day)) fail('Data non valida');
  const amount = money(body.amount);
  if (!amount) fail('Scrivi l’importo');
  return tx(() => {
    if (body.workshop_id) workshopById(body.workshop_id);
    run('INSERT INTO expenses(day, category, description, amount, workshop_id) VALUES(?,?,?,?,?)',
      body.day, text(body.category, 60), text(body.description), amount, idOrNull(body.workshop_id));
  });
}

function closure(day) {
  if (!isDay(day)) fail('Data non valida');
  const s = get(`SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total, COALESCE(SUM(cash),0) AS cash,
    COALESCE(SUM(card),0) AS card, COALESCE(SUM(other),0) AS other FROM sales
    WHERE cancelled_at IS NULL AND substr(ts,1,10)=?`, day);
  const refunds = Object.fromEntries(all('SELECT method, SUM(total) AS t FROM returns WHERE substr(ts,1,10)=? GROUP BY method', day)
    .map((r) => [r.method, r.t]));
  return { day, sales: s, refunds, saved: get('SELECT * FROM closures WHERE day=?', day) || null };
}

function saveClosure(body) {
  const c = closure(body.day);
  const opening = money(body.opening, 'Fondo cassa');
  const counted = money(body.counted, 'Contanti contati');
  const expected = opening + c.sales.cash - (c.refunds.contanti || 0);
  return tx(() => {
    run(`INSERT INTO closures(day, opening, counted, expected, note, ts) VALUES(?,?,?,?,?,?)
      ON CONFLICT(day) DO UPDATE SET opening=excluded.opening, counted=excluded.counted, expected=excluded.expected,
      note=excluded.note, ts=excluded.ts`, body.day, opening, counted, expected, text(body.note), now());
    return closure(body.day);
  });
}

// ---------- statistiche ----------
function stats(from, to) {
  if (!isDay(from) || !isDay(to)) fail('Periodo non valido');
  const inSales = 's.cancelled_at IS NULL AND substr(s.ts,1,10) BETWEEN ? AND ?';
  const head = get(`SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS gross, COALESCE(SUM(discount),0) AS saleDiscount,
    COALESCE(SUM(cash),0) AS cash, COALESCE(SUM(card),0) AS card, COALESCE(SUM(other),0) AS other FROM sales s WHERE ${inSales}`, from, to);
  const lines = get(`SELECT COALESCE(SUM(i.discount),0) AS lineDiscount, COALESCE(SUM(i.qty),0) AS qty,
    COALESCE(SUM(i.net * 100.0 / (100 + i.vat)),0) AS exVat, COALESCE(SUM(i.qty * i.unit_cost),0) AS cost
    FROM sale_items i JOIN sales s ON s.id=i.sale_id WHERE ${inSales}`, from, to);
  const ret = get(`SELECT COALESCE(SUM(ri.amount),0) AS total, COALESCE(SUM(ri.amount * 100.0 / (100 + i.vat)),0) AS exVat,
    COALESCE(SUM(CASE WHEN ri.restock THEN ri.qty * i.unit_cost ELSE 0 END),0) AS cost, COALESCE(SUM(ri.qty),0) AS qty
    FROM return_items ri JOIN returns r ON r.id=ri.return_id JOIN sale_items i ON i.id=ri.sale_item_id
    WHERE substr(r.ts,1,10) BETWEEN ? AND ?`, from, to);
  const losses = get(`SELECT COALESCE(SUM(-qty * unit_cost),0) AS value FROM movements
    WHERE type IN ('perdita','inventario') AND substr(ts,1,10) BETWEEN ? AND ?`, from, to).value;
  const expenses = get('SELECT COALESCE(SUM(amount),0) AS v FROM expenses WHERE day BETWEEN ? AND ?', from, to).v;
  const purchases = get('SELECT COALESCE(SUM(total),0) AS v FROM purchases WHERE substr(ts,1,10) BETWEEN ? AND ?', from, to).v;
  const margin = Math.round(lines.exVat - ret.exVat - (lines.cost - ret.cost));

  // Fino a 62 giorni il grafico è per giorno, oltre è per mese.
  const days = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  const len = days > 62 ? 7 : 10;
  const trend = all(`SELECT k, SUM(v) AS total FROM (
      SELECT substr(ts,1,${len}) AS k, total AS v FROM sales s WHERE ${inSales}
      UNION ALL SELECT substr(ts,1,${len}), -total FROM returns WHERE substr(ts,1,10) BETWEEN ? AND ?
    ) GROUP BY k ORDER BY k`, from, to, from, to);

  const grouped = (expr, limit) => all(`SELECT ${expr} AS label, ROUND(SUM(i.qty - i.returned),3) AS qty,
    CAST(ROUND(SUM(i.net * (i.qty - i.returned) / i.qty)) AS INTEGER) AS total
    FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN variants v ON v.id=i.variant_id
    JOIN products p ON p.id=v.product_id LEFT JOIN categories c ON c.id=p.category_id
    WHERE ${inSales} GROUP BY label HAVING SUM(i.qty - i.returned) > 0 ORDER BY total DESC LIMIT ${limit}`, from, to);

  const between = 'BETWEEN ? AND ?';
  const reorders = get(`SELECT COUNT(DISTINCT pu.id) AS loads, COALESCE(ROUND(SUM(i.qty),3),0) AS pieces FROM purchases pu
    JOIN purchase_items i ON i.purchase_id=pu.id WHERE substr(pu.ts,1,10) ${between}`, from, to);
  const reordered = all(`SELECT p.id, p.name, COUNT(DISTINCT pu.id) AS times, ROUND(SUM(i.qty),3) AS qty, MAX(pu.ts) AS last
    FROM purchase_items i JOIN purchases pu ON pu.id=i.purchase_id JOIN variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id
    WHERE substr(pu.ts,1,10) ${between} GROUP BY p.id ORDER BY times DESC, qty DESC LIMIT 30`, from, to);
  const newProducts = all(`SELECT id, name, created_at FROM products WHERE archived=0 AND substr(created_at,1,10) ${between} ORDER BY created_at DESC`, from, to);
  const newRows = get(`SELECT COUNT(*) AS n FROM variants WHERE archived=0 AND substr(created_at,1,10) ${between}`, from, to).n;

  return {
    reorders, reordered, newProducts, newRows,
    count: head.count,
    revenue: head.gross - ret.total,
    returns: ret.total,
    discounts: head.saleDiscount + lines.lineDiscount,
    pieces: round3(lines.qty - ret.qty),
    average: head.count ? Math.round(head.gross / head.count) : 0,
    netExVat: Math.round(lines.exVat - ret.exVat), cogs: Math.round(lines.cost - ret.cost),
    margin, losses: Math.round(losses), expenses, purchases,
    profit: Math.round(margin - losses - expenses),
    payments: { contanti: head.cash, carta: head.card, altro: head.other },
    trend,
    topProducts: grouped('p.name', 15),
    categories: grouped("CASE WHEN p.id IN (SELECT product_id FROM workshops) THEN 'Workshop' ELSE COALESCE(c.name,'Senza categoria') END", 30),
    sizes: grouped("CASE WHEN v.size='' THEN NULL ELSE v.size END", 30).filter((r) => r.label),
    unsold: all(`SELECT p.name, ROUND(SUM(v.stock),3) AS stock FROM products p JOIN variants v ON v.product_id=p.id
      WHERE p.archived=0 AND v.archived=0 AND p.unit<>'servizio' AND p.id NOT IN (
        SELECT v2.product_id FROM sale_items i JOIN sales s ON s.id=i.sale_id JOIN variants v2 ON v2.id=i.variant_id WHERE ${inSales})
      GROUP BY p.id HAVING SUM(v.stock) > 0 ORDER BY SUM(v.stock) DESC LIMIT 15`, from, to),
    inventory: get(`SELECT COALESCE(ROUND(SUM(MAX(v.stock,0))),0) AS pieces,
      CAST(ROUND(COALESCE(SUM(MAX(v.stock,0) * p.cost),0)) AS INTEGER) AS atCost,
      CAST(ROUND(COALESCE(SUM(MAX(v.stock,0) * COALESCE(v.price,p.price)),0)) AS INTEGER) AS atPrice
      FROM variants v JOIN products p ON p.id=v.product_id WHERE v.archived=0 AND p.archived=0 AND p.unit<>'servizio'`),
  };
}

// ---------- workshop ----------
// Gli incassi sono vendite normali e i costi sono spese normali, collegati al workshop: così cassa, chiusura
// e statistiche li contano una volta sola. Ogni workshop ha un prodotto nascosto (archiviato) su cui si registrano le vendite.
const isTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t || '');
const workshopById = (id) => get('SELECT * FROM workshops WHERE id=?', Number(id)) || fail('Workshop non trovato');
const bookingById = (id) => get('SELECT * FROM bookings WHERE id=?', Number(id)) || fail('Prenotazione non trovata');

function workshops() {
  const list = all('SELECT * FROM workshops ORDER BY id').map((w) => ({ ...w, dates: JSON.parse(w.dates), bookings: [], costs: [] }));
  const byId = new Map(list.map((w) => [w.id, w]));
  const bookings = new Map();
  for (const b of all('SELECT * FROM bookings ORDER BY id')) {
    const w = byId.get(b.workshop_id);
    const row = { ...b, due: b.cancelled_at ? 0 : b.price ?? w.price, paid: 0, payments: [] };
    bookings.set(b.id, row);
    w.bookings.push(row);
  }
  for (const p of all(`SELECT bp.booking_id, s.id, s.ts, s.total, s.method, s.cancelled_at,
      (SELECT COALESCE(SUM(total),0) FROM returns WHERE sale_id=s.id) AS returned
      FROM booking_payments bp JOIN sales s ON s.id=bp.sale_id ORDER BY s.id`)) {
    const b = bookings.get(p.booking_id);
    b.payments.push(p);
    if (!p.cancelled_at) b.paid += p.total - p.returned;
  }
  for (const c of all('SELECT * FROM expenses WHERE workshop_id IS NOT NULL ORDER BY day, id')) byId.get(c.workshop_id)?.costs.push(c);
  return list;
}

function saveWorkshop(body) {
  const title = text(body.title, 200);
  if (!title) fail('Scrivi il nome del workshop');
  const dates = (body.dates || []).filter((d) => d.day || d.from || d.to).map((d) => {
    if (!isDay(d.day)) fail('Scegli il giorno del workshop');
    if ((d.from && !isTime(d.from)) || (d.to && !isTime(d.to))) fail('Orario non valido');
    if (d.from && d.to && d.to <= d.from) fail('L’orario di fine deve essere dopo quello di inizio');
    return { day: d.day, from: d.from || '', to: d.to || '' };
  }).sort((a, b) => (a.day + a.from).localeCompare(b.day + b.from));
  if (!dates.length) fail('Scegli il giorno del workshop');
  const capacity = body.capacity ? Math.round(Number(body.capacity)) : null;
  if (capacity !== null && !(capacity > 0)) fail('Numero di posti non valido');
  const vat = Number(body.vat ?? 22);
  if (!(vat >= 0 && vat <= 100)) fail('IVA non valida');
  const price = money(body.price, 'Prezzo');
  const values = [title, imageName(body.image), text(body.description, 5000), JSON.stringify(dates), text(body.place, 200), text(body.teacher, 200), capacity, price, vat];
  return tx(() => {
    if (body.id) {
      const w = workshopById(body.id);
      run('UPDATE workshops SET title=?, image=?, description=?, dates=?, place=?, teacher=?, capacity=?, price=?, vat=?, updated_at=? WHERE id=?', ...values, now(), w.id);
      run('UPDATE products SET name=?, price=?, vat=?, image=? WHERE id=?', title, price, vat, values[1], w.product_id);
      return { id: w.id };
    }
    const product = Number(run(`INSERT INTO products(name, unit, price, cost, vat, image, archived, created_at) VALUES(?,'servizio',?,0,?,?,1,?)`,
      title, price, vat, values[1], now()).lastInsertRowid);
    run('INSERT INTO variants(product_id, archived, created_at) VALUES(?,1,?)', product, now());
    return { id: Number(run(`INSERT INTO workshops(title, image, description, dates, place, teacher, capacity, price, vat, product_id, created_at)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`, ...values, product, now()).lastInsertRowid) };
  });
}

const cancelWorkshop = (id, value) => tx(() => { run('UPDATE workshops SET cancelled_at=? WHERE id=?', value ? now() : null, workshopById(id).id); });

function deleteWorkshop(id) {
  return tx(() => {
    const w = workshopById(id);
    if (get('SELECT 1 FROM booking_payments bp JOIN bookings b ON b.id=bp.booking_id WHERE b.workshop_id=?', w.id)
      || get('SELECT 1 FROM expenses WHERE workshop_id=?', w.id)) fail('Ha incassi o costi registrati: puoi annullarlo, ma non eliminarlo');
    run('DELETE FROM bookings WHERE workshop_id=?', w.id);
    run('DELETE FROM workshops WHERE id=?', w.id);
    run('DELETE FROM variants WHERE product_id=?', w.product_id);
    run('DELETE FROM products WHERE id=?', w.product_id);
  });
}

// Stessa persona: stesso nome e, se due omonimi hanno telefoni diversi, stessa email.
const plainName = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const plainPhone = (s) => String(s || '').replace(/\D/g, '').replace(/^(00)?39(?=\d{9,10}$)/, '');
const plainEmail = (s) => String(s || '').trim().toLowerCase();

function findCustomer(name, phone, email) {
  const same = all('SELECT * FROM customers ORDER BY id').filter((c) => plainName(c.name) === plainName(name));
  const p = plainPhone(phone);
  const m = plainEmail(email);
  return same.find((c) => (p && plainPhone(c.phone) === p) || (m && plainEmail(c.email) === m))
    || same.find((c) => !(p && plainPhone(c.phone)) && !(m && plainEmail(c.email) && plainEmail(c.email) !== m))
    || same.find((c) => !(p && plainPhone(c.phone) && plainPhone(c.phone) !== p) && !(m && plainEmail(c.email) && plainEmail(c.email) !== m));
}

// Collega l'iscrizione al suo cliente (creandolo se manca) e aggiorna i recapiti con quelli appena scritti.
function linkCustomer(b, chosen) {
  const name = [b.first_name, b.last_name].filter(Boolean).join(' ');
  const found = (chosen && get('SELECT * FROM customers WHERE id=?', Number(chosen))) || findCustomer(name, b.phone, b.email);
  let id = found?.id;
  if (found) run('UPDATE customers SET phone=?, email=? WHERE id=?', b.phone || found.phone || '', b.email || found.email || '', id);
  else id = Number(run("INSERT INTO customers(name, phone, email, notes) VALUES(?,?,?,'')", name, b.phone || '', b.email || '').lastInsertRowid);
  run('UPDATE bookings SET customer_id=? WHERE id=?', id, b.id);
  run('UPDATE sales SET customer_id=? WHERE customer_id IS NULL AND id IN (SELECT sale_id FROM booking_payments WHERE booking_id=?)', id, b.id);
}

function saveBooking(body) {
  const first = text(body.first_name, 100);
  if (!first) fail('Scrivi il nome');
  const price = body.price === null || body.price === undefined || body.price === '' ? null : money(body.price, 'Prezzo');
  const values = [first, text(body.last_name, 100), text(body.phone, 60), text(body.email, 200), text(body.contact, 300), text(body.note, 1000), price];
  return tx(() => {
    if (body.id) {
      const before = bookingById(body.id);
      run('UPDATE bookings SET first_name=?, last_name=?, phone=?, email=?, contact=?, note=?, price=? WHERE id=?', ...values, before.id);
      const after = bookingById(before.id);
      const name = [after.first_name, after.last_name].filter(Boolean).join(' ');
      const renamed = plainName(name) !== plainName([before.first_name, before.last_name].filter(Boolean).join(' '));
      // Un nome corretto si corregge anche nel cliente. Se però quel cliente ha altra storia
      // (altre iscrizioni o acquisti), il nome nuovo è un'altra persona e la sua scheda non si tocca.
      const used = renamed && get(`SELECT 1 WHERE EXISTS(SELECT 1 FROM bookings WHERE customer_id=? AND id<>?)
        OR EXISTS(SELECT 1 FROM sales WHERE customer_id=? AND id NOT IN (SELECT sale_id FROM booking_payments WHERE booking_id=?))`,
        before.customer_id, before.id, before.customer_id, before.id);
      if (renamed && before.customer_id && !used) run('UPDATE customers SET name=? WHERE id=?', name, before.customer_id);
      linkCustomer(after, used ? null : before.customer_id);
      if (used) run('UPDATE sales SET customer_id=(SELECT customer_id FROM bookings WHERE id=?) WHERE id IN (SELECT sale_id FROM booking_payments WHERE booking_id=?)', after.id, after.id);
      return { id: after.id };
    }
    const w = workshopById(body.workshop_id);
    if (w.cancelled_at) fail('Questo workshop è annullato');
    const id = Number(run(`INSERT INTO bookings(first_name, last_name, phone, email, contact, note, price, workshop_id, created_at)
      VALUES(?,?,?,?,?,?,?,?,?)`, ...values, w.id, now()).lastInsertRowid);
    linkCustomer(bookingById(id), body.customer_id);
    return { id };
  });
}

const cancelBooking = (id, value) => tx(() => { run('UPDATE bookings SET cancelled_at=? WHERE id=?', value ? now() : null, bookingById(id).id); });
const deleteBooking = (id) => tx(() => {
  if (get('SELECT 1 FROM booking_payments WHERE booking_id=?', Number(id))) fail('Ha dei pagamenti registrati: puoi annullare la prenotazione, ma non eliminarla');
  run('DELETE FROM bookings WHERE id=?', Number(id));
});

function payBooking(id, body) {
  const amount = money(body.amount);
  if (!amount) fail('Scrivi l’importo');
  const requestId = text(body.request_id, 64) || null;
  return tx(() => {
    const done = requestId && get('SELECT id FROM sales WHERE request_id=?', requestId);
    if (done) return saleDetail(done.id);
    const b = bookingById(id);
    if (b.cancelled_at) fail('Questa prenotazione è annullata');
    const w = workshopById(b.workshop_id);
    const paid = get(`SELECT COALESCE(SUM(s.total - (SELECT COALESCE(SUM(total),0) FROM returns WHERE sale_id=s.id)),0) AS t
      FROM booking_payments bp JOIN sales s ON s.id=bp.sale_id WHERE bp.booking_id=? AND s.cancelled_at IS NULL`, b.id).t;
    if (amount > (b.price ?? w.price) - paid) fail('L’importo supera quanto manca da pagare');
    const variant = get('SELECT id FROM variants WHERE product_id=?', w.product_id);
    const person = [b.first_name, b.last_name].filter(Boolean).join(' ');
    const sale = createSaleInTx({ request_id: requestId, method: body.method, note: `Workshop: ${person}`, customer_id: b.customer_id,
      items: [{ variant_id: variant.id, qty: 1, unit_price: amount }] });
    run('UPDATE sale_items SET detail=? WHERE sale_id=?', person, sale.id);
    run('INSERT INTO booking_payments(sale_id, booking_id) VALUES(?,?)', sale.id, b.id);
    return saleDetail(sale.id);
  });
}

// ---------- calendario ----------
function saveEvent(body) {
  const type = ['merce', 'impegno'].includes(body.type) ? body.type : fail('Scegli il tipo');
  if (!isDay(body.day)) fail('Scegli il giorno');
  if (body.time && !isTime(body.time)) fail('Orario non valido');
  const supplier = type === 'merce' ? idOrNull(body.supplier_id) : null;
  const title = text(body.title, 200) || (type === 'merce' ? 'Merce in arrivo' : fail('Scrivi di cosa si tratta'));
  const values = [type, body.day, body.time || '', title, text(body.note, 1000), supplier];
  return tx(() => {
    if (body.id) { run('UPDATE events SET type=?, day=?, time=?, title=?, note=?, supplier_id=? WHERE id=?', ...values, Number(body.id)); return { id: Number(body.id) }; }
    return { id: Number(run('INSERT INTO events(type, day, time, title, note, supplier_id, created_at) VALUES(?,?,?,?,?,?,?)', ...values, now()).lastInsertRowid) };
  });
}
const eventDone = (id, value) => tx(() => { run('UPDATE events SET done_at=? WHERE id=? AND purchase_id IS NULL', value ? now() : null, Number(id)); });
const deleteEvent = (id) => tx(() => { run('DELETE FROM events WHERE id=?', Number(id)); });
const arrivals = () => all(`SELECT e.*, s.name AS supplier FROM events e LEFT JOIN suppliers s ON s.id=e.supplier_id
  WHERE e.type='merce' AND e.done_at IS NULL ORDER BY e.day, e.time`);

// Tutto quello che ha una data: workshop, merce attesa e arrivata, impegni.
function calendar(from, to) {
  if (!isDay(from) || !isDay(to)) fail('Periodo non valido');
  const out = [];
  for (const w of workshops()) {
    if (w.cancelled_at) continue;
    const active = w.bookings.filter((b) => !b.cancelled_at).length;
    w.dates.forEach((d, n) => {
      if (d.day < from || d.day > to) return;
      out.push({ kind: 'workshop', id: w.id, day: d.day, time: d.from, end: d.to, title: w.title, image: w.image,
        detail: [w.dates.length > 1 ? `incontro ${n + 1} di ${w.dates.length}` : '', w.capacity ? `${active} di ${w.capacity} posti` : `${active} iscritti`, w.place].filter(Boolean).join(' · ') });
    });
  }
  // La merce attesa già caricata compare una volta sola, come carico.
  for (const e of all(`SELECT e.*, s.name AS supplier FROM events e LEFT JOIN suppliers s ON s.id=e.supplier_id
      WHERE e.purchase_id IS NULL AND e.day BETWEEN ? AND ?`, from, to)) {
    out.push({ kind: e.type, id: e.id, day: e.day, time: e.time || '', title: e.title, detail: [e.supplier, e.note].filter(Boolean).join(' · '), done: Boolean(e.done_at), event: e });
  }
  for (const p of all(`SELECT p.*, s.name AS supplier, (SELECT COUNT(*) FROM purchase_items WHERE purchase_id=p.id) AS n
      FROM purchases p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE substr(p.ts,1,10) BETWEEN ? AND ?`, from, to)) {
    out.push({ kind: 'carico', id: p.id, day: p.ts.slice(0, 10), time: p.ts.slice(11, 16), title: p.supplier ? `Arrivata merce da ${p.supplier}` : 'Merce arrivata',
      detail: [`${p.n} ${p.n === 1 ? 'articolo' : 'articoli'}`, p.doc].filter(Boolean).join(' · '), total: p.total, done: true });
  }
  return out.sort((a, b) => (a.day + (a.time || '')).localeCompare(b.day + (b.time || '')));
}

// ---------- panoramica ----------
const dayPlus = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
function overview() {
  const t = now().slice(0, 10);
  const start = t.slice(0, 8) + '01';
  const income = (from, to) => {
    const s = get('SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS total FROM sales WHERE cancelled_at IS NULL AND substr(ts,1,10) BETWEEN ? AND ?', from, to);
    return { count: s.n, total: s.total - get('SELECT COALESCE(SUM(total),0) AS t FROM returns WHERE substr(ts,1,10) BETWEEN ? AND ?', from, to).t };
  };
  // Confronto con gli stessi giorni del mese scorso.
  const lastEnd = dayPlus(start, -1);
  const lastStart = lastEnd.slice(0, 8) + '01';
  const same = lastStart.slice(0, 8) + t.slice(8);
  const month = stats(start, t);
  const from = dayPlus(t, -13);
  const totals = new Map(stats(from, t).trend.map((r) => [r.k, r.total]));
  const list = workshops().filter((w) => !w.cancelled_at);
  return {
    day: t, today: income(t, t), yesterday: income(dayPlus(t, -1), dayPlus(t, -1)),
    month: { total: month.revenue, count: month.count, profit: month.profit },
    lastMonth: income(lastStart, same > lastEnd ? lastEnd : same),
    trend: Array.from({ length: 14 }, (_, n) => dayPlus(from, n)).map((k) => ({ k, total: totals.get(k) || 0 })),
    agenda: calendar(t, dayPlus(t, 30)).filter((e) => !e.done),
    late: arrivals().filter((e) => e.day < t),
    workshops: list.filter((w) => w.dates.at(-1).day >= t).sort((a, b) => a.dates[0].day.localeCompare(b.dates[0].day)).slice(0, 4),
    toCollect: list.reduce((s, w) => s + w.bookings.reduce((x, b) => x + Math.max(0, b.due - b.paid), 0), 0),
    sales: all(`SELECT s.id, s.ts, s.total, s.method, s.cancelled_at,
      (SELECT group_concat(name || CASE WHEN detail<>'' THEN ' (' || detail || ')' ELSE '' END, ', ') FROM sale_items WHERE sale_id=s.id) AS summary
      FROM sales s ORDER BY s.id DESC LIMIT 6`),
  };
}

open();

module.exports = {
  BASE_DIR, DATA_DIR, DB_FILE, BACKUP_DIR, IMAGE_DIR, IMAGE_NAME, saveImage, LOSS_REASONS, UserError, fail, all, get, run, tx, now, text, isDay,
  settings, backup, listBackups, restore, saveSimple, saveProduct, saveProductInTx, products, setArchived,
  createSale, saleDetail, returnSale, cancelSale, createPurchase, createLoss,
  inventories, saveInventory, applyInventory, deleteInventory, boughtFrom, itemStats, productStats,
  workshops, saveWorkshop, cancelWorkshop, deleteWorkshop, saveBooking, cancelBooking, deleteBooking, payBooking,
  saveEvent, eventDone, deleteEvent, arrivals, calendar, overview,
  saveExpense, closure, saveClosure, stats,
  isDirty: () => dirty,
  close: () => db.close(),
};
