'use strict';
// Porta i dati dal gestionale "a cartella" (finestra nera + browser) dentro l'app.
// La cartella di partenza viene solo letta: non si modifica e non si cancella niente.
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB = 'gestionale.db';
const hasDb = (dir) => fs.existsSync(path.join(dir, DB));

// Accetta la cartella "dati", la cartella "gestionale" o quella che la contiene.
function dataDirFrom(dir) {
  for (const c of [dir, path.join(dir, 'dati'), path.join(dir, 'gestionale', 'dati')]) if (hasDb(c)) return c;
  return null;
}

// Cerca i gestionali già usati nelle cartelle abituali, senza scendere troppo.
function findOld(roots, maxDepth = 4) {
  const found = new Map();
  const skip = /^(\.|node_modules$|AppData$|Library$|Music$|Pictures$|Movies$|Applications$|runtime$|backup$|versioni$)/;
  let budget = 20000;
  const walk = (dir, depth) => {
    if (budget-- <= 0) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (!e.isDirectory() || skip.test(e.name)) continue;
      const full = path.join(dir, e.name);
      // "dati" con accanto la cartella "app": è proprio il gestionale.
      if (e.name === 'dati' && hasDb(full) && fs.existsSync(path.join(dir, 'app', 'main.js'))) found.set(full, lastUse(full));
      else if (depth < maxDepth) walk(full, depth + 1);
    }
  };
  for (const r of roots) walk(r, 1);
  return [...found].sort((a, b) => b[1] - a[1]).map(([dir, used]) => ({ dir, used }));
}

function lastUse(dir) {
  return Math.max(...[DB, DB + '-wal'].map((n) => { try { return fs.statSync(path.join(dir, n)).mtimeMs; } catch { return 0; } }));
}

function summary(dbFile) {
  const db = new DatabaseSync(dbFile);
  try {
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('il database risulta danneggiato');
    const n = (t) => db.prepare(`SELECT COUNT(*) AS n FROM ${t}`).get().n;
    const out = { products: n('products'), sales: n('sales') };
    db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); // le ultime scritture finiscono nel file principale
    return out;
  } finally { db.close(); }
}

// Copia in una cartella provvisoria, controlla, e solo alla fine la mette al suo posto.
function importData(source, target) {
  if (hasDb(target)) throw new Error('nell’app ci sono già dei dati');
  const temp = target + '.importazione';
  fs.rmSync(temp, { recursive: true, force: true });
  fs.cpSync(source, temp, { recursive: true, filter: (f) => !f.endsWith(DB + '-shm') });
  const out = summary(path.join(temp, DB));
  fs.rmSync(target, { recursive: true, force: true });
  fs.renameSync(temp, target);
  return out;
}

module.exports = { dataDirFrom, findOld, importData };
