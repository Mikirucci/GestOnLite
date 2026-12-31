# Gestionale negozio

Gestionale locale: cassa con lettore di codici a barre, prodotti con taglie e colori, magazzino, acquisti,
resi, clienti, spese, statistiche, chiusura di cassa e backup. Funziona senza internet, senza abbonamenti
e senza limiti. I dati restano sul computer, nella cartella `dati`.

## Installazione (una volta sola)

1. Copia la cartella `gestionale` in un posto fisso del mini computer (per esempio in Documenti).
2. Collega internet solo per la prima apertura: se manca Node.js (gratuito) viene scaricato nella cartella `runtime`.
3. Avvia:
   - **Windows**: doppio clic su `Avvia (Windows).bat`. Se compare "Windows ha protetto il PC": Ulteriori informazioni, Esegui comunque.
   - **Mac**: doppio clic su `Avvia (Mac).command`. Se il Mac lo blocca: Impostazioni di Sistema, Privacy e sicurezza, "Apri comunque".
   - **Linux**: `bash avvia.sh` (serve `curl` per la prima installazione).
4. Si apre il browser su http://localhost:4173. Lascia aperta la finestra nera: è il gestionale.

Per farlo partire da solo all'accensione: `strumenti/avvio-automatico-windows.bat` (Windows) oppure
`bash strumenti/avvio-automatico.sh` (Mac e Linux). Se poi sposti la cartella, rieseguilo.

## Primo utilizzo

1. **Impostazioni**: nome del negozio e cartella per la copia esterna dei backup (chiavetta USB o secondo disco).
2. **Prodotti > Categorie**: crea le categorie.
3. **Prodotti > Nuovo prodotto**: nome, prezzo, costo; scrivi taglie e colori e premi "Crea varianti"; metti le quantità.
   Se l'articolo ha già un codice a barre, clicca nel campo codice e scansionalo. Se lo lasci vuoto ne viene
   creato uno, e da "Etichetta" lo stampi.
4. **Cassa**: scansiona gli articoli, scegli sconto e metodo, premi "Pagamento completato".

## Lettore di codici a barre

Va bene un lettore USB (o wireless con ricevitore) che si comporta come una tastiera e invia "Invio" dopo il
codice: è l'impostazione di fabbrica della maggior parte. Non serve installare nulla.

## Foto

Nella scheda del prodotto tocca il riquadro "Aggiungi foto" (o trascina il file). Con più colori compare un
riquadro foto per ciascun colore. Le foto stanno in `dati/immagini` e vengono copiate nei backup.

## Codici già stampati sugli articoli

Si usano così come sono. In **Prodotti** scansiona il codice: se l'articolo c'è si apre la sua scheda, altrimenti
si apre un prodotto nuovo con il codice già scritto (nome, prezzo, taglie e quantità li inserisci tu).
Anche in **Cassa** un codice sconosciuto permette di creare il prodotto senza perdere il carrello.
Ogni taglia o colore ha bisogno di un codice diverso: clicca nel suo campo e scansiona.

## Inventari

In **Magazzino > Nuovo inventario** scegli cosa contare con i filtri (categoria, fornitore, marca, taglia,
colore, quantità) e scrivi i pezzi contati, oppure scansionali uno per uno. L'inventario si salva da solo con
il nome che gli dai: lo ritrovi in **Magazzino > Inventari** e lo riprendi quando vuoi. Il magazzino cambia solo
quando premi "Applica le differenze".

Toccando un inventario salvato si apre la sua pagina con valore di acquisto e di vendita, riepiloghi per categoria,
marca, fornitore, taglia e colore, vendite e riordini, ed esportazione per Excel o PDF.

## Panoramica, calendario e workshop

**Panoramica** è la prima schermata: incassi, impegni, ultime vendite, workshop e articoli da riordinare. Una scansione fatta
da lì apre la cassa con l'articolo già nel carrello.

**Workshop**: crea il corso con foto, date, posti e prezzo, poi aggiungi gli iscritti. "Registra pagamento" (anche solo un acconto)
crea una vendita: finisce da sola in Vendite, Chiusura cassa e Statistiche, quindi **non va battuta anche in Cassa**. I rimborsi si fanno
dalla scheda dell'iscritto con "Apri o rimborsa". I costi aggiunti nel workshop compaiono anche in Spese.

**Calendario**: i workshop e i carichi di merce compaiono da soli. La merce che aspetti si scrive con "Merce in arrivo" (in Acquisti o nel
calendario); quando arriva premi "È arrivata" e carichi le quantità.

## Date e riordini

Ogni prodotto ha la data di inserimento e ogni taglia o colore la sua. "Volte riordinato" conta i carichi
registrati in **Acquisti > Carica merce**: la quantità scritta creando il prodotto non è un riordino. Per le righe
create prima di questa versione senza quantità iniziale la data è "non registrata".

## Come si registrano le cose

| Cosa succede | Dove |
|---|---|
| Arriva merce | Acquisti > Carica merce |
| Furto, rottura, omaggio | Magazzino > Registra una perdita |
| Conto quello che c'è sugli scaffali | Magazzino > Nuovo inventario |
| Il cliente riporta un articolo | Vendite > apri la vendita > Reso / cambio |
| Vendita battuta per errore | Vendite > apri la vendita > Annulla vendita |
| Corso o servizio | Prodotto con "Come si vende: Servizio / corso" |
| Merce a metraggio | Prodotto con "Come si vende: A metri" (in cassa scrivi 2,5) |

## Dati e backup

- Ogni vendita viene scritta subito su disco: spegnere o riavviare non fa perdere le vendite registrate.
- Backup automatico a ogni avvio, ogni ora se qualcosa è cambiato e alla chiusura; si tengono gli ultimi 60 (foto in `backup/immagini`).
- I backup sul disco del computer non proteggono da un guasto del disco: imposta la cartella esterna.
- **Aggiornare il programma online**: vedi "Aggiornamenti" più sotto. A mano: chiudi la finestra del gestionale e sostituisci **solo** la cartella `app`. Non sostituire
  tutta la cartella `gestionale`: dentro c'è `dati`, con il tuo inventario.
- **Cambiare computer**: copia l'intera cartella (senza `runtime` se cambia il sistema operativo).

## Cosa non fa

- **Non emette scontrini fiscali** e non incassa: registra soltanto. Scontrino e pagamento con carta restano sul
  registratore telematico e sul POS. Il riepilogo stampato è un documento non fiscale. Il collegamento fra POS e
  registratore richiesto dal 2026 si fa nel portale dell'Agenzia delle Entrate, non da qui.
- Non ha utenti o password: chi usa il computer può fare tutto. Risponde solo a quel computer, non alla rete.
- Non è collegato all'e-commerce.

## Per chi sviluppa

Node.js (22.13 o più recente) con SQLite integrato, nessun pacchetto npm. `app/db.js` schema e logica,
`app/server.js` API, `app/public/` interfaccia. Variabili: `PORT`, `GESTIONALE_DATI`, `NO_BROWSER=1`.
Importi salvati in centesimi.

## Aggiornamenti

Sul computer del cliente: **Impostazioni > Aggiornamenti** (o l'avviso in alto) e "Aggiorna ora". Il programma fa un
backup, installa la nuova versione in `versioni/`, riparte e, se non parte, torna alla precedente.

Per pubblicare (sul tuo computer, nella cartella `gestionale`):

```
node strumenti/pubblica.js --url https://indirizzo/aggiornamento.json "Cosa cambia"
```

L'indirizzo serve solo la prima volta. Poi carica `pubblicazione/aggiornamento.json` a quell'indirizzo.
La prima pubblicazione crea la chiave di firma in `~/.gestionale-rucci`: **fanne una copia** e non condividerla.
La prima volta pubblica **prima** di dare la cartella `app` al cliente, perché dentro ci sono indirizzo e chiave.
