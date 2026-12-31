'use strict';
// Avviatore: sceglie la versione più recente del programma, la fa partire e, dopo un aggiornamento,
// la riavvia. Se la versione scaricata non parte, torna da solo a quella precedente.
// Gli aggiornamenti stanno in "versioni/"; questa cartella "app" non viene mai modificata a programma aperto.
const fs = require('node:fs');
const path = require('node:path');
const { fork } = require('node:child_process');

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13)) {
  console.error('Serve Node.js 22.13 o più recente. Versione trovata: ' + process.versions.node);
  process.exit(1);
}

// L'app installata tiene dati e aggiornamenti fuori dalla cartella del programma.
const BASE = process.env.GESTIONALE_BASE || path.join(__dirname, '..');
const VERSIONS = path.join(BASE, 'versioni');
const POINTER = path.join(VERSIONS, 'attuale.json');
const RESTART = 75;

const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const writePointer = (p) => {
  fs.writeFileSync(POINTER + '.tmp', JSON.stringify(p), { flush: true });
  fs.renameSync(POINTER + '.tmp', POINTER);
};
const bundled = readJson(path.join(__dirname, 'versione.json'))?.versione || 0;

function choose() {
  const p = readJson(POINTER);
  const dir = p && path.join(VERSIONS, String(Number(p.versione)));
  if (p && p.versione > bundled && fs.existsSync(path.join(dir, 'main.js'))) return { dir, pointer: p };
  return { dir: __dirname, pointer: null };
}

// La versione appena scaricata non è partita: si torna alla precedente.
function rollback(pointer) {
  console.error(`La versione ${pointer.versione} non parte: torno alla precedente.`);
  if (pointer.precedente > bundled) writePointer({ versione: pointer.precedente, confermata: true, fallita: pointer.versione });
  else writePointer({ versione: 0, fallita: pointer.versione });
}

let child;
let first = true;
let stopping = false;

function start() {
  const { dir, pointer } = choose();
  let ready = false;
  child = fork(path.join(dir, 'main.js'), [], {
    env: { ...process.env, GESTIONALE_BASE: BASE, ...(first ? {} : { NO_BROWSER: '1' }) },
  });
  first = false;
  const trial = pointer && !pointer.confermata;
  const timer = trial && setTimeout(() => { if (!ready) child.kill(); }, Number(process.env.ATTESA_AVVIO) || 60000);
  child.on('message', (m) => {
    if (m !== 'pronto') return;
    process.send?.(m); // avvisa la finestra dell'app
    ready = true;
    clearTimeout(timer);
    if (trial) writePointer({ ...pointer, confermata: true });
  });
  child.on('exit', (code) => {
    clearTimeout(timer);
    if (stopping) process.exit(0);
    if (trial && !ready) { rollback(pointer); return start(); }
    if (code === RESTART) return start();
    process.exit(code ?? 1);
  });
}

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    stopping = true;
    if (child && child.exitCode === null) child.kill(signal);
    else process.exit(0);
  });
}
// L'app chiusa chiede di fermarsi così: il programma fa il backup e chiude il database.
process.on('disconnect', () => {
  stopping = true;
  if (child?.connected) child.disconnect();
  else process.exit(0);
});
start();
