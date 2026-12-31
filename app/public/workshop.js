'use strict';
// Workshop: elenco a schede, pagina del singolo workshop con iscritti, pagamenti e costi.
let workshopView = 'prossimi';
const WEEKDAYS = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
const MONTH_NAMES = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const weekday = (d) => new Date(d + 'T00:00:00Z').getUTCDay();
const longDay = (d) => `${WEEKDAYS[weekday(d)]} ${Number(d.slice(8))} ${MONTH_NAMES[d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
const capital = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const hours = (d) => (d.from ? (d.to ? `${d.from} – ${d.to}` : `ore ${d.from}`) : '');
const dateBlock = (d) => h('div', { class: 'dateblock' }, h('b', {}, Number(d.slice(8))), h('span', {}, MONTHS[d.slice(5, 7) - 1]));
const personName = (b) => [b.first_name, b.last_name].filter(Boolean).join(' ');

const activeBookings = (w) => w.bookings.filter((b) => !b.cancelled_at);
const lastDay = (w) => w.dates.at(-1).day;
// Il prossimo incontro, oppure il primo se è già finito.
const nextDate = (w) => w.dates.find((d) => d.day >= today()) || w.dates[0];
function workshopTotals(w) {
  const paid = w.bookings.reduce((s, b) => s + b.paid, 0);
  const costs = w.costs.reduce((s, c) => s + c.amount, 0);
  return { people: activeBookings(w).length, paid, costs, due: w.cancelled_at ? 0 : activeBookings(w).reduce((s, b) => s + Math.max(0, b.due - b.paid), 0),
    gain: Math.round((paid * 100) / (100 + w.vat)) - costs };
}
const seatsLeft = (w) => (w.capacity ? w.capacity - activeBookings(w).length : null);
function seatsBar(w) {
  const n = activeBookings(w).length;
  return h('div', { class: 'seats' }, h('div', { class: 'row' }, h('span', { class: 'mute' }, w.capacity ? `${n} di ${w.capacity} posti` : `${n} ${n === 1 ? 'iscritto' : 'iscritti'}`),
    w.capacity && seatsLeft(w) <= 0 ? badge('completo', 'ok') : null),
  w.capacity ? h('div', { class: 'track' }, h('i', { style: `width:${Math.min(100, (n / w.capacity) * 100)}%` })) : null);
}

pages.workshop = async (view, arg) => {
  const list = await api('/api/workshops');
  if (arg) {
    const w = list.find((x) => x.id === Number(arg));
    if (!w) { location.hash = 'workshop'; return; }
    return workshopPage(view, w);
  }
  const next = list.filter((w) => lastDay(w) >= today()).sort((a, b) => nextDate(a).day.localeCompare(nextDate(b).day));
  const past = list.filter((w) => lastDay(w) < today()).sort((a, b) => lastDay(b).localeCompare(lastDay(a)));
  const shown = workshopView === 'prossimi' ? next : past;
  const add = () => workshopDialog();
  view.append(header('Workshop', 'I corsi che organizzi, con iscritti, pagamenti e costi.', button('Nuovo workshop', add, 'primary', 'piu')),
    tabs([['prossimi', `In programma (${next.length})`], ['passati', `Conclusi (${past.length})`]], workshopView, (v) => { workshopView = v; render(); }),
    shown.length ? h('div', { class: 'grid workshops' }, shown.map((w) => {
      const d = nextDate(w);
      return h('button', { type: 'button', class: 'tile workshop-tile' + (w.cancelled_at ? ' off' : ''), onclick: () => { location.hash = 'workshop/' + w.id; } },
        h('div', { class: 'cover' }, w.image ? h('img', { src: '/immagini/' + w.image, alt: '' }) : icon('workshop'), dateBlock(d.day)),
        h('div', { class: 'name' }, w.title),
        h('div', { class: 'mute' }, [hours(d), w.dates.length > 1 ? `${w.dates.length} incontri` : '', w.place].filter(Boolean).join(' · ') || capital(WEEKDAYS[weekday(d.day)])),
        seatsBar(w),
        h('div', { class: 'meta' }, h('b', {}, w.price ? money(w.price) : 'Gratuito'), w.cancelled_at ? badge('annullato', 'bad')
          : workshopTotals(w).due ? badge(`da incassare ${money(workshopTotals(w).due)}`, 'warn') : null));
    })) : card(empty('workshop', workshopView === 'prossimi' ? 'Nessun workshop in programma. Creane uno: comparirà anche sul calendario.' : 'Qui trovi i workshop già conclusi.',
      workshopView === 'prossimi' ? button('Nuovo workshop', add, 'primary', 'piu') : null)));
};

function workshopPage(view, w) {
  const t = workshopTotals(w);
  const info = (label, ...value) => h('div', {}, h('span', { class: 'label' }, label), h('div', {}, value));
  const bookingRow = (b) => {
    const left = b.due - b.paid;
    const state = b.cancelled_at ? badge(b.paid ? `annullato · da rimborsare ${money(b.paid)}` : 'annullato', b.paid ? 'warn' : '')
      : left <= 0 ? badge(b.due ? 'pagato' : 'gratuito', 'ok') : b.paid ? badge(`acconto · mancano ${money(left)}`, 'warn') : badge('da pagare', 'bad');
    return h('tr', { class: 'click' + (b.cancelled_at ? ' off' : ''), onclick: () => bookingDialog(w, b) },
      h('td', {}, itemCell(null, personName(b), b.note)),
      h('td', {}, b.phone || '—', h('div', { class: 'mute' }, [b.email, b.contact].filter(Boolean).join(' · '))),
      h('td', { class: 'mute' }, dateIt(b.created_at)), h('td', {}, state), h('td', { class: 'r' }, h('b', {}, money(b.paid)), h('div', { class: 'mute' }, `su ${money(b.cancelled_at ? b.price ?? w.price : b.due)}`)),
      h('td', { class: 'r' }, !b.cancelled_at && left > 0 ? button('Registra pagamento', (e) => { e.stopPropagation(); payDialog(w, b); }, 'small primary') : null));
  };
  const add = () => bookingDialog(w);
  view.append(header(w.title, w.dates.length > 1 ? `${w.dates.length} incontri` : capital(longDay(w.dates[0].day)),
    button('← Workshop', () => { location.hash = 'workshop'; }), button('Modifica', () => workshopDialog(w)),
    w.cancelled_at ? null : button('Aggiungi iscritto', add, 'primary', 'piu')),
  w.cancelled_at ? h('div', { class: 'banner row' }, h('span', { style: 'flex:1' }, `Workshop annullato il ${day(w.cancelled_at)}: non compare più sul calendario.`),
    button('Ripristina', guard(async () => { await api(`/api/workshops/${w.id}/cancel`, { cancelled: false }); await render(); }), 'small')) : '',
  h('div', { class: 'card hero' }, h('div', { class: 'cover' }, w.image ? h('img', { src: '/immagini/' + w.image, alt: '' }) : icon('workshop')),
    h('div', { class: 'facts' },
      info('Quando', w.dates.map((d) => h('div', {}, capital(longDay(d.day)), hours(d) ? h('span', { class: 'mute' }, `  ${hours(d)}`) : null))),
      info('Dove', w.place || '—'), info('Chi lo tiene', w.teacher || '—'),
      info('Prezzo a persona', w.price ? `${money(w.price)} IVA compresa` : 'Gratuito'),
      info('Posti', seatsBar(w)), info('Creato il', dateIt(w.created_at)),
      w.description ? h('div', { class: 'wide' }, h('span', { class: 'label' }, 'Descrizione'), h('div', { style: 'white-space:pre-line' }, w.description)) : null)),
  h('div', { class: 'kpis five' },
    kpi('Iscritti', num(t.people), w.capacity ? (seatsLeft(w) > 0 ? `${seatsLeft(w)} posti liberi` : 'al completo') : 'posti non limitati'),
    kpi('Incassato', money(t.paid), 'al netto dei rimborsi'), kpi('Da incassare', money(t.due), 'dagli iscritti', t.due ? 'warn' : ''),
    kpi('Costi', money(t.costs), 'docente, materiali, sala…'), kpi('Guadagno finora', money(t.gain), 'incassato senza IVA meno i costi', t.gain < 0 ? 'bad' : 'ok')),
  card(h('div', { class: 'row', style: 'margin-bottom:12px' }, h('h2', { style: 'margin:0;flex:1' }, 'Iscritti'), w.cancelled_at || !w.bookings.length ? null : button('Aggiungi iscritto', add, 'small', 'piu')),
    w.bookings.length ? table(['Persona', 'Contatti', 'Inserita il', 'Pagamento', '>Pagato', ''], [...activeBookings(w), ...w.bookings.filter((b) => b.cancelled_at)].map(bookingRow))
      : empty('clienti', 'Ancora nessun iscritto.', w.cancelled_at ? null : button('Aggiungi iscritto', add, 'primary', 'piu'))),
  card(h('div', { class: 'row', style: 'margin-bottom:12px' }, h('div', { style: 'flex:1' }, h('h2', { style: 'margin:0' }, 'Costi'), h('span', { class: 'mute' }, 'Compaiono da soli anche in Spese: non inserirli due volte.')),
    button('Aggiungi un costo', () => costDialog(w), 'small', 'piu')),
  table(['Data', 'Descrizione', '>Importo', ''], w.costs.map((c) => h('tr', {}, h('td', { class: 'mute' }, dateIt(c.day)), h('td', {}, (c.description || '—').replace(w.title + ': ', '')), h('td', { class: 'r' }, h('b', {}, money(c.amount))),
    h('td', { class: 'r' }, button('Elimina', () => confirmBox('Eliminare il costo?', `${c.description || 'Costo'} ${money(c.amount)}. Sparisce anche da Spese.`, async () => {
      await api('/api/expenses/' + c.id, null, 'DELETE'); await render();
    }, 'Elimina'), 'small danger')))), 'Nessun costo registrato.')));
}

function workshopDialog(w) {
  let image = w?.image || null;
  const f = { title: input(w?.title, { placeholder: 'es. Cucire la prima borsa' }), description: h('textarea', { rows: 4, placeholder: 'Programma, materiale incluso, cosa portare…' }),
    place: input(w?.place, { placeholder: 'es. In negozio' }), teacher: input(w?.teacher),
    capacity: input(w?.capacity, { inputMode: 'numeric', placeholder: 'senza limite' }), price: input(decimal(w?.price), { inputMode: 'decimal', placeholder: '0,00' }),
    vat: input(w?.vat ?? 22, { inputMode: 'numeric' }) };
  f.description.value = w?.description || '';
  const rows = [];
  const box = h('div', { class: 'datelist' });
  const drawRows = () => box.replaceChildren(...rows.map((r) => h('div', { class: 'daterow' }, field('Giorno', r.day), field('Dalle', r.from), field('Alle', r.to),
    rows.length > 1 ? button('✕', () => { rows.splice(rows.indexOf(r), 1); drawRows(); }, 'ghost danger') : h('span', {}))));
  const addDate = (d = {}) => {
    const prev = rows.at(-1);
    rows.push({ day: input(d.day, { type: 'date' }), from: input(d.from ?? prev?.from.value, { type: 'time' }), to: input(d.to ?? prev?.to.value, { type: 'time' }) });
    drawRows();
  };
  (w?.dates || [{}]).forEach(addDate);
  let dlg;
  dlg = modal(w ? 'Modifica workshop' : 'Nuovo workshop', h('div', {},
    section(1, 'Il workshop', 'Nome, foto e descrizione.', h('div', { class: 'row', style: 'align-items:flex-start;gap:20px' }, photoSlot(image, (v) => { image = v; }, 'Foto'),
      h('div', { class: 'form grow' }, field('Nome del workshop *', f.title, 'wide'), field('Descrizione', f.description, 'wide')))),
    section(2, 'Quando si tiene', 'Ogni data compare da sola sul calendario.', box, button('Aggiungi un altro incontro', () => addDate(), 'small', 'piu')),
    section(3, 'Dove e con chi', 'Facoltativo.', h('div', { class: 'form' }, field('Luogo', f.place), field('Chi lo tiene', f.teacher))),
    section(4, 'Posti e prezzo', 'Il prezzo è quello che paga ogni persona, IVA compresa. I costi si aggiungono dopo, nella pagina del workshop.',
      h('div', { class: 'form' }, field('Posti disponibili', f.capacity), field('Prezzo a persona €', f.price), field('IVA %', f.vat)))), {
    saveLabel: w ? 'Salva le modifiche' : 'Crea workshop',
    extra: w ? [w.cancelled_at ? null : button('Annulla workshop', () => confirmBox('Annullare il workshop?', 'Sparisce dal calendario. Iscritti e pagamenti restano: i rimborsi si fanno dalla scheda di ogni iscritto.', async () => {
      await api(`/api/workshops/${w.id}/cancel`, { cancelled: true }); dlg.close(); await render(); toast('Workshop annullato');
    }, 'Annulla il workshop'), 'danger'),
    button('Elimina', () => confirmBox('Eliminare il workshop?', `"${w.title}" e i suoi iscritti verranno eliminati.`, async () => {
      await api('/api/workshops/' + w.id, null, 'DELETE'); dlg.close(); location.hash = 'workshop'; toast('Workshop eliminato');
    }, 'Elimina'), 'danger')].filter(Boolean) : [],
    onSave: async () => {
      const r = await api('/api/workshops', { id: w?.id, title: f.title.value, description: f.description.value, image, place: f.place.value, teacher: f.teacher.value,
        capacity: parseNum(f.capacity.value), price: cents(f.price.value), vat: parseNum(f.vat.value),
        dates: rows.map((x) => ({ day: x.day.value, from: x.from.value, to: x.to.value })) });
      toast(w ? 'Workshop salvato' : 'Workshop creato: è già sul calendario');
      if (location.hash === '#workshop/' + r.id) await render(); else location.hash = 'workshop/' + r.id;
    },
  });
  if (!w) f.title.focus();
}

// Cerca fra i clienti e restituisce anche i dati dell'ultima iscrizione, per compilare il modulo da solo.
function customerPicker(w, onPick) {
  const results = h('div', { class: 'results' });
  const box = h('input', { class: 'scan', placeholder: 'Già cliente? Cerca per nome, telefono o email…', autocomplete: 'off' });
  const chosen = h('p', { class: 'mute' });
  let history = [];
  api('/api/workshops').then((list) => { history = list.flatMap((x) => x.bookings.map((bk) => ({ ...bk, workshop: x }))).sort((a, b) => a.id - b.id); }).catch(() => {});
  const fill = (c) => {
    const mine = history.filter((bk) => bk.customer_id === c.id);
    const last = mine.at(-1);
    const sameName = last && [last.first_name, last.last_name].filter(Boolean).join(' ') === c.name;
    const [first, ...rest] = c.name.trim().split(/\s+/);
    onPick(c, {
      first_name: sameName ? last.first_name : first, last_name: sameName ? last.last_name : rest.join(' '),
      phone: c.phone, email: c.email, contact: mine.findLast((bk) => bk.contact)?.contact, note: mine.findLast((bk) => bk.note)?.note,
    });
    box.value = ''; results.replaceChildren();
    chosen.textContent = `Dati compilati da ${c.name}: controllali e premi Aggiungi.`;
  };
  let matches = [];
  box.addEventListener('input', () => {
    const words = searchText(box.value).split(' ').filter(Boolean);
    matches = words.length ? S.customers.filter((c) => {
      const hay = searchText(`${c.name} ${c.phone || ''} ${c.email || ''}`);
      return words.every((x) => hay.includes(x));
    }).slice(0, 8) : [];
    results.replaceChildren(...matches.map((c) => h('button', { type: 'button', onclick: () => fill(c) },
      h('span', {}, c.name, h('div', { class: 'mute' }, [c.phone, c.email].filter(Boolean).join(' · '))),
      history.some((bk) => bk.customer_id === c.id && bk.workshop.id === w.id && !bk.cancelled_at) ? badge('già iscritto', 'warn') : null)));
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && box.value) { e.preventDefault(); box.value = ''; results.replaceChildren(); }
    if (e.key === 'Enter') { e.preventDefault(); if (matches.length && box.value) fill(matches[0]); }
  });
  return h('div', { class: 'section' }, box, results, chosen);
}

function bookingDialog(w, b) {
  const keys = [['first_name', 'Nome *'], ['last_name', 'Cognome'], ['phone', 'Telefono'], ['email', 'Email'], ['contact', 'Altri contatti'], ['note', 'Note']];
  const f = Object.fromEntries(keys.map(([k]) => [k, input(b?.[k])]));
  f.contact.placeholder = 'es. Instagram, contatto di un familiare';
  f.note.placeholder = 'es. allergie, livello, richieste';
  const price = input(decimal(b?.price), { inputMode: 'decimal', placeholder: decimal(w.price) });
  let customerId = null;
  const finder = !b && S.customers.length ? customerPicker(w, (c, data) => {
    customerId = c.id;
    for (const [k] of keys) f[k].value = data[k] || '';
    price.focus();
  }) : null;
  // Se dopo la scelta si cambia il nome, è un'altra persona.
  for (const k of ['first_name', 'last_name']) f[k].addEventListener('input', () => { customerId = null; });
  let dlg;
  const openSale = guard(async (id) => { const sale = await api('/api/sales/' + id); dlg.close(); saleDialog(sale); });
  const act = (url, body, method, msg) => async () => { await api(url, body, method); dlg.close(); await refresh(); toast(msg); };
  dlg = modal(b ? personName(b) : 'Nuovo iscritto', h('div', {},
    !b && seatsLeft(w) !== null && seatsLeft(w) <= 0 ? h('div', { class: 'banner' }, `I ${w.capacity} posti sono già occupati: questa persona sarà in più.`) : null,
    b ? h('div', { class: 'row', style: 'margin-bottom:14px' }, badge(`Inserita il ${dateIt(b.created_at)}`), b.cancelled_at ? badge(`Annullata il ${day(b.cancelled_at)}`, 'bad') : null) : null,
    finder,
    h('div', { class: 'section' }, h('div', { class: 'form' }, keys.map(([k, l]) => field(l, f[k], k === 'note' || k === 'contact' ? 'wide' : '')),
      field('Prezzo per questa persona €', price)), h('p', { class: 'mute', style: 'margin-bottom:0' }, 'Lascia vuoto il prezzo se paga quello normale.')),
    b?.payments.length ? h('div', { class: 'section' }, h('h3', { style: 'margin-bottom:8px' }, 'Pagamenti'),
      table(['Quando', 'Metodo', '>Importo', ''], b.payments.map((p) => h('tr', {}, h('td', { class: 'mute' }, dateIt(p.ts)), h('td', {}, p.method),
        h('td', { class: 'r' }, p.cancelled_at ? [h('s', {}, money(p.total)), ' ', badge('annullato', 'bad')] : [h('b', {}, money(p.total)), p.returned ? h('div', {}, badge(`reso ${money(p.returned)}`, 'warn')) : null]),
        h('td', { class: 'r' }, button('Apri o rimborsa', () => openSale(p.id), 'small')))))) : null), {
    narrow: true, saveLabel: b ? 'Salva' : 'Aggiungi',
    extra: b ? [b.cancelled_at ? button('Ripristina', guard(act(`/api/bookings/${b.id}/cancel`, { cancelled: false }, 'POST', 'Prenotazione ripristinata')))
      : button('Annulla prenotazione', () => confirmBox('Annullare la prenotazione?', b.paid ? `Ha già pagato ${money(b.paid)}: il posto si libera, il rimborso si registra da "Apri o rimborsa".` : 'Il posto si libera. La persona resta in elenco come annullata.',
        act(`/api/bookings/${b.id}/cancel`, { cancelled: true }, 'POST', 'Prenotazione annullata'), 'Annulla la prenotazione'), 'danger'),
    b.payments.length ? null : button('Elimina', () => confirmBox('Eliminare l’iscritto?', `${personName(b)} verrà eliminato dall’elenco.`, act('/api/bookings/' + b.id, null, 'DELETE', 'Eliminato'), 'Elimina'), 'danger')].filter(Boolean) : [],
    onSave: async () => {
      await api('/api/bookings', { id: b?.id, workshop_id: w.id, customer_id: customerId, ...Object.fromEntries(keys.map(([k]) => [k, f[k].value])), price: price.value.trim() === '' ? null : cents(price.value) });
      await refresh(); toast(b ? 'Salvato' : 'Iscritto aggiunto');
    },
  });
  if (!b) (finder?.querySelector('input') || f.first_name).focus();
}

function payDialog(w, b) {
  let method = '';
  const requestId = newId();
  const amount = input(decimal(b.due - b.paid), { inputMode: 'decimal' });
  const methods = h('div', { class: 'methods three' });
  const draw = () => methods.replaceChildren(...[['contanti', 'Contanti'], ['carta', 'Carta'], ['altro', 'Altro']].map(([v, l]) => button(l, () => { method = v; draw(); }, method === v ? 'on' : '', v)));
  draw();
  modal(`Pagamento di ${personName(b)}`, h('div', { class: 'section' }, field('Importo ricevuto €', amount),
    h('p', { class: 'mute' }, `Mancano ${money(b.due - b.paid)}. Per un acconto scrivi una cifra più bassa.`), methods,
    h('p', { class: 'mute', style: 'margin-bottom:0' }, 'Finisce da solo in Vendite, Chiusura cassa e Statistiche: non batterlo anche in Cassa.')), {
    narrow: true, saveLabel: 'Registra il pagamento',
    onSave: async () => {
      if (!method) throw new Error('Scegli come paga');
      const sale = await api(`/api/bookings/${b.id}/pay`, { amount: cents(amount.value), method, request_id: requestId });
      await reload(); await render(); toast(`Registrati ${money(sale.total)} di ${personName(b)}`);
    },
  });
}

function costDialog(w) {
  const description = input('', { placeholder: 'es. Compenso docente, stoffe, affitto sala' });
  const amount = input('', { inputMode: 'decimal', placeholder: '0,00' });
  const when = input(today(), { type: 'date' });
  modal('Nuovo costo', h('div', { class: 'section' }, h('div', { class: 'form' }, field('Descrizione', description, 'wide'), field('Importo €', amount), field('Data', when))), {
    narrow: true,
    onSave: async () => {
      await api('/api/expenses', { workshop_id: w.id, category: 'Workshop', day: when.value, amount: cents(amount.value), description: [w.title, description.value.trim()].filter(Boolean).join(': ') });
      await render(); toast('Costo salvato');
    },
  });
  description.focus();
}
