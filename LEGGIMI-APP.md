# Gestionale Rucci: app e aggiornamenti

- Installazione Windows: `Installa-Gestionale-Rucci-9.0.0.exe`, doppio clic (se Windows avvisa: Ulteriori informazioni, Esegui comunque).
  Sopra un'app già installata i dati restano. Chiudi il gestionale prima.
- Aggiornamenti: nell'app, Impostazioni > Aggiornamenti > Cerca aggiornamenti > Aggiorna ora.
- Codice: github.com/Mikirucci/GestOnLite (deve restare **pubblico**, altrimenti il pulsante smette di funzionare).
- Nuova versione: modificare `app/`, `node strumenti/pubblica.js "note"` con la chiave di firma, caricare
  `pubblicazione/aggiornamento.json` come `aggiornamento.json` nella cartella principale del repository.
- Dati: Windows `%APPDATA%\Gestionale Rucci\negozio\dati`, Mac `~/Library/Application Support/Gestionale Rucci/negozio/dati`.
