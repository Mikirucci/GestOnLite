'use strict';
// Funzioni comuni. I dati entrano sempre nella pagina come testo, mai come HTML.
const APP_VERSION = 9; // uguale a VERSION in server.js
const S = { settings: {}, categories: [], suppliers: [], customers: [], products: [], lossReasons: [], boughtFrom: {} };
const pages = {};

function h(tag, attrs, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

// Icone disegnate a linee (griglia 24x24).
const ICONS = {
  panoramica: 'M4 4h7v9H4z M15 4h5v5h-5z M15 13h5v7h-5z M4 17h7v3H4z',
  calendario: 'M4 6h16v14H4z M4 10h16 M8 3v4 M16 3v4 M8 14h.01 M12 14h.01 M16 14h.01',
  workshop: 'M12 4 2 9l10 5 10-5z M6 11.5V17c3 2.5 9 2.5 12 0v-5.5',
  cassa: 'M3 5h2l2.4 10.4a2 2 0 0 0 2 1.6h7.7a2 2 0 0 0 1.9-1.5L21 8H6 M10 21h.01 M18 21h.01',
  vendite: 'M6 3h12v18l-3-2-3 2-3-2-3 2z M9 8h6 M9 12h6',
  chiusura: 'M5 11h14v10H5z M8 11V7a4 4 0 0 1 8 0v4 M12 15v2',
  prodotti: 'M20 12l-8 8-9-9V3h8z M7.5 7.5h.01',
  magazzino: 'M3 8l9-5 9 5v9l-9 5-9-5z M3 8l9 5 9-5 M12 13v9',
  acquisti: 'M3 6h11v10H3z M14 10h4l3 3v3h-7 M7 19h.01 M17 19h.01',
  clienti: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21a8 8 0 0 1 16 0',
  spese: 'M3 6h18v12H3z M12 9v6 M9.5 12h5',
  statistiche: 'M4 20V10 M10 20V4 M16 20v-7 M22 20H2',
  impostazioni: 'M4 7h10 M18 7h2 M4 17h2 M10 17h10 M16 5v4 M8 15v4',
  cerca: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z M20 20l-4-4',
  foto: 'M4 7h3l2-3h6l2 3h3v13H4z M12 17a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  piu: 'M12 5v14 M5 12h14',
  contanti: 'M3 7h18v10H3z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  carta: 'M3 6h18v12H3z M3 10h18 M7 15h4',
  misto: 'M7 7h13l-3-3 M17 17H4l3 3',
  altro: 'M6 12h.01 M12 12h.01 M18 12h.01',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'ico');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

const money = (c) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }).format((c || 0) / 100);
const num = (n) => new Intl.NumberFormat('it-IT', { maximumFractionDigits: 3 }).format(n || 0);
const parseNum = (v) => {
  let s = String(v ?? '').replace(/[€\s]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  return s === '' ? 0 : Number(s);
};
const cents = (v) => Math.round(parseNum(v) * 100);
const decimal = (c) => (c === null || c === undefined ? '' : (c / 100).toFixed(2).replace('.', ','));
const dateIt = (ts) => (ts ? ts.slice(0, 16).replace(/^(\d+)-(\d+)-(\d+)/, '$3/$2/$1') : '');
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } }

async function api(url, body, method) {
  const opts = { method: method || (body ? 'POST' : 'GET'), headers: { 'X-Gestionale': '1' } };
  if (body) { opts.body = JSON.stringify(body); opts.headers['Content-Type'] = 'application/json'; }
  let res;
  try { res = await fetch(url, opts); }
  catch { throw new Error('Il gestionale non risponde. Controlla che la finestra di avvio sia aperta.'); }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Errore');
  return data;
}

async function reload() { Object.assign(S, await api('/api/bootstrap')); buildNav(); }

const NAV = [
  ['Attività', [['panoramica', 'Panoramica'], ['calendario', 'Calendario'], ['workshop', 'Workshop']]],
  ['Vendita', [['cassa', 'Cassa'], ['vendite', 'Vendite'], ['chiusura', 'Chiusura cassa']]],
  ['Catalogo', [['prodotti', 'Prodotti'], ['magazzino', 'Magazzino'], ['acquisti', 'Acquisti']]],
  ['Gestione', [['clienti', 'Clienti'], ['spese', 'Spese'], ['statistiche', 'Statistiche'], ['impostazioni', 'Impostazioni']]],
];
function buildNav() {
  const page = location.hash.slice(1).split('/')[0];
  const current = { inventario: 'magazzino', prodotto: 'prodotti' }[page] || (pages[page] ? page : 'panoramica');
  document.getElementById('nav').replaceChildren(
    h('div', { class: 'brand' }, h('span', { class: 'mono' }, (S.settings.shop_name || 'Gestionale').trim().slice(0, 1).toUpperCase()),
      h('div', {}, h('b', {}, S.settings.shop_name || 'Gestionale'), h('small', {}, 'Gestionale'))),
    ...NAV.map(([title, links]) => h('div', { class: 'navgroup' }, h('span', {}, title),
      links.map(([id, label]) => h('a', { href: '#' + id, class: id === current ? 'on' : '', title: label }, icon(id), h('span', {}, label))))),
    h('div', { class: 'version' }, `versione ${APP_VERSION}`));
}

let toastTimer;
function toast(msg, bad) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = 'show' + (bad ? ' bad' : '');
  ([...document.querySelectorAll('dialog[open]')].at(-1) || document.body).append(t); // sopra la finestra aperta
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.className = ''; }, 3500);
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };

// Finestra a comparsa: titolo, contenuto che scorre, pulsanti sempre visibili in basso.
function modal(title, content, { onSave, saveLabel = 'Salva', narrow = false, extra = [], onClose, passScan, cancelLabel } = {}) {
  const err = h('div', { class: 'err' });
  const save = onSave && h('button', { class: 'primary', type: 'submit' }, saveLabel);
  const dlg = h('dialog', { class: narrow ? 'narrow' : '', tabIndex: -1 });
  const form = h('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    if (!onSave || save.disabled) return;
    save.disabled = true;
    err.textContent = '';
    try { if (await onSave() !== false) dlg.close(); }
    catch (ex) { err.textContent = ex.message; err.scrollIntoView({ block: 'nearest' }); }
    finally { save.disabled = false; }
  } },
  h('div', { class: 'dhead' }, h('h2', {}, title), h('button', { type: 'button', class: 'ghost small', title: 'Chiudi', onclick: () => dlg.close() }, '✕')),
  h('div', { class: 'dbody' }, content, err),
  h('div', { class: 'actions' }, h('div', { class: 'left' }, extra),
    h('button', { type: 'button', onclick: () => dlg.close() }, cancelLabel || (onSave ? 'Annulla' : 'Chiudi')), save));
  // Lo scanner manda "Invio" dopo il codice: nei campi non deve salvare la finestra.
  form.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.preventDefault(); });
  dlg.append(form);
  dlg.addEventListener('close', () => {
    const t = document.getElementById('toast');
    if (dlg.contains(t)) document.body.append(t);
    dlg.remove();
    onClose?.();
  });
  document.body.append(dlg);
  dlg.showModal();
  dlg.focus(); // nessun pulsante selezionato
  // passScan: se si scansiona mentre la finestra è aperta, si chiude e il codice va nel campo indicato.
  if (passScan) {
    dlg.addEventListener('keydown', (e) => {
      if (e.key.length !== 1 || e.ctrlKey || e.metaKey || e.altKey) return;
      dlg.close();
      passScan.focus();
    });
  }
  return dlg;
}

function confirmBox(title, message, action, label = 'Conferma') {
  return modal(title, h('p', {}, message), { narrow: true, saveLabel: label, onSave: action });
}

// ---------- pezzi di interfaccia ----------
// Per cercare senza badare a maiuscole, accenti e spazi doppi.
const searchText = (s) => String(s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function field(label, input, cls) { return h('label', { class: 'field' + (cls ? ' ' + cls : '') }, label, input); }
function input(value = '', attrs = {}) { const el = h('input', attrs); el.value = value ?? ''; return el; }
function select(options, value, attrs = {}) {
  const el = h('select', attrs, options.map(([v, l]) => h('option', { value: v }, l)));
  el.value = value ?? '';
  return el;
}
function table(headers, rows, empty = 'Ancora niente qui.') {
  if (!rows.length) return h('div', { class: 'empty' }, empty);
  return h('div', { class: 'scroll' }, h('table', {},
    h('thead', {}, h('tr', {}, headers.map((t) => h('th', { class: t.startsWith('>') ? 'r' : '' }, t.replace(/^>/, ''))))),
    h('tbody', {}, rows)));
}
const card = (...c) => h('div', { class: 'card' }, ...c);
const header = (title, subtitle, ...actions) => h('div', { class: 'head' },
  h('div', {}, h('h1', {}, title), h('div', { class: 'sub' }, subtitle)), ...actions);
const button = (label, onclick, cls, iconName) => h('button', { type: 'button', class: cls, onclick }, iconName && icon(iconName), label);
const tabs = (items, current, onPick) => h('div', { class: 'tabs' },
  items.map(([id, label]) => button(label, () => onPick(id), id === current ? 'on' : '')));
const segmented = (items, current, onPick) => h('div', { class: 'seg' },
  items.map(([id, label]) => button(label, () => onPick(id), id === current ? 'on' : '')));
const empty = (iconName, message, ...actions) => h('div', { class: 'empty' }, icon(iconName), h('p', {}, message), h('div', { class: 'row', style: 'justify-content:center' }, actions));
const badge = (text, kind) => h('span', { class: 'badge ' + (kind || '') }, text);
const kpi = (label, value, note, cls) => h('div', { class: 'kpi' }, h('span', { class: 'label' }, label), h('b', { class: cls }, value), h('span', { class: 'mute' }, note || ''));

function thumb(image, name, cls = '') {
  return image ? h('img', { class: 'thumb ' + cls, src: '/immagini/' + image, alt: '', loading: 'lazy' })
    : h('div', { class: 'thumb ' + cls }, (name || '?').trim().slice(0, 1).toUpperCase());
}

// La foto viene ridotta nel browser (lato massimo 900 px) prima di essere salvata.
async function uploadPhoto(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise((ok, ko) => { img.onload = ok; img.onerror = () => ko(new Error('Questa immagine non si può leggere: usa JPG o PNG')); img.src = url; });
    const scale = Math.min(1, 900 / Math.max(img.width, img.height));
    const canvas = h('canvas', { width: Math.round(img.width * scale), height: Math.round(img.height * scale) });
    const g = canvas.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return (await api('/api/images', { data: canvas.toDataURL('image/jpeg', 0.84) })).name;
  } finally { URL.revokeObjectURL(url); }
}

// Riquadro foto: clic o trascinamento.
function photoSlot(value, onChange, caption) {
  const holder = h('div', { class: 'photo' });
  const file = h('input', { type: 'file', accept: 'image/*', hidden: true });
  const set = (v) => { value = v; onChange(v); draw(); };
  const take = guard(async (f) => { if (f) set(await uploadPhoto(f)); });
  file.addEventListener('change', () => take(file.files[0]));
  function draw() {
    const drop = h('div', { class: 'drop', onclick: () => file.click(),
      ondragover: (e) => { e.preventDefault(); drop.classList.add('over'); }, ondragleave: () => drop.classList.remove('over'),
      ondrop: (e) => { e.preventDefault(); take(e.dataTransfer.files[0]); } },
    value ? h('img', { src: '/immagini/' + value, alt: '' }) : [icon('foto'), 'Aggiungi foto']);
    holder.replaceChildren(...[drop, file, value ? button('Togli', () => set(null), 'small remove') : null,
      caption ? h('div', { class: 'caption' }, caption) : null].filter(Boolean));
  }
  draw();
  return holder;
}

// ---------- articoli (una variante = un articolo vendibile) ----------
const variantLabel = (v) => [v.size, v.color].filter(Boolean).join(' / ');
function allItems() {
  return S.products.flatMap((p) => p.variants.map((v) => ({
    ...v, product: p, name: p.name, unit: p.unit, label: variantLabel(v), sellPrice: v.price ?? p.price, photo: v.image || p.image,
  })));
}
function findByCode(code) {
  const c = code.trim().toLowerCase();
  const items = allItems();
  // Molti lettori leggono un UPC-A (12 cifre) come EAN-13 con uno zero davanti, e viceversa.
  return items.find((i) => (i.barcode || '').toLowerCase() === c)
    || (/^\d{12,13}$/.test(c) ? items.find((i) => (i.barcode || '').replace(/^0(?=\d{12}$)/, '') === c.replace(/^0(?=\d{12}$)/, '')) : undefined);
}
const looksLikeCode = (s) => /^(?=.*\d)[\w\-./]{6,}$/.test(s);
const stockText = (i) => (i.unit === 'servizio' ? 'servizio' : `${num(i.stock)} ${i.unit}`);

const categoryName = (c) => {
  const parent = c.parent_id && S.categories.find((x) => x.id === c.parent_id);
  return parent ? `${parent.name} › ${c.name}` : c.name;
};
const categoryOptions = () => S.categories.map((c) => [c.id, categoryName(c)]).sort((a, b) => a[1].localeCompare(b[1]));
const inCategory = (p, cat) => p.category_id === cat || S.categories.find((c) => c.id === p.category_id)?.parent_id === cat;

// Campo "scansiona o cerca": Invio con un codice esatto aggiunge subito l'articolo.
function itemPicker(onPick, { placeholder = 'Scansiona il codice o scrivi il nome…', filter = () => true, onUnknown } = {}) {
  const results = h('div', { class: 'results' });
  const box = h('input', { class: 'scan', placeholder, autocomplete: 'off' });
  const pick = (item) => { box.value = ''; results.replaceChildren(); onPick(item); box.focus(); };
  let matches = [];
  box.addEventListener('input', () => {
    const words = box.value.toLowerCase().split(/\s+/).filter(Boolean);
    matches = words.length ? allItems().filter(filter).filter((i) => {
      const hay = `${i.name} ${i.label} ${i.product.brand || ''} ${i.barcode || ''}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }).slice(0, 20) : [];
    results.replaceChildren(...matches.map((i) => h('button', { type: 'button', onclick: () => pick(i) },
      h('span', { class: 'cell' }, thumb(i.photo, i.name), h('span', {}, i.name, h('div', { class: 'mute' }, i.label))),
      h('span', { class: 'r' }, money(i.sellPrice), h('div', { class: 'mute' }, stockText(i))))));
  });
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && box.value) { e.preventDefault(); box.value = ''; results.replaceChildren(); }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const code = box.value.trim();
    if (!code) return;
    const exact = findByCode(code);
    if (exact && filter(exact)) pick(exact);
    else if (matches.length === 1 && !/^\d{6,}$/.test(code)) pick(matches[0]);
    else if (onUnknown && looksLikeCode(code)) { box.value = ''; results.replaceChildren(); onUnknown(code); }
    else if (!matches.length || /^\d{6,}$/.test(code)) { toast('Codice non trovato: ' + code, true); box.select(); }
  });
  return { el: h('div', {}, h('div', { class: 'scanbox' }, icon('cerca'), box, results)), box };
}

function printNode(node) {
  document.getElementById('print').replaceChildren(node);
  window.print();
}

function download(url) { const a = h('a', { href: url, download: '' }); document.body.append(a); a.click(); a.remove(); }
