'use strict';
// Calendario: mese a sinistra, giorno scelto a destra. Workshop e merce si aggiungono da soli.
const KINDS = { workshop: 'Workshop', merce: 'Merce in arrivo', carico: 'Merce arrivata', impegno: 'Impegni' };
const calendarView = { month: null, day: null, hidden: new Set() };

function openAgenda(e) {
  if (e.kind === 'workshop') location.hash = 'workshop/' + e.id;
  else if (e.kind === 'carico') { tab.acquisti = 'carichi'; location.hash = 'acquisti'; }
  else eventDialog(e.event);
}
const agendaRow = (e, withDate) => h('button', { type: 'button', class: `agenda-item k-${e.kind}${e.done ? ' is-done' : ''}`, onclick: () => openAgenda(e) },
  withDate ? dateBlock(e.day) : null,
  h('span', { class: 'body' }, h('b', {}, e.title), h('small', {}, [e.time && (e.end ? `${e.time} – ${e.end}` : e.time), withDate ? KINDS[e.kind] : '', e.detail].filter(Boolean).join(' · ') || KINDS[e.kind])));

pages.calendario = async (view) => {
  const c = calendarView;
  c.day ||= today();
  c.month ||= c.day.slice(0, 7);
  const [y, m] = c.month.split('-').map(Number);
  const first = iso(y, m, 1);
  const lead = (weekday(first) + 6) % 7; // la settimana parte da lunedì
  const weeks = Math.ceil((lead + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7);
  const days = Array.from({ length: weeks * 7 }, (_, n) => iso(y, m, 1 - lead + n));
  const items = await api(`/api/calendar?from=${days[0]}&to=${days.at(-1)}`);
  const go = (n) => { c.month = iso(y, m + n, 1).slice(0, 7); c.day = c.month === today().slice(0, 7) ? today() : c.month + '-01'; render(); };
  const body = h('div', { class: 'calendar' });
  const draw = () => {
    const shown = items.filter((e) => !c.hidden.has(e.kind));
    const of = (d) => shown.filter((e) => e.day === d);
    const picked = of(c.day);
    body.replaceChildren(
      h('div', { class: 'card month' }, h('div', { class: 'weekdays' }, ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'].map((d) => h('span', {}, d))),
        h('div', { class: 'days' }, days.map((d) => {
          const list = of(d);
          return h('button', { type: 'button', class: ['day', d.slice(0, 7) !== c.month && 'out', d === today() && 'today', d === c.day && 'on'].filter(Boolean).join(' '),
            title: capital(longDay(d)), onclick: () => { c.day = d; draw(); }, ondblclick: () => eventDialog({ day: d }) },
          h('span', { class: 'n' }, Number(d.slice(8))),
          list.slice(0, list.length > 3 ? 2 : 3).map((e) => h('span', { class: `pill k-${e.kind}${e.done ? ' is-done' : ''}` }, e.time && e.kind !== 'carico' ? `${e.time} ` : '', e.title)),
          list.length > 3 ? h('span', { class: 'more' }, `altri ${list.length - 2}`) : null);
        }))),
      h('div', { class: 'card dayside' }, h('div', { class: 'mute' }, c.day === today() ? 'Oggi' : capital(WEEKDAYS[weekday(c.day)])),
        h('h2', {}, `${Number(c.day.slice(8))} ${MONTH_NAMES[c.day.slice(5, 7) - 1]} ${c.day.slice(0, 4)}`),
        picked.length ? picked.map((e) => agendaRow(e)) : h('p', { class: 'mute' }, 'Niente in programma.'),
        button('Aggiungi in questo giorno', () => eventDialog({ day: c.day }), '', 'piu')));
  };
  view.append(header(`${capital(MONTH_NAMES[m - 1])} ${y}`, 'Workshop e merce compaiono da soli. Tocca un giorno per vedere i dettagli.',
    h('div', { class: 'row' }, button('‹', () => go(-1), 'arrow'), button('Oggi', () => { c.month = null; c.day = null; render(); }), button('›', () => go(1), 'arrow')),
    button('Nuovo impegno', () => eventDialog({ day: c.day }), 'primary', 'piu')),
  h('div', { class: 'legend' }, Object.entries(KINDS).map(([k, l]) => h('button', { type: 'button', class: `k-${k}${c.hidden.has(k) ? ' off' : ''}`, title: 'Mostra o nascondi',
    onclick: (e) => { c.hidden.has(k) ? c.hidden.delete(k) : c.hidden.add(k); e.currentTarget.classList.toggle('off'); draw(); } }, l))),
  body);
  draw();
};

// Impegno o merce attesa. "e" può avere solo giorno e tipo (nuovo) oppure essere un impegno già salvato.
function eventDialog(e = {}) {
  let type = e.type || 'impegno';
  const f = { title: input(e.title), day: input(e.day || today(), { type: 'date' }), time: input(e.time, { type: 'time' }), note: input(e.note),
    supplier: select([['', 'Nessuno'], ...S.suppliers.map((s) => [s.id, s.name])], e.supplier_id) };
  const types = h('div', { class: 'choices' });
  const supplier = field('Fornitore', f.supplier, 'wide');
  const draw = () => {
    types.replaceChildren(...[['impegno', 'Impegno', 'Appuntamento, scadenza, promemoria'], ['merce', 'Merce in arrivo', 'Un ordine che aspetti']].map(([id, l, hint]) =>
      h('button', { type: 'button', class: 'choice' + (id === type ? ' on' : ''), onclick: () => { type = id; draw(); } }, l, h('small', {}, hint))));
    supplier.hidden = type !== 'merce';
    f.title.placeholder = type === 'merce' ? 'es. Ordine lana invernale (facoltativo)' : 'es. Appuntamento con il commercialista';
  };
  draw();
  let dlg;
  const done = guard(async () => { await api(`/api/events/${e.id}/done`, { done: !e.done_at }); dlg.close(); await render(); });
  dlg = modal(e.id ? e.title : 'Nuovo impegno', h('div', {}, h('div', { class: 'section' }, types),
    h('div', { class: 'section' }, h('div', { class: 'form' }, field('Di cosa si tratta', f.title, 'wide'), field('Giorno', f.day), field('Ora (facoltativa)', f.time), supplier, field('Nota', f.note, 'wide')))), {
    narrow: true,
    extra: e.id ? [button('Elimina', () => confirmBox('Eliminare dal calendario?', `"${e.title}" verrà eliminato.`, async () => { await api('/api/events/' + e.id, null, 'DELETE'); dlg.close(); await render(); }, 'Elimina'), 'danger'),
      button(e.done_at ? 'Segna da fare' : 'Segna come fatto', done),
      e.type === 'merce' && !e.done_at ? button('È arrivata', () => { dlg.close(); purchaseDialog({ arrival: e }); }) : null].filter(Boolean) : [],
    onSave: async () => {
      await api('/api/events', { id: e.id, type, title: f.title.value, day: f.day.value, time: f.time.value, note: f.note.value, supplier_id: f.supplier.value });
      await render(); toast('Salvato sul calendario');
    },
  });
  if (!e.id) f.title.focus();
}
