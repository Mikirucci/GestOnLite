# Gestionale Rucci come app (Windows e Mac)

## Windows (computer del cliente)
1. Se il vecchio gestionale è aperto, chiudi la finestra nera e la scheda del browser.
2. Copia `Installa-Gestionale-Rucci-8.0.1.exe` sul computer (chiavetta USB) e aprilo con doppio clic.
   Se compare "Windows ha protetto il PC": **Ulteriori informazioni**, poi **Esegui comunque**.
3. Si installa da solo e crea l'icona sul desktop. Alla prima apertura premi **Porta questi dati**
   (oppure **Scegli la cartella** e indica la vecchia cartella `gestionale`).
4. Controlla che prodotti e vendite ci siano. Da quel momento usa solo l'app. Non cancellare la vecchia cartella per qualche settimana.

## Mac
Apri `Gestionale-Rucci-Mac-8.0.1.zip` e trascina **Gestionale Rucci** in Applicazioni. Funziona sui Mac con chip Apple (M1 o successivi).
Se il Mac lo blocca: Impostazioni di Sistema, Privacy e sicurezza, **Apri comunque**.

## Dove stanno i dati
Windows: `%APPDATA%\Gestionale Rucci\negozio\dati`. Mac: `~/Library/Application Support/Gestionale Rucci/negozio/dati`.
Reinstallare o disinstallare il programma non li cancella. Il percorso si vede anche in Impostazioni.

## Aggiornamenti
Con GestOnLite privato "Aggiorna ora" non c’è più: per una versione nuova si installa il nuovo file sopra al vecchio. I dati restano.

## Per chi sviluppa
`sorgenti/`: `shell/` è la finestra, `app/` è la versione 8 con due piccole modifiche in `server.js` (cartella dati esterna,
chiusura ordinata) e testi senza "finestra nera". Windows: `npm i && npx electron-builder --win nsis --x64` (su Linux serve saltare wine).
