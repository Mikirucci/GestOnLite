'use strict';
// Guscio dell'app: apre la finestra e fa partire, nascosto, lo stesso programma di prima (app/server.js),
// che continua a occuparsi di aggiornamenti online e ritorno alla versione precedente.
const { app, BrowserWindow, Menu, dialog, shell } = require('electron');
const fs = require('node:fs');
const http = require('node:http');
const net = require('node:net');
const path = require('node:path');
const { fork } = require('node:child_process');
const { dataDirFrom, findOld, importData } = require('./importa');

const NAME = 'Gestionale Rucci';
const PORT = 47173;     // fissa: il carrello in sospeso è legato all'indirizzo
const OLD_PORT = 4173;  // quella del gestionale a cartella

app.setName(NAME);
app.setPath('userData', process.env.GESTIONALE_PROFILO || path.join(app.getPath('appData'), NAME));
const BASE = path.join(app.getPath('userData'), 'negozio');
const DATA = path.join(BASE, 'dati');
const APP_DIR = path.join(__dirname, '..', 'app');

let win;
let child;
let quitting = false;

const freePort = (port) => new Promise((resolve) => {
  const s = net.createServer();
  s.once('error', () => resolve(freePort(0)));
  s.listen(port, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); });
});

const oldRunning = () => new Promise((resolve) => {
  const req = http.get({ host: '127.0.0.1', port: OLD_PORT, path: '/api/bootstrap', headers: { host: `localhost:${OLD_PORT}` }, timeout: 1500 }, (res) => {
    let body = '';
    res.on('data', (c) => { body += c; });
    res.on('end', () => resolve(body.includes('"lossReasons"')));
  });
  req.on('timeout', () => req.destroy());
  req.on('error', () => resolve(false));
});

const ask = async (options) => (await dialog.showMessageBox({ title: NAME, noLink: true, ...options })).response;

// Alla prima apertura: portare i dati del vecchio gestionale oppure partire da zero.
// Restituisce false se l'utente chiude senza scegliere.
async function firstRun() {
  if (fs.existsSync(path.join(DATA, 'gestionale.db'))) return true;
  const roots = ['desktop', 'documents', 'downloads', 'home'].map((n) => { try { return app.getPath(n); } catch { return null; } }).filter(Boolean);
  roots.push('C:\\gestionale');
  const found = findOld(roots);
  for (;;) {
    const latest = found[0];
    const choice = await ask({
      type: 'question',
      message: 'Hai già usato il gestionale su questo computer?',
      detail: (latest
        ? `Ho trovato i tuoi dati in:\n${latest.dir}\nUltimo utilizzo: ${new Date(latest.used).toLocaleString('it-IT')}`
        : 'Scegli la cartella "gestionale" che usavi finora: copio qui prodotti, vendite, foto e backup.')
        + '\n\nLa vecchia cartella non viene modificata.',
      buttons: [latest ? 'Porta questi dati' : 'Scegli la cartella', ...(latest ? ['Scegli un’altra cartella'] : []), 'Inizia da zero', 'Chiudi'],
      defaultId: 0,
      cancelId: latest ? 3 : 2,
    });
    const label = [...(latest ? ['use'] : []), 'pick', 'new', 'quit'][choice];
    if (label === 'quit') return false;
    if (label === 'new') {
      const sure = await ask({
        type: 'warning', message: 'Iniziare con un magazzino vuoto?',
        detail: 'Se hai già prodotti e vendite nel vecchio gestionale, torna indietro e portali qui.',
        buttons: ['Torna indietro', 'Inizia da zero'], defaultId: 0, cancelId: 0,
      });
      if (sure === 1) return true;
      continue;
    }
    if (await oldRunning()) {
      await ask({ type: 'warning', message: 'Il vecchio gestionale è ancora aperto', detail: 'Chiudi la finestra nera e la scheda del browser, poi riprova.', buttons: ['Ho capito'] });
      continue;
    }
    let source = latest?.dir;
    if (label === 'pick') {
      const r = await dialog.showOpenDialog({ title: 'Scegli la cartella del vecchio gestionale', properties: ['openDirectory'] });
      if (r.canceled) continue;
      source = dataDirFrom(r.filePaths[0]);
      if (!source) {
        await ask({ type: 'warning', message: 'In questa cartella non ci sono dati del gestionale', detail: 'Cerca la cartella "gestionale", quella con dentro "app" e "dati".', buttons: ['Riprova'] });
        continue;
      }
    }
    try {
      fs.mkdirSync(BASE, { recursive: true });
      const { products, sales } = importData(source, DATA);
      const autostart = removeOldAutostart();
      if (autostart) app.setLoginItemSettings({ openAtLogin: true });
      await ask({
        type: 'info', message: 'Dati copiati',
        detail: `Prodotti: ${products}\nVendite: ${sales}\n\nDa ora usa solo questa app. Non usare più il vecchio gestionale: quello che registri lì non arriva qui.`
          + (autostart ? '\n\nL’app si aprirà da sola all’accensione, al posto del vecchio.' : ''),
        buttons: ['Apri il gestionale'],
      });
      return true;
    } catch (e) {
      await ask({ type: 'error', message: 'Non sono riuscito a copiare i dati', detail: `${e.message}\n\nI dati originali sono intatti.`, buttons: ['Indietro'] });
    }
  }
}

// Il vecchio script di avvio automatico lascia un collegamento in "Esecuzione automatica".
function removeOldAutostart() {
  if (process.platform === 'darwin') {
    const plist = path.join(app.getPath('home'), 'Library', 'LaunchAgents', 'it.gestionale.negozio.plist');
    if (!fs.existsSync(plist)) return false;
    try { fs.rmSync(plist); return true; } catch { return false; }
  }
  if (process.platform !== 'win32') return false;
  const link = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Gestionale.lnk');
  try {
    if (!shell.readShortcutLink(link).target.endsWith('Avvia (Windows).bat')) return false;
    fs.rmSync(link);
    return true;
  } catch { return false; }
}

async function start() {
  const port = await freePort(PORT);
  const url = `http://localhost:${port}`;
  fs.mkdirSync(BASE, { recursive: true });
  const log = fs.openSync(path.join(BASE, 'gestionale.log'), 'w');
  const env = { ...process.env, GESTIONALE_BASE: BASE, PORT: String(port), NO_BROWSER: '1', ELECTRON_RUN_AS_NODE: '1' };
  delete env.GESTIONALE_DATI;
  child = fork(path.join(APP_DIR, 'server.js'), [], { env, stdio: ['ignore', log, log, 'ipc'] });

  win = new BrowserWindow({
    width: 1366, height: 860, minWidth: 900, minHeight: 600, show: false, title: NAME,
    backgroundColor: '#ffffff', autoHideMenuBar: true, icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: { sandbox: true, contextIsolation: true, spellcheck: false },
  });
  win.setMenuBarVisibility(false);
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, to) => { if (!to.startsWith(url + '/')) e.preventDefault(); });

  child.once('message', async (m) => {
    if (m !== 'pronto' || !win) return;
    await win.loadURL(url + '/');
    win.maximize();
    win.show();
    app.emit('gestionale-pronto', win);
  });
  child.on('exit', (code) => {
    if (quitting) return;
    dialog.showErrorBox(NAME, `Il gestionale si è fermato (codice ${code}). Riapri il programma.\nSe succede ancora, manda a chi ti assiste il file:\n${path.join(BASE, 'gestionale.log')}`);
    app.exit(1);
  });
}

// Chiusura ordinata: il programma fa il backup e chiude il database prima di uscire.
app.on('before-quit', (e) => {
  if (quitting || !child || child.exitCode !== null) return;
  e.preventDefault();
  quitting = true;
  const force = setTimeout(() => app.exit(0), 15000);
  child.once('exit', () => { clearTimeout(force); app.exit(0); });
  if (child.connected) child.disconnect();
});
// Durante la prima apertura si vedono solo le finestre di dialogo: chiuderle non deve chiudere l'app.
app.on('window-all-closed', () => { if (child) app.quit(); });

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });
  app.whenReady().then(async () => {
    app.setAppUserModelId('it.rucci1890.gestionale');
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { label: 'Vista', submenu: [{ role: 'zoomIn' }, { role: 'zoomIn', accelerator: 'CommandOrControl+=' }, { role: 'zoomOut' }, { role: 'resetZoom' }, { role: 'togglefullscreen' }] },
    ]));
    if (await firstRun()) await start();
    else app.quit();
  }).catch((e) => { dialog.showErrorBox(NAME, e.stack || e.message); app.exit(1); });
}
