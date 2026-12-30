'use strict';
// Esportazione e importazione CSV (separatore ";" e virgola decimale, come Excel italiano).
const store = require('./db');

const euro = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));
const num = (n) => String(n ?? '').replace('.', ',');

function cell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d,.]+$/.test(s)) s = "'" + s; // niente formule eseguite da Excel
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (head, rows) => '\uFEFF' + [head, ...rows].map((r) => r.map(cell).join(';')).join('\r\n');

const PRODUCT_HEAD = ['nome', 'categoria', 'marca', 'unita', 'prezzo', 'costo', 'iva', 'taglia', 'colore', 'codice', 'quantita', 'scorta_minima', 'prodotto_inserito_il', 'riga_inserita_il', 'riga_modificata_il'];

function exportCsv(what) {
  if (what === 'products') {
    const rows = [];
    for (const p of store.products()) {
      for (const v of p.variants) {
        rows.push([p.name, p.category, p.brand, p.unit, euro(v.price ?? p.price), euro(p.cost), p.vat, v.size, v.color,
          v.barcode, num(v.stock), num(v.min_stock), p.created_at, v.created_at, v.updated_at]);
      }
    }
    return toCsv(PRODUCT_HEAD, rows);
  }
  if (what === 'sales') {
    const rows = store.all(`SELECT s.id, s.ts, s.method, s.cancelled_at, i.name, i.detail, i.qty, i.returned, i.unit_price, i.net, i.vat
      FROM sales s JOIN sale_items i ON i.sale_id=s.id ORDER BY s.id, i.id`);
    return toCsv(['vendita', 'data', 'pagamento', 'annullata', 'articolo', 'variante', 'quantita', 'resi', 'prezzo', 'incassato', 'iva'],
      rows.map((r) => [r.id, r.ts, r.method, r.cancelled_at ? 'si' : '', r.name, r.detail, num(r.qty), num(r.returned),
        euro(r.unit_price), euro(r.net), r.vat]));
  }
  const rows = store.all(`SELECT m.ts, m.type, p.name, v.size, v.color, m.qty, m.unit_cost, m.note FROM movements m
    JOIN variants v ON v.id=m.variant_id JOIN products p ON p.id=v.product_id ORDER BY m.id`);
  return toCsv(['data', 'tipo', 'articolo', 'taglia', 'colore', 'quantita', 'costo', 'nota'],
    rows.map((r) => [r.ts, r.type, r.name, r.size, r.color, num(r.qty), euro(r.unit_cost), r.note]));
}

function parse(textIn) {
  const s = String(textIn || '').replace(/^\uFEFF/, '');
  const sep = (s.split('\n')[0].match(/;/g) || []).length ? ';' : ',';
  const rows = [[]];
  let field = '', quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === sep) { rows.at(-1).push(field); field = ''; }
    else if (c === '\n') { rows.at(-1).push(field); field = ''; rows.push([]); }
    else if (c !== '\r') field += c;
  }
  rows.at(-1).push(field);
  return rows.filter((r) => r.some((f) => f.trim()));
}

const dec = (v) => {
  let s = String(v || '').replace(/[€\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  const n = Number(s || 0);
  if (!Number.isFinite(n)) store.fail(`Numero non valido: ${v}`);
  return n;
};

// Aggiunge solo prodotti nuovi: una riga per variante, stesso nome + categoria = stesso prodotto.
function importProducts(csvText) {
  const [head, ...rows] = parse(csvText);
  if (!head) store.fail('File vuoto');
  const cols = head.map((h) => h.trim().toLowerCase());
  if (!cols.includes('nome')) store.fail('Manca la colonna "nome"');
  const groups = new Map();
  for (const r of rows) {
    const o = Object.fromEntries(cols.map((c, i) => [c, (r[i] || '').trim()]));
    if (!o.nome) continue;
    const key = `${o.nome}|${o.categoria || ''}`.toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }
  return store.tx(() => {
    let added = 0, skipped = 0;
    for (const list of groups.values()) {
      const o = list[0];
      if (store.get('SELECT 1 FROM products WHERE lower(name)=lower(?) AND archived=0', o.nome)) { skipped++; continue; }
      let categoryId = null;
      if (o.categoria) {
        categoryId = store.get('SELECT id FROM categories WHERE lower(name)=lower(?)', o.categoria)?.id
          ?? Number(store.run('INSERT INTO categories(name) VALUES(?)', o.categoria).lastInsertRowid);
      }
      const price = Math.round(dec(o.prezzo) * 100);
      store.saveProductInTx({
        name: o.nome, category_id: categoryId, brand: o.marca, unit: o.unita || 'pz', price,
        cost: Math.round(dec(o.costo) * 100), vat: o.iva ? dec(o.iva) : 22,
        variants: list.map((v) => {
          const p = v.prezzo ? Math.round(dec(v.prezzo) * 100) : price;
          return { size: v.taglia, color: v.colore, barcode: v.codice, price: p === price ? null : p,
            initial: dec(v.quantita), min_stock: dec(v.scorta_minima) };
        }),
      });
      added++;
    }
    return { added, skipped };
  });
}

module.exports = { exportCsv, importProducts };
