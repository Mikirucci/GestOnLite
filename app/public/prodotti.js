'use strict';
// Prodotti: prima le categorie a schede, poi i prodotti. Il modulo del prodotto è diviso in passi.
let productView = { mode: 'categorie', category: null, q: '' }; // category: null = elenco categorie, 0 = tutti, -1 = senza categoria

pages.prodotti = (view) => {
  const body = h('div', {});
  const productImage = (p) => p.image || p.variants.find((v) => v.image)?.image;
  const matches = (p) => {
    const hay = `${p.name} ${p.brand || ''} ${p.category || ''} ${p.variants.map((v) => `${v.barcode} ${v.color}`).join(' ')}`.toLowerCase();
    return productView.q.toLowerCase().split(/\s+/).every((w) => hay.includes(w));
  };
  const productTile = (p) => {
    const stock = p.variants.reduce((s, v) => s + v.stock, 0);
    const low = p.variants.some((v) => v.min_stock > 0 && v.stock <= v.min_stock);
    const colors = new Set(p.variants.map((v) => v.color).filter(Boolean)).size;
    const sizes = new Set(p.variants.map((v) => v.size).filter(Boolean)).size;
    return h('button', { type: 'button', class: 'tile', onclick: () => editProduct(p) },
      thumb(productImage(p), p.name, 'fill'), h('div', { class: 'name' }, p.name),
      h('div', { class: 'mute' }, [p.brand, sizes && `${sizes} ${sizes === 1 ? 'taglia' : 'taglie'}`, colors && `${colors} ${colors === 1 ? 'colore' : 'colori'}`].filter(Boolean).join(' · ') || ' '),
      h('div', { class: 'meta' }, h('b', {}, money(p.price)),
        p.unit === 'servizio' ? badge('servizio') : badge(`${num(stock)} ${p.unit}`, stock <= 0 ? 'bad' : low ? 'warn' : 'ok')));
  };
  const categoryTile = (id, name, list) => {
    const pics = list.slice(0, 4);
    return h('button', { type: 'button', class: 'tile', onclick: () => { productView.category = id; draw(); } },
      h('div', { class: 'mosaic' }, [0, 1, 2, 3].map((i) => (pics[i] ? thumb(productImage(pics[i]), pics[i].name, 'fill') : h('div', { class: 'thumb fill' })))),
      h('div', { class: 'name' }, name), h('div', { class: 'mute' }, `${list.length} ${list.length === 1 ? 'prodotto' : 'prodotti'}`));
  };

  const draw = () => {
    const searching = productView.q.trim() !== '';
    if (!S.products.length && !S.categories.length) {
      body.replaceChildren(card(empty('prodotti', 'Inizia creando le categorie, poi scansiona o aggiungi il primo prodotto.',
        button('Crea le categorie', manageCategories), button('Nuovo prodotto', () => editProduct(), 'primary', 'piu'))));
      return;
    }
    if (searching || productView.mode === 'tutti') {
      const list = S.products.filter(matches);
      body.replaceChildren(list.length ? h('div', { class: 'grid' }, list.map(productTile))
        : card(empty('cerca', 'Nessun prodotto corrisponde alla ricerca.')));
      return;
    }
    const orphans = S.products.filter((p) => !p.category_id);
    if (productView.category === null) {
      const top = S.categories.filter((c) => !c.parent_id);
      body.replaceChildren(h('div', { class: 'grid' },
        top.map((c) => categoryTile(c.id, c.name, S.products.filter((p) => inCategory(p, c.id)))),
        orphans.length ? categoryTile(-1, 'Senza categoria', orphans) : null));
      return;
    }
    const current = S.categories.find((c) => c.id === productView.category);
    if (productView.category > 0 && !current) { productView.category = null; return draw(); }
    const subs = current ? S.categories.filter((c) => c.parent_id === current.id) : [];
    const list = productView.category === -1 ? orphans : S.products.filter((p) => inCategory(p, current.id));
    body.replaceChildren(
      h('div', { class: 'row', style: 'margin-bottom:16px' }, button('← Categorie', () => { productView.category = current?.parent_id || null; draw(); }, 'small'),
        h('h2', { style: 'margin:0' }, current ? categoryName(current) : 'Senza categoria')),
      subs.length ? h('div', { class: 'chips' }, subs.map((c) => button(c.name, () => { productView.category = c.id; draw(); }))) : '',
      list.length ? h('div', { class: 'grid' }, list.map(productTile))
        : card(empty('prodotti', 'Nessun prodotto in questa categoria.', button('Aggiungi qui un prodotto', () => editProduct(null, { categoryId: current?.id }), 'primary', 'piu'))));
  };

  // Scansione: apre la scheda dell'articolo, oppure un prodotto nuovo con il codice già scritto.
  const search = input(productView.q, { class: 'scan', placeholder: 'Scansiona un codice o cerca per nome, marca, colore…', autocomplete: 'off',
    oninput: (e) => { productView.q = e.target.value; draw(); },
    onkeydown: (e) => {
      const code = e.target.value.trim();
      if (e.key !== 'Enter' || !code) return;
      e.preventDefault();
      const item = findByCode(code);
      if (!item && (!looksLikeCode(code) || S.products.some(matches))) return;
      e.target.value = productView.q = '';
      draw();
      if (item) editProduct(item.product, { variantId: item.id });
      else { toast('Codice nuovo: completa la scheda del prodotto'); editProduct(null, { barcode: code }); }
    } });

  view.append(header('Prodotti', 'Il catalogo del negozio. Scansiona un articolo per aprirlo o aggiungerlo.',
    button('Categorie', manageCategories),
    button('Nuovo prodotto', () => editProduct(null, { categoryId: productView.category > 0 ? productView.category : null }), 'primary', 'piu')),
  h('div', { class: 'scanbox' }, icon('cerca'), search),
  h('div', { class: 'row', style: 'margin-bottom:18px' },
    h('div', { style: 'flex:1' }, segmented([['categorie', 'Per categoria'], ['tutti', 'Tutti i prodotti']], productView.mode,
      (mode) => { productView = { mode, category: null, q: '' }; render(); })),
    button('Importa da file', importDialog, 'small'), button('Esporta', () => download('/api/export/products'), 'small'),
    button('Archiviati', guard(showArchived), 'small')),
  body);
  draw();
  search.focus();
  return search;
};

const UNITS = [['pz', 'A pezzi', 'Magliette, borse, bottoni'], ['m', 'A metri', 'Nastri, stoffe, passamaneria'],
  ['kg', 'A peso', 'Venduto al chilo'], ['servizio', 'Corso o servizio', 'Senza magazzino']];

function section(n, title, hint, ...content) {
  return h('div', { class: 'section' }, h('header', {}, h('b', {}, n), h('div', {}, h('h3', {}, title), h('div', { class: 'mute' }, hint))), ...content);
}

function editProduct(p, { barcode, variantId, categoryId, onSaved } = {}) {
  let image = p?.image || null;
  let unit = p?.unit || 'pz';
  let category = p ? p.category_id || 0 : categoryId || 0;
  const colorPhotos = new Map(); // chiave variante (colore, altrimenti taglia) -> foto

  const f = {
    name: input(p?.name, { placeholder: 'es. Maglia girocollo' }), brand: input(p?.brand), description: input(p?.description),
    price: input(decimal(p?.price), { inputMode: 'decimal', placeholder: '0,00' }),
    cost: input(decimal(p?.cost), { inputMode: 'decimal', placeholder: '0,00' }),
    vat: input(p?.vat ?? 22, { inputMode: 'numeric' }),
    supplier_id: select([['', 'Nessuno'], ...S.suppliers.map((s) => [s.id, s.name])], p?.supplier_id),
  };

  // Guadagno stimato mentre si scrivono i prezzi.
  const margin = h('div', { class: 'mute', style: 'margin-top:10px' });
  const updateMargin = () => {
    const net = cents(f.price.value) / (1 + parseNum(f.vat.value) / 100);
    const gain = Math.round(net - cents(f.cost.value));
    margin.textContent = net && cents(f.cost.value) ? `Guadagno per unità: ${money(gain)} (${Math.round((gain / net) * 100)}% sul prezzo senza IVA)` : '';
    margin.className = 'mute' + (gain < 0 ? ' bad' : '');
  };
  [f.price, f.cost, f.vat].forEach((el) => el.addEventListener('input', updateMargin));
  updateMargin();

  const categories = h('div', { class: 'choices' });
  const drawCategories = () => {
    const choice = (id, name, hint) => h('button', { type: 'button', class: 'choice' + (category === id ? ' on' : ''),
      onclick: () => { category = id; drawCategories(); } }, name, hint ? h('small', {}, hint) : null);
    categories.replaceChildren(
      ...categoryOptions().map(([id]) => {
        const c = S.categories.find((x) => x.id === id);
        const parent = S.categories.find((x) => x.id === c.parent_id);
        return choice(id, c.name, parent ? `in ${parent.name}` : null);
      }),
      choice(0, 'Senza categoria'),
      h('button', { type: 'button', class: 'choice', onclick: () => {
        const name = input('', { placeholder: 'es. Pelletteria' });
        modal('Nuova categoria', field('Nome', name), { narrow: true, saveLabel: 'Crea', onSave: async () => {
          category = (await api('/api/categories', { name: name.value })).id;
          await reload();
          drawCategories();
        } });
        name.focus();
      } }, '+ Nuova categoria'));
  };
  drawCategories();

  const rows = [];
  const tbody = h('tbody', {});
  const photos = h('div', { class: 'row', style: 'align-items:flex-start;margin-top:18px' });
  const photoKey = (r) => r.color.value.trim() || r.size.value.trim();
  // Una foto per ogni colore (o taglia, se non ci sono colori).
  const drawPhotos = () => {
    const keys = [...new Set(rows.map(photoKey).filter(Boolean))];
    photos.replaceChildren(...(keys.length ? [h('div', { style: 'width:100%' }, h('h3', {}, 'Foto delle varianti'),
      h('div', { class: 'mute' }, 'Facoltative. Se manca, si usa la foto principale.'))] : []),
    ...keys.map((k) => photoSlot(colorPhotos.get(k), (v) => colorPhotos.set(k, v), k)));
  };
  const addRow = (v = {}) => {
    const r = {
      id: v.id,
      size: input(v.size, { placeholder: '—', onchange: drawPhotos }), color: input(v.color, { placeholder: '—', onchange: drawPhotos }),
      barcode: input(v.barcode, { class: 'code', placeholder: 'automatico' }),
      stock: input(v.id ? String(v.stock).replace('.', ',') : '', { class: 'stock', inputMode: 'decimal', placeholder: '0' }),
      was: v.id ? String(v.stock).replace('.', ',') : null,
      min: input(v.min_stock ? num(v.min_stock) : '', { inputMode: 'decimal', placeholder: '—' }),
      price: input(decimal(v.price), { inputMode: 'decimal', placeholder: 'uguale' }),
    };
    const key = v.color || v.size;
    if (key && v.image) colorPhotos.set(key, v.image);
    r.el = h('tr', {}, h('td', { style: 'width:12%' }, r.size), h('td', { style: 'width:16%' }, r.color), h('td', {}, r.barcode),
      h('td', { style: 'width:11%' }, r.stock,
        v.id ? h('div', { class: 'mute dates' }, `inserita: ${insertedText(v.created_at)}`, v.updated_at ? h('div', {}, `modificata: ${day(v.updated_at)}`) : null) : null), h('td', { style: 'width:10%' }, r.min), h('td', { style: 'width:12%' }, r.price),
      h('td', { class: 'r' },
        v.id ? button('Etichetta', () => labelDialog(p, v), 'small') : null, ' ',
        button('✕', () => { rows.splice(rows.indexOf(r), 1); r.el.remove(); drawPhotos(); }, 'small ghost danger')));
    rows.push(r);
    tbody.append(r.el);
  };
  (p?.variants || [{ barcode }]).forEach(addRow);
  drawPhotos();

  const sizes = input('', { placeholder: 'S, M, L, XL' });
  const colors = input('', { placeholder: 'Giallo, Rosso, Verde' });
  const split = (s) => s.split(/[,;]/).map((x) => x.trim()).filter(Boolean);
  const generate = () => {
    const ss = split(sizes.value), cc = split(colors.value);
    if (!ss.length && !cc.length) return toast('Scrivi almeno una taglia o un colore', true);
    // Un codice già scansionato su una riga vuota passa alla prima variante creata.
    let scanned = '';
    for (const r of [...rows]) {
      if (!r.id && !r.size.value && !r.color.value && !r.stock.value) {
        scanned ||= r.barcode.value;
        rows.splice(rows.indexOf(r), 1); r.el.remove();
      }
    }
    for (const size of ss.length ? ss : ['']) {
      for (const color of cc.length ? cc : ['']) {
        if (rows.some((r) => r.size.value === size && r.color.value === color)) continue;
        addRow({ size, color, barcode: scanned });
        scanned = '';
      }
    }
    sizes.value = colors.value = '';
    drawPhotos();
  };

  const units = h('div', { class: 'choices' });
  const drawUnits = () => units.replaceChildren(...UNITS.map(([id, name, hint]) => h('button', { type: 'button', class: 'choice' + (unit === id ? ' on' : ''),
    onclick: () => { unit = id; drawUnits(); } }, name, h('small', {}, hint))));
  drawUnits();

  const content = h('div', {},
    p ? h('div', { class: 'row', style: 'margin-bottom:14px' }, badge(`Inserito il ${day(p.created_at)}`),
      p.updated_at ? badge(`Modificato il ${day(p.updated_at)}`) : null) : null,
    barcode ? h('div', { class: 'banner' }, `Codice scansionato: ${barcode}. Completa i dati e salva.`) : null,
    section(1, 'Il prodotto', 'Nome e foto: servono a riconoscerlo subito in cassa.',
      h('div', { class: 'row', style: 'align-items:flex-start;gap:20px' }, photoSlot(image, (v) => { image = v; }, 'Foto principale'),
        h('div', { class: 'form grow' }, field('Nome del prodotto *', f.name, 'wide'), field('Marca', f.brand), field('Note', f.description)))),
    section(2, 'Categoria', 'Tocca quella giusta.', categories),
    section(3, 'Prezzo', 'Il prezzo è quello che paga il cliente, IVA compresa.',
      h('div', { class: 'form' }, field('Prezzo di vendita €', f.price), field('Costo d’acquisto € (senza IVA)', f.cost), field('IVA %', f.vat), field('Fornitore', f.supplier_id)), margin),
    section(4, 'Come si vende', 'Decide come si conta la quantità.', units),
    section(5, 'Taglie, colori e quantità', 'Se il prodotto è uno solo, compila la riga qui sotto e basta.',
      h('div', { class: 'row', style: 'margin-bottom:14px;align-items:flex-end' }, field('Taglie (separate da virgola)', sizes, 'grow'), field('Colori (separati da virgola)', colors, 'grow'),
        button('Crea le combinazioni', generate)),
      h('div', { class: 'scroll' }, h('table', { class: 'variants' }, h('thead', {}, h('tr', {},
        ['Taglia', 'Colore', 'Codice a barre (scansiona qui)', 'Quantità', 'Scorta min.', 'Prezzo €', ''].map((t) => h('th', {}, t)))), tbody)),
      h('div', { class: 'row', style: 'margin-top:8px' }, button('Aggiungi una riga', () => addRow(), 'small', 'piu'),
        h('span', { class: 'mute' }, p ? 'Scrivi la quantità giusta per correggerla. Per la merce che arriva usa Acquisti.' : 'Senza codice ne viene creato uno da stampare.')),
      photos));

  const fixedStock = (text) => {
    if (text.trim() === '') return null;
    const n = parseNum(text);
    if (!(n >= 0)) throw new Error('Quantità non valida');
    return n;
  };
  const optionalCents = (v) => (v.trim() === '' ? null : cents(v));
  const dlg = modal(p ? p.name : 'Nuovo prodotto', content, {
    saveLabel: p ? 'Salva le modifiche' : 'Salva prodotto',
    extra: p ? [button('Archivia', guard(async () => {
      await api(`/api/products/${p.id}/archive`, { archived: true });
      dlg.close(); await refresh(); toast('Prodotto archiviato: lo storico resta');
    }), 'danger'), button('Statistiche e storia', () => { dlg.close(); location.hash = 'prodotto/' + p.id; })] : [],
    onSave: async () => {
      const saved = await api('/api/products', {
        id: p?.id, name: f.name.value, brand: f.brand.value, category_id: category || null, supplier_id: f.supplier_id.value,
        unit, image, price: cents(f.price.value), cost: cents(f.cost.value), vat: parseNum(f.vat.value), description: f.description.value,
        variants: rows.map((r) => ({ id: r.id, size: r.size.value, color: r.color.value, barcode: r.barcode.value,
          image: colorPhotos.get(photoKey(r)) || null,
          initial: r.id ? 0 : parseNum(r.stock.value),
          // La quantità si manda solo se è stata cambiata a mano.
          stock: r.id && r.stock.value.trim() !== r.was ? fixedStock(r.stock.value) : null, min_stock: parseNum(r.min.value), price: optionalCents(r.price.value) })),
      });
      toast('Prodotto salvato');
      if (onSaved) { await reload(); onSaved(saved.id); } else await refresh();
    },
  });
  if (!p) f.name.focus();
  // Aperto con lo scanner: mette in evidenza la taglia o il colore letto.
  const found = variantId && rows.find((r) => r.id === variantId);
  if (found) { found.el.classList.add('found'); found.el.scrollIntoView({ block: 'center' }); }
  return dlg;
}

function labelDialog(p, v) {
  const copies = input(Math.max(1, Math.round(v.stock) || 1), { inputMode: 'numeric' });
  modal('Stampa etichette', field(`${p.name} ${variantLabel(v)}: quante copie?`, copies), {
    narrow: true, saveLabel: 'Stampa',
    onSave: async () => {
      const n = Math.min(500, Math.max(1, Math.round(parseNum(copies.value)) || 1));
      printNode(h('div', { class: 'labels' }, Array.from({ length: n }, () => h('div', { class: 'etichetta' },
        h('div', {}, p.name), h('div', {}, variantLabel(v)), barcodeSvg(v.barcode),
        h('div', {}, v.barcode), h('b', {}, money(v.price ?? p.price))))));
    },
  });
}

async function showArchived() {
  const list = await api('/api/products/archived');
  const dlg = modal('Prodotti archiviati', table(['Prodotto', ''], list.map((p) => h('tr', {}, h('td', {}, p.name), h('td', { class: 'r' },
    button('Ripristina', guard(async () => {
      await api(`/api/products/${p.id}/archive`, { archived: false });
      dlg.close(); await refresh();
    }), 'small')))), 'Nessun prodotto archiviato.'), { narrow: true });
}

function manageCategories() {
  const name = input('', { class: 'grow', placeholder: 'Nuova categoria' });
  const parent = select([['', 'Categoria principale'], ...S.categories.filter((c) => !c.parent_id).map((c) => [c.id, 'dentro ' + c.name])], '');
  let dlg;
  const reopen = async () => { await refresh(); dlg.close(); manageCategories(); };
  const content = h('div', {},
    h('div', { class: 'section' }, h('h3', { style: 'margin-bottom:12px' }, 'Aggiungi'),
      h('div', { class: 'row' }, name, parent, button('Aggiungi', guard(async () => {
        await api('/api/categories', { name: name.value, parent_id: parent.value });
        await reopen();
      }), 'primary'))),
    h('div', { class: 'section' }, h('h3', { style: 'margin-bottom:6px' }, 'Le tue categorie'),
      table(['Nome', ''], categoryOptions().map(([id, label]) => {
        const c = S.categories.find((x) => x.id === id);
        const rename = input(c.name);
        return h('tr', {}, h('td', {}, rename, c.parent_id ? h('div', { class: 'mute' }, label) : null), h('td', { class: 'r' },
          button('Rinomina', guard(async () => {
            await api('/api/categories', { id, name: rename.value, parent_id: c.parent_id });
            await reopen();
          }), 'small'), ' ',
          button('Elimina', () => confirmBox('Eliminare la categoria?', `"${c.name}" verrà eliminata. I prodotti restano, senza categoria.`, async () => {
            await api(`/api/categories/${id}`, null, 'DELETE');
            await reopen();
          }, 'Elimina'), 'small danger')));
      }), 'Ancora nessuna categoria.')));
  dlg = modal('Categorie', content, { narrow: true });
}

function importDialog() {
  const file = h('input', { type: 'file', accept: '.csv,text/csv' });
  modal('Importa prodotti da file', h('div', {},
    h('p', { class: 'mute' }, 'File CSV con le colonne: nome, categoria, marca, unita, prezzo, costo, iva, taglia, colore, codice, quantita, scorta_minima. Una riga per ogni taglia o colore. Per avere il modello usa "Esporta". I prodotti con un nome già presente vengono saltati.'),
    file), {
    narrow: true, saveLabel: 'Importa',
    onSave: async () => {
      if (!file.files[0]) throw new Error('Scegli un file');
      const r = await api('/api/import/products', { csv: await file.files[0].text() });
      await refresh();
      toast(`Importati ${r.added} prodotti, saltati ${r.skipped}`);
    },
  });
}
