# Wild

App personale (PWA) per organizzare la giornata, la settimana e il mese: attività di oggi e della settimana, bonus, diario, obiettivi del mese con recap, note, bacheche di ispirazione e idee video.

- Sito: Cloudflare Worker (`worker/`), con i file dell'app incorporati da `build.mjs`.
- Dati: Firebase (accesso con email e password, Firestore).
- Notifiche: Web Push inviate dal worker ogni minuto.

## Comandi

```
npm install
npm run build          # crea public/app.js e worker/static.js
npx wrangler deploy    # pubblica su Cloudflare
```

Le chiavi segrete (VAPID_PRIVATE_KEY) sono salvate come secret del worker su Cloudflare, non nel codice.
La configurazione Firebase in `src/config.js` è pubblica per natura: identifica solo il progetto.
