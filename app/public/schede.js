'use strict';
// Pagine di consultazione: un inventario salvato (#inventario/ID) e un prodotto (#prodotto/ID).

const day = (ts) => dateIt(ts).slice(0, 10);
const insertedText = (ts) => (ts ? day(ts) : 'non registrata');
const supplierName = (id) => S.suppliers.find((s) => s.id === id)?.name;

function supplierOf(i, stat) {
  return supplierName(i.product.supplier_id) || supplierName(stat?.last_supplier) || '';
}

// Le righe di un inventario: articoli scelti dai filtri più quelli contati. Se è applicato vale la fotografia salvata.
function inventoryRows(inv, stats) {
  const live = new Map(allItems().filter(tracksStock).map((i) => [i.id, i]));
  const counts = new Map(inv.items.map((c) => [c.variant_id, c]));
  const ids = inv.applied_at ? [...counts.keys()]
    : [...new Set([...[...live.values()].filter((i) => matchItem(i, { ...noFilters(), ...inv.filters })).map((i) => i.id), ...counts.keys()])];
  return ids.map((id) => {
    const i = live.get(id);
    const c = counts.get(id);
    if (!i && !inv.applied_at) return null;
    const st = stats[id] || {};
    const system = inv.applied_at ? c.e : i.stock;
    const counted = c && c.n !== null ? c.n : null;
    const expected = counted === null ? system : c.e;
    const qty = Math.max(0, counted ?? system);
    const cost = c?.cost ?? i?.product.cost ?? 0;
    const price = c?.price ?? i?.sellPrice ?? 0;
    const vat = c?.vat ?? i?.product.vat ?? 22;
    return {
      id, productId: c?.product_id ?? i?.product.id, photo: i?.photo,
      name: c?.name ?? i.name, label: c?.label ?? i.label, barcode: c?.barcode ?? i?.barcode ?? '',
      category: c?.category ?? i?.product.category ?? '', brand: c?.brand ?? i?.product.brand ?? '',
      supplier: c?.supplier ?? (i ? supplierOf(i, st) : ''), size: c?.size ?? i?.size ?? '', color: c?.color ?? i?.color ?? '',
      inserted: i?.created_at, expected, counted, diff: counted === null ? null : round3(counted - expected),
      qty, cost, price, valueCost: Math.round(qty * cost), valuePrice: Math.round(qty * price), valueNet: Math.round((qty * price * 100) / (100 + vat)),
      sold: st.sold || 0, revenue: st.revenue || 0, reorders: st.reorders || 0, lastReorder: st.last_reorder,
    };
  }).filter(Boolean).sort((a, b) => a.name.localeCompare(b.name, 'it') || a.label.localeCompare(b.label, 'it', { numeric: true }));
}

const total = (rows, key) => rows.reduce((s, r) => s + (r[key] || 0), 0);
function rowTotals(rows) {
  const counted = rows.filter((r) => r.counted !== null);
  return {
    articles: rows.length, pieces: round3(total(rows, 'qty')), cost: total(rows, 'valueCost'), price: total(rows, 'valuePrice'),
    margin: total(rows, 'valueNet') - total(rows, 'valueCost'), noCost: rows.filter((r) => r.qty > 0 && !r.cost).length,
    counted: counted.length, minus: round3(-total(counted.filter((r) => r.diff < 0), 'diff')), plus: round3(total(counted.filter((r) => r.diff > 0), 'diff')),
    diffValue: counted.reduce((s, r) => s + Math.round(r.diff * r.cost), 0),
    sold: round3(total(rows, 'sold')), revenue: total(rows, 'revenue'), reorders: total(rows, 'reorders'),
  };
}

function breakdown(title, rows, key) {
  const groups = new Map();
  for (const r of rows) {
    const k = r[key] || 'Non indicato';
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  const list = [...groups].map(([k, g]) => [k, rowTotals(g)]).sort((a, b) => b[1].cost - a[1].cost || b[1].price - a[1].price);
  return card(h('h2', {}, title), table([title.replace('Per ', '').replace(/^./, (c) => c.toUpperCase()), '>Articoli', '>Pezzi', '>Acquisto', '>Vendita'],
    list.map(([k, t]) => h('tr', {}, h('td', {}, k), h('td', { class: 'r' }, num(t.articles)), h('td', { class: 'r' }, num(t.pieces)),
      h('td', { class: 'r' }, money(t.cost)), h('td', { class: 'r' }, money(t.price)))), 'Nessun articolo.'));
}

function inventoryKpis(t) {
  return h('div', { class: 'kpis' },
    kpi('Merce in questo inventario', `${num(t.pieces)} pezzi`, `${t.articles} articoli`),
    kpi('Valore a prezzo di acquisto', money(t.cost), t.noCost ? `senza IVA · ${t.noCost} senza costo inserito` : 'senza IVA', t.noCost ? 'warn' : ''),
    kpi('Valore a prezzo di vendita', money(t.price), 'IVA compresa'),
    kpi('Guadagno possibile', money(t.margin), 'vendendo tutto, IVA esclusa'),
    kpi('Contati', `${t.counted} di ${t.articles}`, `mancano ${num(t.minus)} · in più ${num(t.plus)}`),
    kpi('Valore delle differenze', money(t.diffValue), 'al costo di acquisto', t.diffValue < 0 ? 'bad' : ''));
}

const INVENTORY_PARTS = {
  riepilogo: ['Riepilogo', (rows) => h('div', { class: 'cols' }, breakdown('Per categoria', rows, 'category'), breakdown('Per marca', rows, 'brand'),
    breakdown('Per fornitore', rows, 'supplier'), breakdown('Per taglia', rows, 'size'), breakdown('Per colore', rows, 'color'))],
  articoli: ['Articoli', (rows) => card(table(['Articolo', 'Codice', '>Inserita il', '>Risultavano', '>Contati', '>Differenza', '>Acquisto cad.', '>Vendita cad.', '>Valore acquisto', '>Valore vendita'],
    rows.map((r) => h('tr', { class: 'click', onclick: () => { location.hash = 'prodotto/' + r.productId; } },
      h('td', {}, itemCell(r.photo, r.name, r.label)), h('td', { class: 'mute' }, r.barcode), h('td', { class: 'r mute' }, insertedText(r.inserted)),
      h('td', { class: 'r' }, num(r.expected)), h('td', { class: 'r' }, r.counted === null ? '—' : num(r.counted)),
      h('td', { class: 'r' }, r.diff === null ? h('span', { class: 'mute' }, 'da contare') : badge(r.diff ? signed(r.diff) : 'torna', r.diff < 0 ? 'bad' : r.diff > 0 ? 'warn' : 'ok')),
      h('td', { class: 'r' }, money(r.cost)), h('td', { class: 'r' }, money(r.price)), h('td', { class: 'r' }, money(r.valueCost)), h('td', { class: 'r' }, money(r.valuePrice)))),
    'Nessun articolo con i filtri di questo inventario.'))],
  andamento: ['Vendite e riordini', (rows) => {
    const t = rowTotals(rows);
    return h('div', {}, h('div', { class: 'kpis' }, kpi('Pezzi venduti', num(t.sold), 'da sempre'), kpi('Incasso', money(t.revenue), 'da sempre'),
      kpi('Riordini', num(t.reorders), 'carichi per articolo, da sempre')),
    card(table(['Articolo', '>Inserita il', '>Venduti', '>Incasso', '>Volte riordinato', '>Ultimo riordino'],
      [...rows].sort((a, b) => b.sold - a.sold).map((r) => h('tr', { class: 'click', onclick: () => { location.hash = 'prodotto/' + r.productId; } },
        h('td', {}, itemCell(r.photo, r.name, r.label)), h('td', { class: 'r mute' }, insertedText(r.inserted)), h('td', { class: 'r' }, num(r.sold)),
        h('td', { class: 'r' }, money(r.revenue)), h('td', { class: 'r' }, num(r.reorders)), h('td', { class: 'r mute' }, r.lastReorder ? day(r.lastReorder) : '—'))),
      'Nessun articolo.')));
  }],
};

function exportInventory(inv, rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s) && !/^-?[\d,.]+$/.test(s)) s = "'" + s; // niente formule eseguite da Excel
    return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const n = (v) => (v === null ? '' : String(v).replace('.', ','));
  const t = rowTotals(rows);
  const head = ['articolo', 'variante', 'categoria', 'marca', 'fornitore', 'codice', 'inserita_il', 'risultavano', 'contati', 'differenza',
    'prezzo_acquisto', 'prezzo_vendita', 'valore_acquisto', 'valore_vendita', 'venduti', 'volte_riordinato', 'ultimo_riordino'];
  const lines = [head, ...rows.map((r) => [r.name, r.label, r.category, r.brand, r.supplier, r.barcode, r.inserted ? day(r.inserted) : '',
    n(r.expected), n(r.counted), n(r.diff), decimal(r.cost), decimal(r.price), decimal(r.valueCost), decimal(r.valuePrice), n(r.sold), r.reorders,
    r.lastReorder ? day(r.lastReorder) : '']),
  [], ['TOTALE', '', '', '', '', '', '', '', '', '', '', '', decimal(t.cost), decimal(t.price)]];
  const blob = new Blob(['\uFEFF' + lines.map((l) => l.map(cell).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: `inventario-${inv.name.replace(/[^\p{L}\p{N}]+/gu, '-')}-${today()}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

pages.inventario = async (view, arg) => {
  const [list, stats] = await Promise.all([api('/api/inventories'), api('/api/item-stats')]);
  const inv = list.find((x) => x.id === Number(arg));
  if (!inv) { location.hash = 'magazzino'; return; }
  const rows = inventoryRows(inv, stats);
  const state = inv.applied_at ? `Completato il ${dateIt(inv.applied_at)}` : `Da completare · ultimo salvataggio ${dateIt(inv.updated_at)}`;
  const counted = rows.filter((r) => r.counted !== null);
  const complete = () => completeInventory({ id: inv.id, counted: counted.length, different: counted.filter((r) => r.diff).length, selection: rows.map((r) => r.id) });
  const back = () => { tab.magazzino = 'inventari'; location.hash = 'magazzino'; };
  const print = () => printNode(h('div', { class: 'report' }, h('h1', {}, inv.name), h('p', {}, `${state} · ${describeFilters({ ...noFilters(), ...inv.filters })}`),
    inventoryKpis(rowTotals(rows)), Object.values(INVENTORY_PARTS).map(([title, build]) => h('div', {}, h('h2', {}, title), build(rows)))));
  view.append(header(inv.name, describeFilters({ ...noFilters(), ...inv.filters }),
    button('← Inventari', back), button('Esporta (Excel)', () => exportInventory(inv, rows)), button('Stampa o PDF', print),
    inv.applied_at ? button('Ripeti', () => copyInventory(inv), 'primary') : button('Conta e modifica', () => inventoryEditor(inv), counted.length ? '' : 'primary'),
    !inv.applied_at && counted.length ? button('Completa e aggiorna il magazzino', complete, 'primary') : null),
  inv.applied_at ? null : h('div', { class: 'banner' }, 'Il magazzino non è ancora aggiornato: lo sarà quando completi l’inventario.'),
  h('div', { class: 'row', style: 'margin-bottom:16px' }, badge(state, inv.applied_at ? 'ok' : 'warn'), badge(`Creato il ${day(inv.created_at)}`),
    h('span', { style: 'flex:1' }), button('Elimina', () => removeInventory(inv, back), 'small danger')),
  inventoryKpis(rowTotals(rows)),
  tabs(Object.entries(INVENTORY_PARTS).map(([id, [title]]) => [id, title]), tab.inventario, (id) => { tab.inventario = id; render(); }),
  INVENTORY_PARTS[tab.inventario][1](rows));
};

// ---------- scheda statistica di un prodotto ----------
pages.prodotto = async (view, arg) => {
  const p = S.products.find((x) => x.id === Number(arg));
  if (!p) { location.hash = 'prodotti'; return; }
  const data = await api(`/api/products/${p.id}/stats`);
  const st = (v) => data.variants[v.id] || {};
  const sum = (key) => p.variants.reduce((s, v) => s + (st(v)[key] || 0), 0);
  const last = p.variants.map((v) => st(v).last_reorder).filter(Boolean).sort().at(-1);
  const stock = p.variants.reduce((s, v) => s + Math.max(0, v.stock), 0);
  view.append(header(p.name, [p.category, p.brand, supplierName(p.supplier_id)].filter(Boolean).join(' · ') || 'Scheda del prodotto',
    button('← Prodotti', () => { location.hash = 'prodotti'; }), button('Modifica prodotto', () => editProduct(p), 'primary')),
  h('div', { class: 'row', style: 'margin-bottom:16px' }, badge(`Prodotto inserito il ${day(p.created_at)}`),
    badge(p.updated_at ? `Ultima modifica ${day(p.updated_at)}` : 'Nessuna modifica registrata')),
  h('div', { class: 'kpis' },
    kpi('Volte riordinato', num(data.reorders), last ? `ultimo il ${day(last)}` : 'nessun carico registrato'),
    kpi('Pezzi riordinati', num(sum('reordered'))),
    kpi('Pezzi venduti', num(sum('sold')), 'al netto dei resi'),
    kpi('Incasso', money(sum('revenue'))),
    kpi('Pezzi persi', num(sum('lost')), '', sum('lost') ? 'bad' : ''),
    p.unit === 'servizio' ? null : kpi('In magazzino', `${num(stock)} ${p.unit}`, `acquisto ${money(Math.round(stock * p.cost))}`)),
  card(h('h2', {}, 'Riga per riga'), table(['Variante', '>Inserita il', '>Modificata il', '>In magazzino', '>Riordini', '>Ultimo riordino', '>Venduti', '>Incasso'],
    p.variants.map((v) => h('tr', {}, h('td', {}, itemCell(v.image || p.image, variantLabel(v) || p.name, v.barcode)),
      h('td', { class: 'r' }, insertedText(v.created_at)), h('td', { class: 'r mute' }, v.updated_at ? day(v.updated_at) : '—'),
      h('td', { class: 'r' }, p.unit === 'servizio' ? '—' : num(v.stock)), h('td', { class: 'r' }, num(st(v).reorders)),
      h('td', { class: 'r mute' }, st(v).last_reorder ? day(st(v).last_reorder) : '—'), h('td', { class: 'r' }, num(st(v).sold)), h('td', { class: 'r' }, money(st(v).revenue)))))),
  card(h('h2', {}, 'Storia del prodotto'), table(['Quando', 'Cosa è successo', 'Variante', '>Quantità', 'Nota'], data.movements.map((m) => h('tr', {},
    h('td', { class: 'mute' }, dateIt(m.ts)), h('td', {}, badge(TYPE_NAMES[m.type] || m.type, m.type === 'perdita' ? 'bad' : m.type === 'carico' ? 'ok' : '')),
    h('td', {}, variantLabel(m) || '—'), h('td', { class: 'r ' + (m.qty < 0 ? 'bad' : 'ok') }, signed(m.qty)), h('td', { class: 'mute' }, m.note))),
  'Ancora nessun movimento.')));
};
