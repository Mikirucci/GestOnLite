'use strict';
// Da usare sul TUO computer (non su quello del cliente) per pubblicare una nuova versione.
//   node strumenti/pubblica.js --url https://indirizzo/aggiornamento.json "Cosa cambia in questa versione"
// L'indirizzo serve solo la prima volta.
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const APP = path.join(ROOT, 'app');
const HOME = process.env.GESTIONALE_CHIAVI || path.join(os.homedir(), '.gestionale-rucci');
const KEY = path.join(HOME, 'chiave-privata.pem');
const STATE = path.join(HOME, 'ultima.json');
const stop = (msg) => { console.error(msg); process.exit(1); };
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };

const args = process.argv.slice(2);
const at = args.indexOf('--url');
const url = at >= 0 ? args.splice(at, 2)[1] : null;
const note = args.join(' ').trim();

const configFile = path.join(APP, 'aggiornamenti.json');
const config = read(configFile) || { url: '', chiave: '' };
if (url) config.url = url;
if (!config.url?.startsWith('https://') && !process.env.AGGIORNAMENTI_PROVA) stop('Indica l’indirizzo (https://…) con --url la prima volta.');

fs.mkdirSync(HOME, { recursive: true, mode: 0o700 });
if (!fs.existsSync(KEY)) {
  if (config.chiave) stop(`Manca la chiave privata (${KEY}). Rimettila al suo posto: senza, i computer dei clienti rifiutano gli aggiornamenti.`);
  const { privateKey } = crypto.generateKeyPairSync('ed25519');
  fs.writeFileSync(KEY, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  console.log(`Creata la chiave di firma: ${KEY}\nFANNE UNA COPIA al sicuro e non darla a nessuno.`);
}
const privateKey = crypto.createPrivateKey(fs.readFileSync(KEY));
const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'der' }).toString('base64');
if (config.chiave && config.chiave !== publicKey) stop('La chiave privata non è quella usata finora: i clienti rifiuterebbero l’aggiornamento.');
config.chiave = publicKey;
fs.writeFileSync(configFile, JSON.stringify(config, null, 2) + '\n');

// Ogni pubblicazione ha un numero più alto della precedente.
const versionFile = path.join(APP, 'versione.json');
const version = Math.max(read(versionFile).versione, (read(STATE)?.versione || 0) + 1);
fs.writeFileSync(versionFile, `{ "versione": ${version} }\n`);
const ui = path.join(APP, 'public', 'ui.js');
fs.writeFileSync(ui, fs.readFileSync(ui, 'utf8').replace(/const APP_VERSION = \d+;/, `const APP_VERSION = ${version};`));

const files = {};
(function walk(dir, prefix) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.isDirectory()) walk(path.join(dir, e.name), prefix + e.name + '/');
    else if (/\.(js|css|html|json)$/.test(e.name)) files[prefix + e.name] = fs.readFileSync(path.join(dir, e.name)).toString('base64');
  }
})(APP, '');

const payload = JSON.stringify({ versione: version, note, data: new Date().toISOString().slice(0, 10), files });
const out = path.join(ROOT, 'pubblicazione');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'aggiornamento.json'), JSON.stringify({ payload, firma: crypto.sign(null, Buffer.from(payload), privateKey).toString('base64') }));
fs.writeFileSync(STATE, JSON.stringify({ versione: version }));
console.log(`\nVersione ${version} pronta in: ${path.join(out, 'aggiornamento.json')}\nCaricala in modo che sia raggiungibile a: ${config.url}`);
