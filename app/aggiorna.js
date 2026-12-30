'use strict';
// Aggiornamento online. Il file pubblicato è firmato con la chiave di chi sviluppa: senza firma valida non si installa niente.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const store = require('./db');

const VERSION = require('./versione.json').versione;
const VERSIONS = path.join(store.BASE_DIR, 'versioni');
const POINTER = path.join(VERSIONS, 'attuale.json');
const FILE_NAME = /^(public\/)?[\w-]+\.(js|css|html|json)$/;
const config = () => { try { return require('./aggiornamenti.json'); } catch { return {}; } };
const pointer = () => { try { return JSON.parse(fs.readFileSync(POINTER, 'utf8')); } catch { return null; } };

let found = null;
let checkedAt = null;
let installing = false; // dopo un'installazione non se ne fa un'altra finché non si è ripartiti

function verify(text, key) {
  let envelope, data;
  try { envelope = JSON.parse(text); } catch { store.fail('Il file di aggiornamento non è valido'); }
  const good = typeof envelope.payload === 'string' && typeof envelope.firma === 'string'
    && crypto.verify(null, Buffer.from(envelope.payload), crypto.createPublicKey({ key: Buffer.from(key, 'base64'), format: 'der', type: 'spki' }),
      Buffer.from(envelope.firma, 'base64'));
  if (!good) store.fail('La firma dell’aggiornamento non è valida: non installo niente');
  data = JSON.parse(envelope.payload);
  if (!Number.isInteger(data.versione) || !data.files?.['main.js'] || !Object.keys(data.files).every((f) => FILE_NAME.test(f))) {
    store.fail('Il file di aggiornamento non è valido');
  }
  return data;
}

async function download() {
  const { url, chiave } = config();
  if (!url || !chiave) store.fail('Gli aggiornamenti online non sono ancora attivati');
  if (!url.startsWith('https://') && !process.env.AGGIORNAMENTI_PROVA) store.fail('L’indirizzo degli aggiornamenti deve iniziare con https://');
  let text;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(20000), cache: 'no-store' });
    if (!res.ok) throw new Error('risposta ' + res.status);
    text = await res.text();
  } catch (e) { store.fail('Non riesco a scaricare l’aggiornamento. Controlla internet. (' + e.message + ')'); }
  if (text.length > 30e6) store.fail('File di aggiornamento troppo grande');
  return verify(text, chiave);
}

function status() {
  const { url, chiave } = config();
  return {
    versione: VERSION, attivo: Boolean(url && chiave), controllato: checkedAt, fallita: pointer()?.fallita || null,
    disponibile: found && found.versione > VERSION && found.versione !== pointer()?.fallita ? { versione: found.versione, note: found.note || '', data: found.data } : null,
  };
}

async function check() {
  found = await download();
  checkedAt = store.now();
  return status();
}

async function install() {
  const data = await download();
  if (installing) store.fail('Aggiornamento già in corso');
  if (data.versione <= VERSION) store.fail('Hai già l’ultima versione');
  if (data.versione === pointer()?.fallita) store.fail('Questa versione non è partita su questo computer: serve una versione corretta');
  if (!process.send) store.fail('Chiudi la finestra nera e riavvia con "Avvia" prima di aggiornare');
  const target = path.join(VERSIONS, String(data.versione));
  const temp = target + '.scarico';
  fs.rmSync(temp, { recursive: true, force: true });
  for (const [name, content] of Object.entries(data.files)) {
    const bytes = Buffer.from(content, 'base64');
    if (name.endsWith('.js')) {
      try { new vm.Script(bytes.toString('utf8'), { filename: name }); }
      catch { store.fail(`La nuova versione ha un errore in ${name}: non la installo`); }
    }
    fs.mkdirSync(path.dirname(path.join(temp, name)), { recursive: true });
    fs.writeFileSync(path.join(temp, name), bytes, { flush: true });
  }
  store.backup('prima-aggiornamento');
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(temp, target);
  const next = { versione: data.versione, precedente: VERSION, confermata: false };
  fs.writeFileSync(POINTER + '.tmp', JSON.stringify(next), { flush: true });
  fs.renameSync(POINTER + '.tmp', POINTER);
  // Restano solo la nuova e quella da cui si arriva.
  for (const n of fs.readdirSync(VERSIONS)) {
    if (/^\d+$/.test(n) && Number(n) !== data.versione && Number(n) !== VERSION) fs.rmSync(path.join(VERSIONS, n), { recursive: true, force: true });
  }
  installing = true;
  return { versione: data.versione };
}

// Controllo silenzioso all'avvio e poi ogni 6 ore.
function autoCheck() {
  if (!status().attivo) return;
  const quiet = () => check().catch(() => {});
  setTimeout(quiet, 3000).unref();
  setInterval(quiet, 6 * 60 * 60 * 1000).unref();
}

module.exports = { VERSION, status, check, install, autoCheck, verify };
