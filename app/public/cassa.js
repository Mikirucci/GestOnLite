'use strict';
// Cassa: a sinistra il catalogo e lo scanner, a destra il carrello. Il carrello resta salvato anche se si spegne il computer.
const emptyCart = () => ({ items: [], discount: '', discountType: '%', method: '', cash: '', given: '', customer_id: '', note: '', id: newId() });
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
let cart = load('cart', emptyCart());
let parked = load('parked', []);
let posCategory = 0;
let pendingItem = null; // articolo scansionato dalla panoramica
const saveCart = () => { localStorage.setItem('cart', JSON.stringify(cart)); localStorage.setItem('parked', JSON.stringify(parked)); };

function lineTotals(line) {
  const gross = Math.round(line.price * line.qty);
  const discount = Math.min(gross, Math.round((gross * (parseNum(line.pct) || 0)) / 100));
  return { gross, discount, net: gross - discount };
}
function totals() {
  const subtotal = cart.items.reduce((s, l) => s + lineTotals(l).net, 0);
  const raw = cart.discountType === '%' ? Math.round((subtotal * parseNum(cart.discount)) / 100) : cents(cart.discount);
  const discount = Math.max(0, Math.min(subtotal, raw || 0));
  return { subtotal, discount, total: subtotal - discount };
}

pages.cassa = (view) => {
  const catalog = h('div', {});
  const side = h('div', { class: 'card cart' });

  const addToCart = (item) => {
    let line = cart.items.find((l) => l.variant_id === item.id);
    if (line) line.qty = Math.round((line.qty + 1) * 1000) / 1000;
    else {
      line = { variant_id: item.id, name: item.name, label: item.label, unit: item.unit, price: item.sellPrice, qty: 1, pct: '' };
      cart.items.push(line);
    }
    if (item.unit !== 'servizio' && line.qty > item.stock) toast(`Attenzione: in magazzino risultano ${num(item.stock)} ${item.unit} di ${item.name}`, true);
    drawCart();
    side.scrollTop = 0;
    // La riga appena aggiunta o aumentata deve restare in vista.
    side.querySelectorAll('.line')[cart.items.indexOf(line)]?.scrollIntoView({ block: 'nearest' });
  };

  // Codice mai visto: si può creare il prodotto senza perdere il carrello.
  const picker = itemPicker(addToCart, { onUnknown: (code) => confirmBox('Codice non registrato',
    `Il codice ${code} non è di nessun articolo. Vuoi creare il prodotto adesso? Il carrello resta com’è.`,
    // La scheda si apre dopo la chiusura di questa domanda.
    () => setTimeout(() => editProduct(null, { barcode: code, onSaved: (id) => {
      const added = allItems().find((i) => i.product.id === id && i.barcode === code);
      drawCatalog();
      if (added) addToCart(added);
      else toast('Prodotto salvato, ma senza quel codice: non è nel carrello', true);
    } })), 'Crea prodotto') });

  function choose(p) {
    const items = allItems().filter((i) => i.product.id === p.id);
    if (items.length === 1) return addToCart(items[0]);
    const dlg = modal(`${p.name}: quale?`, h('div', { class: 'grid' }, items.map((i) => h('button', { type: 'button', class: 'tile',
      onclick: () => { dlg.close(); addToCart(i); } },
    thumb(i.photo, i.name, 'fill'), h('div', { class: 'name' }, i.label || i.name),
    h('div', { class: 'meta' }, h('span', {}, money(i.sellPrice)), badge(stockText(i), i.unit !== 'servizio' && i.stock <= 0 ? 'bad' : ''))))),
    { onClose: () => picker.box.focus(), passScan: picker.box });
  }

  function drawCatalog() {
    const used = S.categories.filter((c) => !c.parent_id && S.products.some((p) => inCategory(p, c.id)));
    if (posCategory && !used.some((c) => c.id === posCategory)) posCategory = 0;
    const list = S.products.filter((p) => !posCategory || inCategory(p, posCategory));
    catalog.replaceChildren(...[
      used.length ? h('div', { class: 'chips' }, [[0, 'Tutto'], ...used.map((c) => [c.id, c.name])].map(([id, label]) =>
        button(label, () => { posCategory = id; drawCatalog(); }, id === posCategory ? 'on' : ''))) : null,
      list.length ? h('div', { class: 'grid' }, list.slice(0, 120).map((p) => {
        const stock = p.variants.reduce((s, v) => s + v.stock, 0);
        return h('button', { type: 'button', class: 'tile', onclick: () => choose(p) },
          thumb(p.image || p.variants.find((v) => v.image)?.image, p.name, 'fill'),
          h('div', { class: 'name' }, p.name),
          h('div', { class: 'meta' }, h('span', {}, money(p.price)),
            p.unit === 'servizio' ? badge('servizio') : badge(`${num(stock)} ${p.unit}`, stock <= 0 ? 'bad' : '')));
      })) : card(empty('prodotti', 'Non ci sono ancora prodotti. Scansiona un codice o creane uno.',
        button('Vai ai prodotti', () => { location.hash = 'prodotti'; }, 'primary'))),
      list.length > 120 ? h('p', { class: 'mute' }, 'Sono mostrati i primi 120: usa la ricerca per gli altri.') : null,
    ].filter(Boolean));
  }

  function cartLine(l) {
    const item = allItems().find((i) => i.id === l.variant_id);
    const setQty = (q) => {
      if (q > 0) l.qty = Math.round(q * 1000) / 1000; else cart.items = cart.items.filter((x) => x !== l);
      drawCart();
    };
    return h('div', { class: 'line' }, thumb(item?.photo, l.name),
      h('div', { class: 'body' },
        h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('b', { style: 'flex:1' }, l.name), h('b', {}, money(lineTotals(l).net))),
        h('div', { class: 'mute' }, [l.label, `${money(l.price)} cad.`].filter(Boolean).join(' · ')),
        h('div', { class: 'controls' },
          h('div', { class: 'stepper' }, button('−', () => setQty(l.qty - 1)),
          input(num(l.qty), { inputMode: 'decimal', title: 'Quantità', onchange: (e) => {
            const q = parseNum(e.target.value);
            if (q > 0) setQty(q); else { toast('Quantità non valida', true); drawCart(); }
          } }),
          button('+', () => setQty(l.qty + 1))),
          h('span', { class: 'mute', style: 'margin-left:auto' }, 'Sconto %'),
          input(l.pct, { inputMode: 'decimal', title: 'Sconto sulla riga', onchange: (e) => {
            const p = parseNum(e.target.value);
            l.pct = p > 0 && p <= 100 ? e.target.value : '';
            drawCart();
          } }),
          button('✕', () => setQty(0), 'ghost danger'))));
  }

  function drawCart() {
    saveCart();
    const t = totals();
    const change = h('div', { class: 'mute r' });
    const updateChange = () => {
      const given = cents(cart.given);
      change.textContent = given ? (given >= totals().total ? `Resto da dare: ${money(given - totals().total)}` : `Mancano ${money(totals().total - given)}`) : '';
    };
    updateChange();
    const methods = [['contanti', 'Contanti'], ['carta', 'Carta'], ['misto', 'Misto'], ['altro', 'Altro']];
    const has = cart.items.length > 0;
    // replaceChildren non accetta elenchi annidati né "null": si appiattisce prima.
    const scrolled = side.querySelector('.cart-lines')?.scrollTop || 0;
    const head = [
      h('div', { class: 'row' }, h('h2', { style: 'margin:0;flex:1' }, 'Carrello'),
        has ? button('In attesa', () => {
          parked.push({ ...cart, at: new Date().toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) });
          cart = emptyCart(); drawCart();
        }, 'small') : null,
        has ? button('Svuota', () => { cart = emptyCart(); drawCart(); }, 'small danger') : null),
      parked.length ? h('div', { class: 'row', style: 'margin-top:10px' }, h('span', { class: 'mute' }, 'Riprendi:'),
        parked.map((p) => button(`${p.at} · ${p.items.length} art.`, () => {
          if (cart.items.length) return toast('Prima chiudi o metti in attesa il carrello attuale', true);
          cart = p; parked = parked.filter((x) => x !== p); drawCart();
        }, 'small'))) : null,
    ];
    const foot = has ? [
        h('div', { class: 'row', style: 'flex-wrap:nowrap' }, h('span', { class: 'mute', style: 'flex:1' }, 'Sconto sul totale'),
          input(cart.discount, { style: 'width:80px', inputMode: 'decimal', onchange: (e) => { cart.discount = e.target.value; drawCart(); } }),
          select([['%', '%'], ['€', '€']], cart.discountType, { onchange: (e) => { cart.discountType = e.target.value; drawCart(); } })),
        t.discount ? h('div', { class: 'mute r' }, `Subtotale ${money(t.subtotal)} · sconto − ${money(t.discount)}`) : null,
        h('div', { class: 'total' }, h('span', {}, 'Totale'), h('span', {}, money(t.total))),
        h('div', { class: 'methods' }, methods.map(([v, l]) => button(l, () => { cart.method = v; drawCart(); }, cart.method === v ? 'on' : '', v))),
        cart.method === 'contanti' ? [field('Ricevuti dal cliente (per il resto)',
          input(cart.given, { inputMode: 'decimal', oninput: (e) => { cart.given = e.target.value; saveCart(); updateChange(); } })), change] : null,
        cart.method === 'misto' ? field('Parte in contanti (il resto va su carta)',
          input(cart.cash, { inputMode: 'decimal', oninput: (e) => { cart.cash = e.target.value; saveCart(); } })) : null,
        S.customers.length ? h('div', { class: 'customer' }, field('Cliente (facoltativo)', select([['', 'Nessuno'], ...S.customers.map((c) => [c.id, c.name])], cart.customer_id,
          { onchange: (e) => { cart.customer_id = e.target.value; saveCart(); } }))) : null,
        h('button', { type: 'button', class: 'primary big', disabled: !cart.method, onclick: guard(complete) },
          cart.method ? 'Pagamento completato' : 'Scegli come paga'),
    ] : [];
    const clean = (list) => list.flat(2).filter(Boolean);
    side.replaceChildren(...clean([
      h('div', { class: 'cart-head' }, clean(head)),
      h('div', { class: 'cart-lines' }, has ? cart.items.map(cartLine) : empty('cassa', 'Scansiona un codice o tocca un prodotto.')),
      has ? h('div', { class: 'cart-foot' }, clean(foot)) : null,
    ]));
    side.querySelector('.cart-lines').scrollTop = scrolled;
  }

  let sending = false;
  async function complete() {
    if (sending) return;
    sending = true;
    try {
      const t = totals();
      const sale = await api('/api/sales', {
        request_id: cart.id,
        items: cart.items.map((l) => ({ variant_id: l.variant_id, qty: l.qty, unit_price: l.price, discount: lineTotals(l).discount })),
        discount: t.discount, method: cart.method, cash: cents(cart.cash), customer_id: cart.customer_id, note: cart.note,
      });
      cart = emptyCart();
      saveCart();
      await reload();
      drawCatalog();
      drawCart();
      modal(`Vendita n. ${sale.id} registrata`, h('div', { class: 'done' }, badge(`Pagato: ${sale.method}`, 'ok'),
        h('div', { class: 'total' }, money(sale.total)),
        h('div', { class: 'row', style: 'justify-content:center' },
          button('Stampa riepilogo', () => printNode(receipt(sale))),
          button('Scontrino regalo', () => printNode(receipt(sale, true))))),
      { narrow: true, onClose: () => picker.box.focus(), passScan: picker.box });
    } finally { sending = false; }
  }

  view.append(h('div', { class: 'pos' },
    h('div', {}, header('Cassa', 'Scansiona gli articoli, scegli come paga il cliente e conferma.'), picker.el, catalog), side));
  drawCatalog();
  drawCart();
  if (pendingItem) { const item = pendingItem; pendingItem = null; addToCart(item); }
  picker.box.focus();
  return picker.box;
};

function receipt(sale, gift) {
  const s = S.settings;
  return h('div', { class: 'receipt' },
    h('div', { style: 'text-align:center' }, h('b', {}, s.shop_name || 'Negozio'),
      [s.shop_address, s.shop_phone, s.shop_vat && 'P.IVA ' + s.shop_vat].filter(Boolean).map((x) => h('div', {}, x))),
    h('p', {}, `${gift ? 'Scontrino regalo' : 'Riepilogo'} n. ${sale.id} del ${dateIt(sale.ts)}`),
    h('table', {}, sale.items.map((i) => h('tr', {},
      h('td', {}, `${num(i.qty)} × ${i.name} ${i.detail || ''}`), gift ? null : h('td', { class: 'r' }, money(i.net))))),
    gift ? null : h('p', { class: 'r' }, sale.discount ? `Sconto sul totale ${money(sale.discount)} · ` : '', h('b', {}, `Totale ${money(sale.total)}`), h('br'), `Pagamento: ${sale.method}`),
    h('p', { style: 'text-align:center' }, s.receipt_footer || 'Grazie e arrivederci'),
    h('p', { style: 'text-align:center' }, 'Documento non fiscale'));
}
