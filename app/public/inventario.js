'use strict';
// Magazzino: giacenze con filtri, inventari salvati e movimenti.

// ---------- filtri ----------
const noFilters = () => ({ q: '', category: '', supplier: '', brand: '', size: '', color: '', stock: '', unit: '' });
let stockFilters = noFilters();

// Un articolo è "di un fornitore" se il fornitore è nella scheda o se è stato comprato da lui.
const fromSupplier = (i, id) => i.product.supplier_id === id || (S.boughtFrom[i.id] || []).includes(id);
const isLow = (i) => i.stock <= 0 || (i.min_stock > 0 && i.stock <= i.min_stock);
const STOCK_STATES = [['', 'Tutte le quantità'], ['disponibili', 'Disponibili'], ['finiti', 'Finiti (zero o meno)'], ['scorta', 'Sotto scorta minima']];

function matchItem(i, f) {
  const hay = `${i.name} ${i.label} ${i.product.brand || ''} ${i.barcode || ''} ${i.product.description || ''}`.toLowerCase();
  if (!f.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return false;
  if (f.category === '-1' ? i.product.category_id : f.category && !inCategory(i.product, Number(f.category))) return false;
  if (f.supplier === '-1' ? i.product.supplier_id || S.boughtFrom[i.id] : f.supplier && !fromSupplier(i, Number(f.supplier))) return false;
  if (f.brand && (i.product.brand || '').toLowerCase() !== f.brand.toLowerCase()) return false;
  if (f.size && i.size.toLowerCase() !== f.size.toLowerCase()) return false;
  if (f.color && i.color.toLowerCase() !== f.color.toLowerCase()) return false;
  if (f.unit && i.unit !== f.unit) return false;
  if (f.stock === 'disponibili' && i.stock <= 0) return false;
  if (f.stock === 'finiti' && i.stock > 0) return false;
  if (f.stock === 'scorta' && !(i.min_stock > 0 && i.stock <= i.min_stock)) return false;
  return true;
}

// Valori presenti in catalogo, senza doppioni per maiuscole e minuscole.
function distinct(values) {
  const seen = new Map();
  for (const v of values) if (v && !seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  return [...seen.values()].sort((a, b) => a.localeCompare(b, 'it', { numeric: true }));
}

function filterSelects(f) {
  const items = allItems().filter(tracksStock);
  const own = (label, values) => [['', label], ...distinct(values).map((v) => [v, v])];
  return [
    ['category', 'Categoria', [['', 'Tutte'], ...categoryOptions().map(([id, l]) => [String(id), l]), ['-1', 'Senza categoria']]],
    ['supplier', 'Fornitore', [['', 'Tutti'], ...S.suppliers.map((s) => [String(s.id), s.name]), ['-1', 'Senza fornitore']]],
    ['brand', 'Marca', own('Tutte', items.map((i) => i.product.brand))],
    ['size', 'Taglia', own('Tutte', items.map((i) => i.size))],
    ['color', 'Colore', own('Tutti', items.map((i) => i.color))],
    ['stock', 'Quantità', STOCK_STATES],
    ['unit', 'Si vende', [['', 'In ogni modo'], ['pz', 'A pezzi'], ['m', 'A metri'], ['kg', 'A peso']]],
  ].map(([key, label, options]) => {
    // Un valore salvato che non esiste più in catalogo resta visibile, per poterlo togliere.
    if (f[key] && !options.some(([v]) => v.toLowerCase() === f[key].toLowerCase())) options = [...options, [f[key], f[key]]];
    const el = select(options, options.find(([v]) => v.toLowerCase() === f[key].toLowerCase())?.[0] ?? '', { class: f[key] ? 'active' : '' });
    return { key, el, box: field(label, el) };
  });
}

// Griglia dei filtri. onChange viene chiamata dopo ogni scelta.
function filterPanel(f, onChange) {
  const panel = h('div', { class: 'filters' });
  const draw = () => {
    const selects = filterSelects(f);
    for (const s of selects) s.el.addEventListener('change', () => { f[s.key] = s.el.value; s.el.classList.toggle('active', !!s.el.value); onChange(); });
    panel.replaceChildren(...selects.map((s) => s.box),
      button('Azzera filtri', () => { Object.assign(f, noFilters()); draw(); onChange(true); }, 'small filters-reset'));
  };
  draw();
  return panel;
}

function describeFilters(f) {
  const parts = [];
  if (f.q) parts.push(`"${f.q}"`);
  if (f.category) parts.push(f.category === '-1' ? 'Senza categoria' : categoryOptions().find(([id]) => String(id) === f.category)?.[1]);
  if (f.supplier) parts.push(f.supplier === '-1' ? 'Senza fornitore' : S.suppliers.find((s) => String(s.id) === f.supplier)?.name);
  parts.push(f.brand, f.size && `taglia ${f.size}`, f.color, f.stock && STOCK_STATES.find(([v]) => v === f.stock)?.[1],
    f.unit && { pz: 'a pezzi', m: 'a metri', kg: 'a peso' }[f.unit]);
  return parts.filter(Boolean).join(' · ') || 'Tutto il magazzino';
}

const atCost = (list) => list.reduce((s, i) => s + Math.round(Math.max(0, i.stock) * i.product.cost), 0);
const atPrice = (list) => list.reduce((s, i) => s + Math.round(Math.max(0, i.stock) * i.sellPrice), 0);
const pieces = (list) => list.reduce((s, i) => s + Math.max(0, i.stock), 0);
const round3 = (n) => Math.round(n * 1000) / 1000;
const signed = (n) => (n > 0 ? '+' : '') + num(n);

// ---------- pagina ----------
pages.magazzino = async (view) => {
  await importOldCount();
  const movements = tab.magazzino === 'movimenti' ? await api('/api/movements') : [];
  const inventories = await api('/api/inventories');
  const tracked = allItems().filter(tracksStock);
  const low = tracked.filter(isLow);
  const noCost = tracked.filter((i) => i.stock > 0 && !i.product.cost).length;
  view.append(header('Magazzino', 'Quanta merce c’è, cosa manca e tutto quello che entra o esce.',
    button('Registra una perdita', lossDialog), button('Nuovo inventario', () => inventoryEditor(), 'primary', 'piu')),
  h('div', { class: 'kpis' },
    kpi('Pezzi in negozio', num(pieces(tracked)), `${tracked.length} articoli diversi`),
    kpi('Valore a prezzo di acquisto', money(atCost(tracked)), noCost ? `senza IVA · ${noCost} senza costo inserito` : 'quanto ti è costata, senza IVA', noCost ? 'warn' : ''),
    kpi('Valore a prezzo di vendita', money(atPrice(tracked)), 'quanto incasseresti, IVA compresa'),
    kpi('Da riordinare', num(low.length), 'finiti o sotto la scorta minima', low.length ? 'warn' : '')),
  tabBar('magazzino', [['giacenze', 'Giacenze'], ['inventari', `Inventari (${inventories.length})`], ['riordino', `Da riordinare (${low.length})`], ['movimenti', 'Movimenti']]));

  if (tab.magazzino === 'inventari') return inventoryCards(view, inventories);
  if (tab.magazzino === 'movimenti') {
    view.append(card(h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0;flex:1' }, 'Ultimi movimenti'),
      button('Esporta tutto', () => download('/api/export/movements'), 'small')),
    table(['Quando', 'Cosa è successo', 'Articolo', '>Quantità', 'Nota'], movements.map((m) => h('tr', {},
      h('td', { class: 'mute' }, dateIt(m.ts)), h('td', {}, badge(TYPE_NAMES[m.type] || m.type, m.type === 'perdita' ? 'bad' : m.type === 'carico' ? 'ok' : '')),
      h('td', {}, m.name, h('div', { class: 'mute' }, variantLabel(m))),
      h('td', { class: 'r ' + (m.qty < 0 ? 'bad' : 'ok') }, signed(m.qty)),
      h('td', { class: 'mute' }, m.note))))));
    return;
  }
  const source = tab.magazzino === 'riordino' ? low : tracked;
  const body = h('div', {});
  const draw = () => {
    const list = source.filter((i) => matchItem(i, stockFilters));
    body.replaceChildren(
      h('div', { class: 'summary' }, h('span', {}, h('b', {}, num(list.length)), list.length === 1 ? ' articolo' : ' articoli'), h('span', {}, h('b', {}, num(pieces(list))), ' pezzi'),
        h('span', {}, 'acquisto ', h('b', {}, money(atCost(list)))), h('span', {}, 'vendita ', h('b', {}, money(atPrice(list))))),
      table(['Articolo', 'Marca', 'Codice', '>Scorta min.', '>Acquisto', '>Vendita', '>In magazzino'], list.slice(0, 500).map((i) => h('tr', { class: 'click', onclick: () => editProduct(i.product, { variantId: i.id }) },
        h('td', {}, itemCell(i.photo, i.name, i.label)), h('td', { class: 'mute' }, i.product.brand), h('td', { class: 'mute' }, i.barcode),
        h('td', { class: 'r mute' }, i.min_stock ? num(i.min_stock) : '—'),
        h('td', { class: 'r' }, money(i.product.cost)), h('td', { class: 'r' }, money(i.sellPrice)),
        h('td', { class: 'r' }, badge(stockText(i), i.stock <= 0 ? 'bad' : isLow(i) ? 'warn' : 'ok')))),
      source.length ? 'Nessun articolo con questi filtri.' : tab.magazzino === 'riordino' ? 'Niente da riordinare.' : 'Nessun articolo: aggiungili in Prodotti.'),
      list.length > 500 ? h('p', { class: 'mute' }, 'Sono mostrati i primi 500: restringi i filtri.') : '');
  };
  const search = input(stockFilters.q, { class: 'search', placeholder: 'Cerca per nome, marca, codice…', oninput: (e) => { stockFilters.q = e.target.value; draw(); } });
  view.append(card(search, filterPanel(stockFilters, (reset) => { if (reset) search.value = ''; draw(); })), card(body));
  draw();
};

// ---------- inventari salvati ----------
function completeInventory({ id, counted, different, selection, done }) {
  confirmBox('Completare l’inventario?', `Hai contato ${counted} articoli: ${different} hanno una differenza e la loro quantità in magazzino diventa quella contata, in più o in meno. Gli articoli non contati non cambiano.`, async () => {
    await api(`/api/inventories/${id}/apply`, { selection });
    done?.();
    tab.magazzino = 'inventari';
    await reload();
    if (location.hash === '#inventario/' + id) await render(); else location.hash = 'inventario/' + id;
    toast('Inventario completato: magazzino aggiornato');
  }, 'Aggiorna il magazzino');
}

// Il conteggio lasciato a metà con la versione precedente diventa un inventario salvato.
async function importOldCount() {
  const old = load('stocktake', []);
  const known = new Set(allItems().map((i) => i.id));
  const items = old.filter((c) => known.has(c.id)).map((c) => ({ variant_id: c.id, n: c.n }));
  if (items.length) await api('/api/inventories', { name: 'Conteggio in sospeso', filters: noFilters(), items });
  localStorage.removeItem('stocktake');
}

function inventoryCards(view, list) {
  if (!list.length) {
    view.append(card(empty('magazzino', 'Un inventario salva i filtri che scegli e i pezzi che conti. Lo puoi lasciare a metà e riprendere.',
      button('Nuovo inventario', () => inventoryEditor(), 'primary'))));
    return;
  }
  view.append(h('div', { class: 'grid inventories' }, list.map((inv) => {
    const rows = inventoryRows(inv, {});
    const t = rowTotals(rows);
    const pics = rows.slice(0, 4);
    return h('button', { type: 'button', class: 'tile', onclick: () => { location.hash = 'inventario/' + inv.id; } },
      h('div', { class: 'mosaic row4' }, [0, 1, 2, 3].map((n) => (pics[n] ? thumb(pics[n].photo, pics[n].name, 'fill') : h('div', { class: 'thumb fill' })))),
      h('div', { class: 'name' }, inv.name),
      h('div', { class: 'mute' }, describeFilters(inv.filters)),
      h('div', { class: 'meta' }, inv.applied_at ? badge('Completato', 'ok') : badge('Da completare', 'warn'), h('span', { class: 'mute' }, dateIt(inv.applied_at || inv.updated_at).slice(0, 10))),
      h('div', { class: 'meta' }, h('span', { class: 'mute' }, 'Acquisto'), h('b', {}, money(t.cost))),
      h('div', { class: 'meta' }, h('span', { class: 'mute' }, 'Vendita'), h('b', {}, money(t.price))),
      h('div', { class: 'meta' }, h('span', {}, `${t.counted} di ${t.articles} contati`),
        t.minus || t.plus ? badge(`differenze ${money(t.diffValue)}`, t.diffValue < 0 ? 'bad' : 'warn') : t.counted ? badge('tutto torna', 'ok') : null));
  })));
}

function copyInventory(inv) {
  tab.magazzino = 'inventari';
  location.hash = 'magazzino';
  inventoryEditor({ name: `${inv.name} (nuovo)`.slice(0, 80), filters: { ...inv.filters }, items: [] });
}

function removeInventory(inv, done) {
  confirmBox('Eliminare l’inventario?', inv.applied_at ? `"${inv.name}" sparisce dall’elenco. Le correzioni già fatte al magazzino restano.` : `"${inv.name}" e il suo conteggio verranno eliminati.`, async () => {
    await api(`/api/inventories/${inv.id}`, null, 'DELETE');
    done?.();
    await refresh();
  }, 'Elimina');
}

function inventoryEditor(saved) {
  let id = saved?.id || null;
  const f = { ...noFilters(), ...saved?.filters };
  const counts = new Map((saved?.items || []).map((c) => [c.variant_id, { n: c.n, e: c.e }]));
  const items = allItems().filter(tracksStock);
  const byId = new Map(items.map((i) => [i.id, i]));
  let show = 'tutti';
  let changed = false;
  let applied = false;
  let lastScanned = null;
  let timer;
  let queue = Promise.resolve();

  const name = input(saved?.name || `Inventario del ${dateIt(today())}`, { maxLength: 80 });
  const status = h('span', { class: 'mute' }, id ? 'Salvato' : '');
  const summary = h('div', { class: 'summary sticky' });
  const body = h('div', {});
  const views = h('div', {});

  const counted = () => [...counts].filter(([vid, c]) => c.n !== null && byId.has(vid));
  const diffOf = (i) => { const c = counts.get(i.id); return c && c.n !== null ? round3(c.n - c.e) : null; };

  // Si salva da solo: un inventario lungo non si perde chiudendo o spegnendo.
  function save() {
    clearTimeout(timer);
    if (!changed || applied) return queue;
    changed = false;
    const data = { name: name.value, filters: { ...f }, items: counted().map(([variant_id, c]) => ({ variant_id, n: c.n })) };
    queue = queue.catch(() => {}).then(async () => {
      try {
        const r = await api('/api/inventories', { id, ...data });
        id = r.id;
        status.textContent = 'Salvato';
      } catch (e) { changed = true; status.textContent = 'Non salvato'; throw e; }
    });
    return queue;
  }
  const touch = () => { changed = true; status.textContent = 'Salvataggio…'; clearTimeout(timer); timer = setTimeout(guard(save), 700); };

  function setCount(i, n) {
    const before = counts.get(i.id);
    counts.set(i.id, { n, e: before && before.n === n ? before.e : i.stock });
    touch();
  }

  function visible() {
    let list = items.filter((i) => matchItem(i, f));
    // Quello appena scansionato e quelli già contati si vedono sempre nella scheda "Contati".
    if (show === 'contati') list = items.filter((i) => counts.get(i.id)?.n !== null && counts.has(i.id));
    else if (show === 'differenze') list = items.filter((i) => diffOf(i));
    else if (show === 'mancanti') list = list.filter((i) => !(counts.get(i.id)?.n >= 0 && counts.get(i.id)?.n !== null));
    if (lastScanned && byId.has(lastScanned)) list = [byId.get(lastScanned), ...list.filter((i) => i.id !== lastScanned)];
    return list;
  }

  function drawSummary() {
    const rows = counted();
    let minus = 0, plus = 0, value = 0;
    for (const [vid] of rows) {
      const d = diffOf(byId.get(vid));
      if (d < 0) minus -= d; else plus += d;
      value += Math.round(d * byId.get(vid).product.cost);
    }
    summary.replaceChildren(h('span', {}, h('b', {}, num(rows.length)), ' contati'), h('span', { class: minus ? 'bad' : '' }, 'mancano ', h('b', {}, num(minus))),
      h('span', {}, 'in più ', h('b', {}, num(plus))), h('span', {}, 'differenza al costo ', h('b', {}, money(value))), h('span', { style: 'margin-left:auto' }, status));
    // Valore di tutta la merce scelta: dove non si è ancora contato vale la quantità che risulta.
    const chosen = items.filter((i) => matchItem(i, f) || counts.get(i.id)?.n >= 0 && counts.get(i.id)?.n !== null)
      .map((i) => ({ i, q: Math.max(0, counts.get(i.id)?.n ?? i.stock) }));
    summary.append(h('div', { style: 'width:100%' }, `Merce scelta: ${chosen.length} articoli · a prezzo di acquisto `,
      h('b', {}, money(chosen.reduce((t, x) => t + Math.round(x.q * x.i.product.cost), 0))), ' · a prezzo di vendita ',
      h('b', {}, money(chosen.reduce((t, x) => t + Math.round(x.q * x.i.sellPrice), 0)))));
  }

  function row(i) {
    const c = counts.get(i.id);
    const diffCell = h('td', { class: 'r' });
    const drawDiff = () => {
      const d = diffOf(i);
      diffCell.replaceChildren(d === null ? h('span', { class: 'mute' }, 'da contare') : badge(d ? signed(d) : 'torna', d < 0 ? 'bad' : d > 0 ? 'warn' : 'ok'));
    };
    const box = input(c && c.n !== null ? num(c.n) : '', { class: 'count', inputMode: 'decimal', placeholder: '—', onchange: (e) => {
      const text = e.target.value.trim();
      const n = text === '' ? null : parseNum(text);
      if (n !== null && !(n >= 0)) { toast('Quantità non valida', true); e.target.value = ''; }
      setCount(i, n !== null && n >= 0 ? round3(n) : null);
      drawDiff(); drawSummary();
    } });
    drawDiff();
    return h('tr', { class: i.id === lastScanned ? 'found' : '' }, h('td', {}, itemCell(i.photo, i.name, i.label)),
      h('td', { class: 'mute' }, [i.product.brand, i.product.category].filter(Boolean).join(' · ')),
      h('td', { class: 'r' }, stockText(i)), h('td', {}, box),
      h('td', {}, button('Come risulta', () => { box.value = num(Math.max(0, i.stock)); setCount(i, Math.max(0, i.stock)); drawDiff(); drawSummary(); }, 'small')),
      diffCell);
  }

  function draw() {
    views.replaceChildren(segmented([['tutti', 'Tutti'], ['mancanti', 'Da contare'], ['contati', 'Contati'], ['differenze', 'Con differenze']], show,
      (v) => { show = v; lastScanned = null; draw(); }));
    const list = visible();
    body.replaceChildren(table(['Articolo', 'Marca e categoria', '>Risultano', 'Contati', '', '>Differenza'], list.slice(0, 300).map(row),
      show === 'tutti' ? 'Nessun articolo con questi filtri.' : 'Nessun articolo in questo elenco.'),
    h('p', { class: 'mute' }, list.length > 300 ? `Mostrati 300 articoli su ${list.length}: restringi i filtri.` : `${list.length} articoli in elenco.`));
    drawSummary();
  }

  const search = input(f.q, { class: 'search', autocomplete: 'off', placeholder: 'Scansiona un pezzo per contarlo, oppure scrivi per cercare…',
    oninput: (e) => { f.q = e.target.value; lastScanned = null; draw(); },
    onkeydown: (e) => {
      const code = e.target.value.trim();
      if (e.key !== 'Enter' || !code) return;
      e.preventDefault();
      const i = findByCode(code);
      if (!i || !byId.has(i.id)) { if (looksLikeCode(code) && !visible().length) { toast('Codice non trovato: ' + code, true); e.target.select(); } return; }
      e.target.value = f.q = '';
      setCount(byId.get(i.id), round3((counts.get(i.id)?.n || 0) + 1));
      lastScanned = i.id;
      draw();
    } });
  name.addEventListener('input', touch);
  const panel = filterPanel(f, (reset) => { if (reset) search.value = ''; lastScanned = null; touch(); draw(); });

  let dlg;
  // Chiude il conteggio: salva, chiede conferma e corregge il magazzino.
  const complete = async () => {
    const rows = counted();
    if (!rows.length) throw new Error('Non hai ancora contato niente');
    changed = true;
    await save();
    completeInventory({ id, counted: rows.length, different: rows.filter(([vid]) => diffOf(byId.get(vid))).length,
      selection: items.filter((i) => matchItem(i, f)).map((i) => i.id), done: () => { applied = true; dlg.close(); } });
    return false;
  };

  dlg = modal(saved?.id ? 'Riprendi l’inventario' : 'Nuovo inventario', h('div', {},
    h('div', { class: 'section' }, field('Nome di questo inventario', name)),
    h('div', { class: 'section' }, h('h3', { style: 'margin-bottom:10px' }, 'Cosa vuoi contare'), search, panel),
    h('div', { class: 'section' }, views, summary, body)), {
    saveLabel: 'Completa e aggiorna il magazzino', cancelLabel: 'Salva, continuo dopo', onSave: complete,
    extra: [
      saved?.id ? button('Elimina', () => removeInventory(saved, () => { applied = true; dlg.close(); }), 'danger') : null].filter(Boolean),
    onClose: guard(async () => {
      await save();
      if (!applied && id && /^#(magazzino|inventario)/.test(location.hash)) await render();
    }),
  });
  dlg.classList.add('wide');
  draw();
  search.focus();
}
