'use strict';
// Prima schermata: come va oggi, cosa c'è da fare e le azioni più usate.
pages.panoramica = async (view) => {
  const o = await api('/api/overview');
  const low = allItems().filter(tracksStock).filter((i) => i.min_stock > 0 && i.stock <= i.min_stock || i.stock <= 0).sort((a, b) => a.stock - b.stock);
  const go = (hash) => () => { location.hash = hash; };
  // Una scansione fatta da qui apre la cassa con l'articolo già nel carrello.
  const picker = itemPicker((item) => { pendingItem = item; location.hash = 'cassa'; }, { placeholder: 'Scansiona o cerca un articolo per venderlo…' });
  const change = o.lastMonth.total > 0 ? Math.round(((o.month.total - o.lastMonth.total) / o.lastMonth.total) * 100) : null;
  const max = Math.max(1, ...o.trend.map((t) => t.total));
  const hour = new Date().getHours();
  const title = (text, label, action) => h('div', { class: 'row', style: 'margin-bottom:12px' }, h('h2', { style: 'margin:0;flex:1' }, text), label ? button(label, action, 'small ghost') : null);
  const quick = (iconName, label, action) => h('button', { type: 'button', class: 'quick', onclick: action }, icon(iconName), label);
  const openSale = guard(async (id) => saleDialog(await api('/api/sales/' + id)));
  const agenda = [...o.late.map((e) => ({ kind: 'merce', id: e.id, day: e.day, title: e.title, detail: ['in ritardo', e.supplier].filter(Boolean).join(' · '), event: e })), ...o.agenda];

  view.append(header(hour < 13 ? 'Buongiorno' : hour < 18 ? 'Buon pomeriggio' : 'Buonasera', `${capital(longDay(o.day))}. Ecco come va il negozio.`),
    picker.el,
    h('div', { class: 'quicks' }, quick('cassa', 'Apri la cassa', go('cassa')), quick('prodotti', 'Nuovo prodotto', () => editProduct()), quick('acquisti', 'Carica merce', () => purchaseDialog()),
      quick('workshop', 'Nuovo workshop', () => workshopDialog()), quick('calendario', 'Nuovo impegno', () => eventDialog()), quick('chiusura', 'Chiudi la cassa', go('chiusura'))),
    h('div', { class: 'kpis' },
      kpi('Incasso di oggi', money(o.today.total), `${o.today.count} ${o.today.count === 1 ? 'vendita' : 'vendite'} · ieri ${money(o.yesterday.total)}`),
      kpi('Incasso del mese', money(o.month.total), change === null ? `${o.month.count} vendite` : `${change > 0 ? '+' : ''}${change}% sugli stessi giorni del mese scorso`),
      kpi('Utile stimato del mese', money(o.month.profit), 'tolti IVA, merce e spese', o.month.profit < 0 ? 'bad' : 'ok'),
      kpi('Da incassare', money(o.toCollect), 'dagli iscritti ai workshop', o.toCollect ? 'warn' : '')),
    h('div', { class: 'overview' },
      card(title('Incassi degli ultimi 14 giorni', 'Statistiche', go('statistiche')), h('div', { class: 'chart small' }, o.trend.map((t) => h('div', { title: `${longDay(t.k)}: ${money(t.total)}`, class: t.k === o.day ? 'now' : '' },
        h('i', { style: `height:${Math.max(0, (t.total / max) * 85)}%` }), h('span', {}, Number(t.k.slice(8))))))),
      card(title('Prossimi impegni', 'Calendario', go('calendario')), agenda.length ? agenda.slice(0, 5).map((e) => agendaRow(e, true)) : h('div', { class: 'empty' }, 'Niente nei prossimi 30 giorni.'),
        agenda.length > 5 ? h('div', { class: 'mute' }, `e altri ${agenda.length - 5} nei prossimi 30 giorni`) : null),
      card(title('Ultime vendite', 'Tutte', go('vendite')), table(['Quando', 'Articoli', '>Totale'], o.sales.map((s) => h('tr', { class: 'click', onclick: () => openSale(s.id) },
        h('td', { class: 'mute', style: 'white-space:nowrap' }, s.ts.slice(0, 10) === o.day ? s.ts.slice(11, 16) : day(s.ts)), h('td', {}, h('div', { class: 'clamp' }, s.summary)),
        h('td', { class: 'r' }, s.cancelled_at ? h('s', {}, money(s.total)) : h('b', {}, money(s.total))))), 'Ancora nessuna vendita.')),
      card(title('Prossimi workshop', 'Tutti', go('workshop')), o.workshops.length ? o.workshops.map((w) => h('button', { type: 'button', class: 'agenda-item', onclick: go('workshop/' + w.id) },
        thumb(w.image, w.title), h('span', { class: 'body' }, h('b', {}, w.title), h('small', {}, `${capital(longDay(nextDate(w).day))} ${hours(nextDate(w))}`), seatsBar(w)))) : h('div', { class: 'empty' }, 'Nessun workshop in programma.')),
      card(title(`Da riordinare (${low.length})`, 'Magazzino', () => { tab.magazzino = 'riordino'; location.hash = 'magazzino'; }), table(['Articolo', '>Rimasti'], low.slice(0, 5).map((i) => h('tr', { class: 'click', onclick: () => editProduct(i.product, { variantId: i.id }) },
        h('td', {}, itemCell(i.photo, i.name, i.label)), h('td', { class: 'r' }, badge(stockText(i), i.stock <= 0 ? 'bad' : 'warn')))), 'Niente da riordinare.'))));
  return picker.box;
};
