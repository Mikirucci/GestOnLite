'use strict';
// Acquisti, vendite, clienti, spese, statistiche, chiusura e impostazioni.
let currentScan = null;
const tab = { clienti: 'tutti', inventario: 'riepilogo', magazzino: 'giacenze', acquisti: 'carichi', statistiche: 'panoramica', impostazioni: 'negozio' };
const tabBar = (page, items) => tabs(items, tab[page], (id) => { tab[page] = id; render(); });

let renderCount = 0;
async function render() {
  const [page, arg] = location.hash.slice(1).split('/');
  const name = pages[page] ? page : 'panoramica';
  const turn = ++renderCount;
  const view = h('div', {});
  currentScan = null;
  buildNav();
  document.getElementById('view').replaceChildren(view);
  // Dopo un aggiornamento la vecchia finestra può essere ancora aperta: va riavviata.
  if (S.version !== APP_VERSION) {
    view.append(h('div', { class: 'banner' }, 'Il programma è stato aggiornato: chiudi il gestionale e riaprilo.'));
    return;
  }
  try {
    const scan = await pages[name](view, arg);
    if (turn === renderCount) currentScan = scan || null;
  } catch (e) { toast(e.message, true); }
}
async function refresh() { await reload(); await render(); }

const itemCell = (photo, name, detail) => h('div', { class: 'cell' }, thumb(photo, name), h('div', {}, name, detail ? h('div', { class: 'mute' }, detail) : null));
const tracksStock = (i) => i.unit !== 'servizio';
const photoOf = (variantId) => allItems().find((i) => i.id === variantId)?.photo;
const TYPE_NAMES = { iniziale: 'Giacenza iniziale', carico: 'Carico', vendita: 'Vendita', reso: 'Reso', annullo: 'Annullo', perdita: 'Perdita', inventario: 'Inventario', rettifica: 'Correzione a mano' };

function lossDialog() {
  let chosen = null;
  const picked = h('div', { class: 'mute', style: 'margin-bottom:14px' }, 'Nessun articolo scelto: scansionalo o cercalo qui sopra.');
  const picker = itemPicker((i) => { chosen = i; picked.replaceChildren(itemCell(i.photo, i.name, [i.label, `in magazzino: ${stockText(i)}`].filter(Boolean).join(' · '))); }, { filter: tracksStock });
  const qty = input('1', { inputMode: 'decimal' });
  const reason = select(S.lossReasons.map((r) => [r, r]), S.lossReasons[0]);
  const note = input('');
  modal('Registra una perdita', h('div', {}, h('div', { class: 'section' }, h('h3', { style: 'margin-bottom:10px' }, 'Quale articolo'), picker.el, picked),
    h('div', { class: 'section' }, h('div', { class: 'form' }, field('Quantità', qty), field('Motivo', reason), field('Nota', note, 'wide')))), {
    narrow: true, saveLabel: 'Registra',
    onSave: async () => {
      if (!chosen) throw new Error('Scegli un articolo');
      await api('/api/losses', { variant_id: chosen.id, qty: parseNum(qty.value), reason: reason.value, note: note.value });
      await refresh(); toast('Perdita registrata');
    },
  });
  picker.box.focus();
}

// ---------- acquisti e fornitori ----------
pages.acquisti = async (view) => {
  const [purchases, expected] = await Promise.all([api('/api/purchases'), api('/api/arrivals')]);
  view.append(header('Acquisti', 'La merce che arriva e i fornitori.',
    button('Nuovo fornitore', () => contactDialog('suppliers')), button('Merce in arrivo', () => eventDialog({ type: 'merce' })), button('Carica merce', purchaseDialog, 'primary', 'piu')),
  tabBar('acquisti', [['carichi', 'Carichi di merce'], ['fornitori', `Fornitori (${S.suppliers.length})`]]));
  if (tab.acquisti === 'fornitori') {
    view.append(card(S.suppliers.length ? table(['Nome', 'Indirizzo', 'Telefono', 'Email', 'P.IVA', 'Note'], S.suppliers.map((s) => h('tr', { class: 'click', onclick: () => contactDialog('suppliers', s) },
      h('td', {}, itemCell(null, s.name)), h('td', {}, s.address, h('div', { class: 'mute' }, [s.cap, s.city].filter(Boolean).join(' '))), h('td', {}, s.phone), h('td', {}, s.email), h('td', {}, s.vat_number), h('td', { class: 'mute' }, s.notes))))
      : empty('acquisti', 'Aggiungi i fornitori da cui compri.', button('Nuovo fornitore', () => contactDialog('suppliers'), 'primary'))));
    return;
  }
  if (expected.length) {
    view.append(card(h('h2', {}, 'In arrivo'), expected.map((e) => h('div', { class: 'agenda-row' }, dateBlock(e.day),
      h('div', { class: 'grow' }, h('b', {}, e.title), h('div', { class: 'mute' }, [e.supplier, e.time, e.note].filter(Boolean).join(' · '))),
      e.day < today() ? badge('in ritardo', 'warn') : null,
      button('Modifica', () => eventDialog(e), 'small'), button('È arrivata', () => purchaseDialog({ arrival: e }), 'small primary')))));
  }
  view.append(card(purchases.length ? table(['Quando', 'Fornitore', 'Documento', 'Articoli', '>Totale'], purchases.map((p) => h('tr', {},
    h('td', { class: 'mute' }, dateIt(p.ts)), h('td', {}, p.supplier || '—'), h('td', {}, p.doc), h('td', { class: 'mute' }, p.summary), h('td', { class: 'r' }, money(p.total)))))
    : empty('acquisti', 'Quando arriva la merce, registrala qui: le quantità si aggiornano da sole.', button('Carica merce', purchaseDialog, 'primary'))));
};

function contactDialog(kind, row) {
  const supplier = kind === 'suppliers';
  const keys = [['name', 'Nome *'], ['phone', 'Telefono'], ['email', 'Email'], ...(supplier ? [['vat_number', 'P.IVA'], ['address', 'Indirizzo'], ['city', 'Città'], ['cap', 'CAP']] : []), ['notes', 'Note']];
  const f = Object.fromEntries(keys.map(([k]) => [k, input(row?.[k])]));
  let dlg;
  dlg = modal(row ? row.name : supplier ? 'Nuovo fornitore' : 'Nuovo cliente',
    h('div', { class: 'section' }, h('div', { class: 'form' }, keys.map(([k, l]) => field(l, f[k], k === 'name' || k === 'notes' || k === 'address' ? 'wide' : '')))), {
      narrow: true,
      extra: row ? [button('Elimina', () => confirmBox('Eliminare?', `"${row.name}" verrà eliminato. Vendite e acquisti restano nello storico.`, async () => {
        await api(`/api/${kind}/${row.id}`, null, 'DELETE'); dlg.close(); await refresh();
      }, 'Elimina'), 'danger')] : [],
      onSave: async () => {
        await api('/api/' + kind, { id: row?.id, ...Object.fromEntries(keys.map(([k]) => [k, f[k].value])) });
        await refresh(); toast('Salvato');
      },
    });
  if (!row) f.name.focus();
}

function purchaseDialog({ arrival } = {}) {
  const lines = [];
  const body = h('div', {});
  const total = h('span', {});
  const sum = () => { total.textContent = money(lines.reduce((s, l) => s + Math.round(parseNum(l.qty.value) * cents(l.cost.value)), 0)); };
  const draw = () => {
    body.replaceChildren(table(['Articolo', 'Quantità', 'Costo cad. €', ''], lines.map((l) => h('tr', {},
      h('td', {}, itemCell(l.item.photo, l.item.name, l.item.label)), h('td', {}, l.qty), h('td', {}, l.cost),
      h('td', { class: 'r' }, button('✕', () => { lines.splice(lines.indexOf(l), 1); draw(); }, 'small ghost')))),
    'Scansiona o cerca la merce arrivata.'));
    sum();
  };
  const picker = itemPicker((i) => {
    const l = lines.find((x) => x.item.id === i.id);
    if (l) l.qty.value = num(parseNum(l.qty.value) + 1);
    else lines.push({ item: i, qty: input('1', { style: 'width:90px', inputMode: 'decimal', oninput: sum }), cost: input(decimal(i.product.cost), { style: 'width:110px', inputMode: 'decimal', oninput: sum }) });
    draw();
  }, { filter: tracksStock });
  const supplier = select([['', 'Nessuno'], ...S.suppliers.map((s) => [s.id, s.name])], arrival?.supplier_id);
  const doc = input('', { placeholder: 'Numero fattura o DDT' });
  draw();
  modal('Carica merce', h('div', {},
    section(1, 'Da chi arriva', 'Facoltativo, utile per ritrovare il documento.', h('div', { class: 'form' }, field('Fornitore', supplier), field('Documento', doc))),
    section(2, 'Cosa è arrivato', 'Ogni scansione aggiunge 1 alla quantità.', picker.el, body,
      h('div', { class: 'total' }, h('span', {}, 'Totale senza IVA'), total))), {
    saveLabel: 'Registra il carico',
    onSave: async () => {
      await api('/api/purchases', { supplier_id: supplier.value, doc: doc.value, event_id: arrival?.id,
        items: lines.map((l) => ({ variant_id: l.item.id, qty: parseNum(l.qty.value), unit_cost: cents(l.cost.value) })) });
      await refresh(); toast('Merce caricata in magazzino');
    },
  });
  picker.box.focus();
}

// ---------- periodi ----------
const monthStart = () => today().slice(0, 8) + '01';
const iso = (y, m, d) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
function periodBar(range, set) {
  const y = Number(today().slice(0, 4)), m = Number(today().slice(5, 7));
  const presets = [['Oggi', today(), today()], ['Questo mese', monthStart(), today()], ['Mese scorso', iso(y, m - 1, 1), iso(y, m, 0)],
    ['Quest’anno', `${y}-01-01`, today()], ['Anno scorso', `${y - 1}-01-01`, `${y - 1}-12-31`]];
  const current = presets.find((p) => p[1] === range.from && p[2] === range.to)?.[0];
  return h('div', { class: 'row', style: 'margin-bottom:18px' },
    segmented(presets.map(([l]) => [l, l]), current, (l) => { const p = presets.find((x) => x[0] === l); set(p[1], p[2]); }),
    h('span', { style: 'flex:1' }), h('span', { class: 'mute' }, 'dal'),
    input(range.from, { type: 'date', onchange: (e) => e.target.value && set(e.target.value, range.to) }), h('span', { class: 'mute' }, 'al'),
    input(range.to, { type: 'date', onchange: (e) => e.target.value && set(range.from, e.target.value) }));
}

// ---------- vendite ----------
let salesRange = null;
pages.vendite = async (view) => {
  salesRange ||= { from: monthStart(), to: today() };
  const sales = await api(`/api/sales?from=${salesRange.from}&to=${salesRange.to}`);
  const open = guard(async (id) => saleDialog(await api('/api/sales/' + id)));
  const valid = sales.filter((s) => !s.cancelled_at);
  const number = input('', { style: 'width:150px', placeholder: 'Cerca n. vendita', inputMode: 'numeric', onkeydown: (e) => { if (e.key === 'Enter' && e.target.value) open(Number(e.target.value)); } });
  view.append(header('Vendite', 'Lo storico. Tocca una vendita per vedere i dettagli, fare un reso o ristampare.',
    number, button('Esporta tutto', () => download('/api/export/sales'))),
  periodBar(salesRange, (from, to) => { salesRange = { from, to }; render(); }),
  h('div', { class: 'kpis' },
    kpi('Vendite', num(valid.length), 'nel periodo scelto'),
    kpi('Totale venduto', money(valid.reduce((s, x) => s + x.total, 0))),
    kpi('Resi su queste vendite', money(valid.reduce((s, x) => s + x.returned, 0)))),
  card(sales.length ? table(['N.', 'Quando', 'Articoli', 'Cliente', 'Pagamento', '>Totale'], sales.map((s) => h('tr', { class: 'click', onclick: () => open(s.id) },
    h('td', {}, h('b', {}, s.id)), h('td', { class: 'mute' }, dateIt(s.ts)), h('td', {}, s.summary), h('td', {}, s.customer || ''),
    h('td', {}, badge(s.method)),
    h('td', { class: 'r' }, s.cancelled_at ? h('s', {}, money(s.total)) : h('b', {}, money(s.total)),
      s.cancelled_at ? h('div', {}, badge('annullata', 'bad')) : s.returned ? h('div', {}, badge(`reso ${money(s.returned)}`, 'warn')) : null))))
    : empty('vendite', 'Nessuna vendita nel periodo scelto.')));
};

function saleDialog(sale) {
  const content = h('div', {},
    h('div', { class: 'row', style: 'margin-bottom:14px' }, badge(dateIt(sale.ts)), badge(sale.method), sale.customer ? badge(sale.customer) : null,
      sale.cancelled_at ? badge(`Annullata il ${dateIt(sale.cancelled_at)}`, 'bad') : null),
    h('div', { class: 'section' }, table(['Articolo', '>Quantità', '>Prezzo', '>Pagato', '>Resi'], sale.items.map((i) => h('tr', {},
      h('td', {}, itemCell(photoOf(i.variant_id), i.name, i.detail)), h('td', { class: 'r' }, num(i.qty)), h('td', { class: 'r' }, money(i.unit_price)),
      h('td', { class: 'r' }, money(i.net)), h('td', { class: 'r' }, i.returned ? num(i.returned) : '—')))),
    h('div', { class: 'total' }, h('span', {}, 'Totale'), h('span', {}, money(sale.total)))),
    sale.returns.map((r) => h('div', { class: 'banner' }, `Reso del ${dateIt(r.ts)}: ${money(r.total)} (${r.method}) ${r.note || ''}`)));
  let dlg;
  const then = (fn) => () => { dlg.close(); fn(); };
  const extra = sale.cancelled_at ? [] : [
    button('Reso o cambio', then(() => returnDialog(sale)), 'primary'),
    button('Stampa', () => printNode(receipt(sale))),
    sale.returns.length ? null : button('Annulla vendita', then(() => confirmBox('Annullare la vendita?',
      `La vendita n. ${sale.id} viene annullata e la merce torna in magazzino.`, async () => {
        await api(`/api/sales/${sale.id}/cancel`, {}); await refresh(); toast('Vendita annullata');
      }, 'Annulla la vendita')), 'danger'),
  ];
  dlg = modal(`Vendita n. ${sale.id}`, content, { extra: extra.filter(Boolean) });
}

function returnDialog(sale) {
  const lines = sale.items.filter((i) => i.returned < i.qty).map((i) => ({
    item: i, qty: input('0', { style: 'width:80px', inputMode: 'decimal' }), restock: h('input', { type: 'checkbox', checked: true }),
  }));
  const method = select([['contanti', 'Contanti'], ['carta', 'Carta'], ['buono', 'Buono acquisto'], ['altro', 'Altro']], sale.method === 'carta' ? 'carta' : 'contanti');
  const note = input('', { placeholder: 'es. taglia sbagliata' });
  modal(`Reso sulla vendita n. ${sale.id}`, h('div', {},
    section(1, 'Cosa torna indietro', 'Scrivi la quantità resa accanto all’articolo.',
      table(['Articolo', '>Rendibili', 'Quantità resa', 'Torna in magazzino'], lines.map((l) => h('tr', {},
        h('td', {}, itemCell(photoOf(l.item.variant_id), l.item.name, l.item.detail)), h('td', { class: 'r' }, num(l.item.qty - l.item.returned)),
        h('td', {}, l.qty), h('td', {}, l.restock))), 'È già stato reso tutto.')),
    section(2, 'Rimborso', 'Per un cambio: registra il reso, poi fai in cassa la vendita dell’articolo nuovo.',
      h('div', { class: 'form' }, field('Rimborso con', method), field('Nota', note)))), {
    saveLabel: 'Registra il reso',
    onSave: async () => {
      const r = await api(`/api/sales/${sale.id}/return`, { method: method.value, note: note.value,
        items: lines.map((l) => ({ sale_item_id: l.item.id, qty: parseNum(l.qty.value), restock: l.restock.checked })) });
      await refresh(); toast(`Reso registrato: da rimborsare ${money(r.returns.at(-1).total)}`);
    },
  });
}

// ---------- clienti e spese ----------
pages.clienti = async (view) => {
  const add = () => contactDialog('customers');
  view.append(header('Clienti', 'Facoltativi: se scegli il cliente in cassa, qui vedi quanto ha comprato.', button('Nuovo cliente', add, 'primary', 'piu')),
    tabBar('clienti', [['tutti', 'Tutti'], ['workshop', 'Clienti workshop']]));
  if (tab.clienti === 'workshop') return workshopCustomers(view);
  view.append(card(S.customers.length ? table(['Cliente', 'Telefono', 'Email', 'Note', '>Acquisti', '>Speso', 'Ultimo'], S.customers.map((c) => h('tr', { class: 'click', onclick: () => contactDialog('customers', c) },
      h('td', {}, itemCell(null, c.name)), h('td', {}, c.phone), h('td', {}, c.email), h('td', { class: 'mute' }, c.notes),
      h('td', { class: 'r' }, c.sales), h('td', { class: 'r' }, money(c.spent)), h('td', { class: 'mute' }, dateIt(c.last).slice(0, 10)))))
      : empty('clienti', 'Nessun cliente registrato.', button('Nuovo cliente', add, 'primary'))));
};

// I filtri restano mentre si aprono e si salvano le schede.
const customerFilter = { text: '', workshop: '', payment: '' };
async function workshopCustomers(view) {
  const workshops = await api('/api/workshops');
  const people = new Map(S.customers.map((c) => [c.id, { c, bookings: [] }]));
  for (const w of workshops) for (const b of w.bookings) people.get(b.customer_id)?.bookings.push({ ...b, workshop: w });
  const list = [...people.values()].filter((p) => p.bookings.length);
  const out = h('div', {});
  const text = input(customerFilter.text, { placeholder: 'Nome, telefono, email, contatti…', type: 'search' });
  const which = select([['', 'Tutti i workshop'], ...workshops.map((w) => [w.id, w.title])], customerFilter.workshop);
  const payment = select([['', 'Tutti'], ['due', 'Da saldare'], ['ok', 'In regola']], customerFilter.payment);
  const draw = () => {
    Object.assign(customerFilter, { text: text.value, workshop: which.value, payment: payment.value });
    const words = searchText(text.value).split(' ').filter(Boolean);
    const rows = list.map(({ c, bookings }) => {
      const shown = bookings.filter((b) => !which.value || b.workshop.id === Number(which.value));
      return {
        c, shown,
        paid: shown.reduce((s, b) => s + b.paid, 0),
        due: shown.reduce((s, b) => s + (b.workshop.cancelled_at ? 0 : Math.max(0, b.due - b.paid)), 0),
        hay: searchText([c.name, c.phone, c.email, ...bookings.map((b) => b.contact)].join(' ')),
      };
    }).filter((r) => r.shown.length && words.every((x) => r.hay.includes(x))
      && (!payment.value || (payment.value === 'due' ? r.due > 0 : r.due === 0)));
    out.replaceChildren(h('p', { class: 'mute' }, rows.length === 1 ? '1 persona' : `${rows.length} persone`),
      table(['Cliente', 'Contatti', 'Workshop', '>Pagato', '>Da pagare'], rows.map((r) => h('tr', { class: 'click', onclick: () => contactDialog('customers', r.c) },
        h('td', {}, itemCell(null, r.c.name)),
        h('td', {}, r.c.phone || '—', h('div', { class: 'mute' }, [r.c.email, r.shown.at(-1).contact].filter(Boolean).join(' · '))),
        h('td', {}, r.shown.map((b) => h('div', {}, h('a', { href: '#workshop/' + b.workshop.id, style: 'color:var(--accent)', onclick: (e) => e.stopPropagation() }, b.workshop.title),
          b.cancelled_at || b.workshop.cancelled_at ? h('span', { class: 'mute' }, '  annullato') : null))),
        h('td', { class: 'r' }, money(r.paid)), h('td', { class: 'r' }, r.due ? badge(money(r.due), 'warn') : '—'))), 'Nessuna persona con questi filtri.'));
  };
  text.addEventListener('input', draw);
  which.addEventListener('change', draw);
  payment.addEventListener('change', draw);
  view.append(card(list.length ? [h('div', { class: 'filters' }, field('Cerca', text, 'double'), field('Workshop', which, 'double'), field('Pagamento', payment)), out]
    : empty('clienti', 'Qui compaiono da soli gli iscritti ai workshop.', button('Vai ai workshop', () => { location.hash = 'workshop'; }, 'primary'))));
  if (list.length) draw();
}

const EXPENSE_TYPES = ['Affitto', 'Utenze', 'Stipendi', 'Tasse', 'Forniture', 'Marketing', 'Manutenzione', 'Altro'];
pages.spese = async (view) => {
  const list = await api('/api/expenses');
  const add = () => {
    let type = 'Utenze';
    const types = h('div', { class: 'choices' });
    const drawTypes = () => types.replaceChildren(...EXPENSE_TYPES.map((t) => h('button', { type: 'button', class: 'choice' + (t === type ? ' on' : ''), onclick: () => { type = t; drawTypes(); } }, t)));
    drawTypes();
    const day = input(today(), { type: 'date' });
    const description = input('', { placeholder: 'es. Bolletta luce' });
    const amount = input('', { inputMode: 'decimal', placeholder: '0,00' });
    modal('Nuova spesa', h('div', {}, section(1, 'Che spesa è', 'Scegli il tipo.', types),
      section(2, 'Quanto e quando', '', h('div', { class: 'form' }, field('Importo €', amount), field('Data', day), field('Descrizione', description, 'wide')))), {
      narrow: true,
      onSave: async () => { await api('/api/expenses', { day: day.value, category: type, description: description.value, amount: cents(amount.value) }); await render(); toast('Spesa salvata'); },
    });
  };
  const sum = (from) => list.filter((x) => x.day >= from).reduce((s, x) => s + x.amount, 0);
  view.append(header('Spese', 'Affitto, bollette e altri costi. La merce si registra in Acquisti, non qui.', button('Nuova spesa', add, 'primary', 'piu')),
    h('div', { class: 'kpis' }, kpi('Questo mese', money(sum(monthStart()))), kpi('Quest’anno', money(sum(today().slice(0, 4) + '-01-01')))),
    card(list.length ? table(['Data', 'Tipo', 'Descrizione', '>Importo', ''], list.map((x) => h('tr', {},
      h('td', {}, dateIt(x.day)), h('td', {}, x.workshop_id ? h('a', { href: '#workshop/' + x.workshop_id }, badge(x.category, 'ok')) : badge(x.category)), h('td', {}, x.description), h('td', { class: 'r' }, h('b', {}, money(x.amount))),
      h('td', { class: 'r' }, button('Elimina', () => confirmBox('Eliminare la spesa?', `${x.category} ${money(x.amount)}`, async () => {
        await api('/api/expenses/' + x.id, null, 'DELETE'); await render();
      }, 'Elimina'), 'small danger')))))
      : empty('spese', 'Nessuna spesa registrata.', button('Nuova spesa', add, 'primary'))));
};

// ---------- statistiche ----------
let statsRange = null;
const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
function barList(title, rows, note) {
  const max = Math.max(1, ...rows.map((r) => r.total));
  return card(h('h2', {}, title), rows.length ? rows.map((r) => h('div', { class: 'hbar' },
    h('div', {}, h('span', {}, r.label, r.qty === undefined ? null : h('span', { class: 'mute' }, `  ${num(r.qty)} venduti`)), h('b', {}, money(r.total))),
    h('div', { class: 'track' }, h('i', { style: `width:${Math.max(0, (r.total / max) * 100)}%` })))) : h('div', { class: 'empty' }, note || 'Nessuna vendita nel periodo.'));
}
const sumList = (rows) => h('div', { class: 'sum' }, rows.map(([l, v]) => h('div', {}, h('span', {}, l), h('span', {}, v))));

pages.statistiche = async (view) => {
  statsRange ||= { from: monthStart(), to: today() };
  const s = await api(`/api/stats?from=${statsRange.from}&to=${statsRange.to}`);
  view.append(header('Statistiche', 'Come sta andando il negozio nel periodo che scegli.'),
    periodBar(statsRange, (from, to) => { statsRange = { from, to }; render(); }),
    tabBar('statistiche', [['panoramica', 'Panoramica'], ['prodotti', 'Cosa si vende'], ['riordini', 'Riordini e novità'], ['incassi', 'Pagamenti e sconti'], ['costi', 'Magazzino e costi']]));

  if (tab.statistiche === 'panoramica') {
    const max = Math.max(1, ...s.trend.map((t) => t.total));
    const short = (k) => (k.length === 7 ? `${MONTHS[k.slice(5) - 1]} ${k.slice(2, 4)}` : `${k.slice(8)}/${k.slice(5, 7)}`);
    view.append(h('div', { class: 'kpis' },
      kpi('Incasso', money(s.revenue), 'al netto dei resi'),
      kpi('Vendite', num(s.count), `scontrino medio ${money(s.average)}`),
      kpi('Pezzi venduti', num(s.pieces)),
      kpi('Utile stimato', money(s.profit), 'quello che resta davvero', s.profit < 0 ? 'bad' : 'ok')),
    card(h('h2', {}, 'Incassi nel tempo'), s.trend.length ? h('div', { class: 'chart' }, s.trend.map((t) => h('div', { title: `${short(t.k)}: ${money(t.total)}` },
      h('i', { style: `height:${Math.max(0, (t.total / max) * 85)}%` }), h('span', {}, short(t.k))))) : h('div', { class: 'empty' }, 'Nessuna vendita nel periodo.')),
    card(h('h2', {}, 'Come si arriva all’utile'), sumList([['Incasso (IVA compresa)', money(s.revenue)], ['IVA', '− ' + money(s.revenue - s.netExVat)],
      ['Costo della merce venduta', '− ' + money(s.cogs)], ['Perdite e ammanchi', '− ' + money(s.losses)], ['Spese del negozio', '− ' + money(s.expenses)], ['Utile stimato', money(s.profit)]]),
    h('p', { class: 'mute' }, 'È una stima per orientarsi, non un conto fiscale: serve che i costi di acquisto siano inseriti.')));
  } else if (tab.statistiche === 'prodotti') {
    view.append(h('div', { class: 'cols' }, barList('Prodotti più venduti', s.topProducts), barList('Per categoria', s.categories),
      barList('Per taglia', s.sizes, 'Nessuna vendita con taglia.'),
      card(h('h2', {}, 'Fermi: in negozio ma non venduti'), table(['Prodotto', '>In magazzino'], s.unsold.map((u) => h('tr', {},
        h('td', {}, u.name), h('td', { class: 'r' }, num(u.stock)))), 'Nessun prodotto fermo.'))));
  } else if (tab.statistiche === 'riordini') {
    const open = (id) => () => { location.hash = 'prodotto/' + id; };
    view.append(h('div', { class: 'kpis' }, kpi('Carichi di merce', num(s.reorders.loads), 'nel periodo'), kpi('Pezzi riordinati', num(s.reorders.pieces)),
      kpi('Prodotti nuovi', num(s.newProducts.length), 'inseriti nel periodo'), kpi('Righe nuove', num(s.newRows), 'taglie e colori inseriti')),
    h('div', { class: 'cols' },
      card(h('h2', {}, 'Prodotti più riordinati'), table(['Prodotto', '>Volte', '>Pezzi', '>Ultimo'], s.reordered.map((r) => h('tr', { class: 'click', onclick: open(r.id) },
        h('td', {}, r.name), h('td', { class: 'r' }, num(r.times)), h('td', { class: 'r' }, num(r.qty)), h('td', { class: 'r mute' }, dateIt(r.last).slice(0, 10)))), 'Nessun carico nel periodo.')),
      card(h('h2', {}, 'Prodotti inseriti'), table(['Prodotto', '>Inserito il'], s.newProducts.slice(0, 50).map((r) => h('tr', { class: 'click', onclick: open(r.id) },
        h('td', {}, r.name), h('td', { class: 'r mute' }, dateIt(r.created_at).slice(0, 10)))), 'Nessun prodotto nuovo nel periodo.'))));
  } else if (tab.statistiche === 'incassi') {
    view.append(h('div', { class: 'kpis' }, kpi('Sconti fatti', money(s.discounts)), kpi('Resi rimborsati', money(s.returns))),
      h('div', { class: 'cols' }, barList('Come pagano i clienti', Object.entries(s.payments).filter(([, v]) => v).map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), total: v })))));
  } else {
    view.append(h('div', { class: 'kpis' },
      kpi('Valore del magazzino', money(s.inventory.atCost), 'al costo, oggi'),
      kpi('Se vendessi tutto', money(s.inventory.atPrice), `${num(s.inventory.pieces)} pezzi a prezzo pieno`),
      kpi('Acquisti di merce', money(s.purchases), 'nel periodo'),
      kpi('Perdite', money(s.losses), 'al costo, con gli ammanchi', s.losses ? 'bad' : ''),
      kpi('Spese', money(s.expenses), 'affitto, bollette…'),
      kpi('Margine sulla merce', money(s.margin), 'venduto senza IVA meno costo')));
  }
};

// ---------- chiusura cassa ----------
let closureDay = null;
pages.chiusura = async (view) => {
  closureDay ||= today();
  const c = await api('/api/closure?day=' + closureDay);
  const cashRefunds = c.refunds.contanti || 0;
  const opening = input(decimal(c.saved?.opening), { inputMode: 'decimal', placeholder: '0,00' });
  const counted = input(decimal(c.saved?.counted), { inputMode: 'decimal', placeholder: '0,00' });
  const note = input(c.saved?.note);
  const expected = () => cents(opening.value) + c.sales.cash - cashRefunds;
  const result = h('div', { class: 'banner', style: 'margin:16px 0' });
  const update = () => {
    const diff = cents(counted.value) - expected();
    result.textContent = `In cassa dovrebbero esserci ${money(expected())}.` + (counted.value ? (diff ? ` Differenza: ${money(diff)}.` : ' I conti tornano.') : '');
  };
  opening.addEventListener('input', update); counted.addEventListener('input', update); update();
  view.append(header('Chiusura cassa', 'A fine giornata conta i contanti e controlla che tornino.',
    input(closureDay, { type: 'date', onchange: (e) => { closureDay = e.target.value || today(); render(); } })),
  h('div', { class: 'kpis' }, kpi('Totale vendite', money(c.sales.total), `${c.sales.count} vendite`), kpi('Contanti', money(c.sales.cash)),
    kpi('Carta', money(c.sales.card)), kpi('Altro', money(c.sales.other))),
  Object.keys(c.refunds).length ? h('div', { class: 'banner' }, 'Resi rimborsati: ' + Object.entries(c.refunds).map(([k, v]) => `${money(v)} (${k})`).join(', ')) : null || '',
  card(h('h2', {}, 'Conta la cassa'), h('div', { class: 'form' }, field('Fondo cassa di inizio giornata €', opening), field('Contanti contati adesso €', counted), field('Nota', note)), result,
    h('div', { class: 'row' }, button('Salva chiusura', guard(async () => {
      await api('/api/closure', { day: closureDay, opening: cents(opening.value), counted: cents(counted.value), note: note.value });
      toast('Chiusura salvata'); await render();
    }), 'primary'), c.saved ? h('span', { class: 'mute' }, `Salvata il ${dateIt(c.saved.ts)}`) : null)));
};

// ---------- impostazioni ----------
pages.impostazioni = async (view) => {
  view.append(header('Impostazioni', 'Dati del negozio e copie di sicurezza.'),
    tabBar('impostazioni', [['negozio', 'Negozio'], ['backup', 'Backup e sicurezza'], ['aggiornamenti', 'Aggiornamenti']]));
  if (tab.impostazioni === 'aggiornamenti') return updatePanel(view);
  const saveSettings = (f) => guard(async () => {
    await api('/api/settings', Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])));
    await refresh(); toast('Impostazioni salvate');
  });
  if (tab.impostazioni === 'negozio') {
    const keys = [['shop_name', 'Nome del negozio'], ['shop_address', 'Indirizzo'], ['shop_phone', 'Telefono'], ['shop_vat', 'P.IVA'], ['receipt_footer', 'Messaggio in fondo al riepilogo']];
    const f = Object.fromEntries(keys.map(([k]) => [k, input(S.settings[k])]));
    view.append(card(h('h2', {}, 'Il tuo negozio'), h('div', { class: 'form' }, keys.map(([k, l]) => field(l, f[k], k === 'receipt_footer' ? 'wide' : ''))),
      h('div', { style: 'margin-top:18px' }, button('Salva', saveSettings(f), 'primary'))));
    return;
  }
  const backups = await api('/api/backups');
  const f = { backup_dir: input(S.settings.backup_dir, { placeholder: 'es. /Volumes/CHIAVETTA oppure E:\\Backup' }) };
  view.append(card(h('h2', {}, 'Seconda copia su chiavetta o disco esterno'),
    h('p', { class: 'mute' }, 'I backup sullo stesso computer non proteggono da un guasto. Scrivi qui il percorso di una cartella esterna: ogni backup verrà copiato anche lì.'),
    h('div', { class: 'row' }, h('div', { class: 'grow', style: 'display:grid' }, f.backup_dir), button('Salva', saveSettings(f), 'primary'))),
  card(h('div', { class: 'row', style: 'margin-bottom:10px' }, h('h2', { style: 'margin:0;flex:1' }, 'Backup disponibili'),
    button('Scarica una copia', () => download('/api/backup/download'), 'small'),
    button('Fai un backup ora', guard(async () => {
      const r = await api('/api/backups', {});
      await render(); toast(r.extraError || 'Backup fatto', Boolean(r.extraError));
    }), 'small primary')),
  h('p', { class: 'mute' }, `Automatici a ogni avvio e ogni ora. I dati sono in ${S.dataDir}. "Scarica una copia" non comprende le foto.`),
  table(['Quando', 'File', '>Dimensione', ''], backups.slice(0, 20).map((b) => h('tr', {},
    h('td', {}, dateIt(b.date)), h('td', { class: 'mute' }, b.name), h('td', { class: 'r' }, `${num(Math.round(b.size / 1024))} KB`),
    h('td', { class: 'r' }, button('Ripristina', () => confirmBox('Ripristinare questo backup?',
      `I dati tornano com’erano il ${dateIt(b.date)}. Quello che c’è adesso viene prima salvato in un altro backup.`, async () => {
        await api('/api/restore', { name: b.name }); await refresh(); toast('Dati ripristinati');
      }, 'Ripristina'), 'small')))))));
};

// ---------- aggiornamenti ----------
async function updatePanel(view) {
  const u = await api('/api/update');
  view.append(card(h('h2', {}, `Versione installata: ${u.versione}`),
    u.fallita ? h('div', { class: 'banner' }, `L’ultimo aggiornamento (versione ${u.fallita}) non è partito: il gestionale è tornato alla versione precedente. Avvisa chi ti ha fornito il programma.`) : null,
    !u.attivo ? h('p', { class: 'mute' }, 'Le nuove versioni si installano con un nuovo file di installazione, che ti consegna chi ti assiste. I tuoi dati restano dove sono.')
      : u.disponibile ? [h('p', {}, h('b', {}, `È disponibile la versione ${u.disponibile.versione}`), u.disponibile.note ? h('div', { class: 'mute' }, u.disponibile.note) : null),
        button('Aggiorna ora', installUpdate, 'primary')]
        : [h('p', { class: 'mute' }, u.controllato ? `Hai l’ultima versione. Controllato il ${dateIt(u.controllato)}.` : 'Premi per controllare se c’è una versione nuova.'),
          button('Cerca aggiornamenti', guard(async () => { await api('/api/update/check', {}); await render(); }))],
    u.attivo ? h('p', { class: 'mute' }, 'Prima di aggiornare viene fatto un backup. Prodotti, vendite e foto restano su questo computer e non vengono inviati a nessuno.') : null));
}

function installUpdate() {
  confirmBox('Aggiornare il gestionale?', 'Ci vuole meno di un minuto. Non chiudere il programma. Il carrello in cassa resta com’è.', async () => {
    const { versione } = await api('/api/update/install', {});
    toast('Aggiornamento in corso…');
    // Aspetta che il programma riparta, con la nuova versione o, se non parte, con la precedente.
    for (let n = 0; n < 90; n++) {
      await new Promise((ok) => setTimeout(ok, 1000));
      let now;
      try { now = await api('/api/update'); } catch { continue; }
      if (now.versione === versione || now.fallita === versione) return location.reload();
    }
    throw new Error('Il gestionale non risponde: chiudilo e riaprilo.');
  }, 'Aggiorna ora');
}

// Avviso in alto quando c'è una versione nuova.
async function updateNotice() {
  try {
    const u = await api('/api/update');
    const old = document.getElementById('update-notice');
    old?.remove();
    if (!u.disponibile) return;
    document.getElementById('view').before(h('div', { id: 'update-notice', class: 'update-notice' },
      h('span', {}, `È disponibile la versione ${u.disponibile.versione} del gestionale.`), button('Aggiorna ora', installUpdate, 'small primary')));
  } catch { /* il resto del programma funziona lo stesso */ }
}
setTimeout(updateNotice, 6000);
setInterval(updateNotice, 10 * 60 * 1000);
window.addEventListener('hashchange', updateNotice);

// Lo scanner si comporta come una tastiera: se nessun campo è attivo, i tasti vanno al campo di scansione.
document.addEventListener('keydown', (e) => {
  if (!currentScan || document.querySelector('dialog[open]') || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1) return;
  if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName)) return;
  currentScan.focus();
});
window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', () => reload().then(render).catch((e) => toast(e.message, true)));
