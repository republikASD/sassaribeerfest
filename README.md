# Sassari Beer Fest — Sito con Stripe integrato

Sito per la vendita dei Beer Pass del Sassari Beer Fest, con checkout dinamico gestito tramite le API di Stripe.

## Cosa include

- `public/index.html` + `styles.css` + `script.js` — pagina dell'evento con i due Beer Pass (Giornaliero €15, 3 Giorni €40)
- `public/success.html` — pagina mostrata dopo un pagamento riuscito
- `server.js` — backend Node/Express che crea le sessioni di Stripe Checkout in tempo reale
- `.env.example` — modello per le variabili d'ambiente (chiave segreta Stripe)

## 1. Configurazione in locale

1. Assicurati di avere [Node.js](https://nodejs.org) installato (versione 18 o superiore).
2. Apri il terminale nella cartella del progetto e installa le dipendenze:

   ```
   npm install
   ```

3. Copia `.env.example` in un nuovo file chiamato `.env`:

   ```
   cp .env.example .env
   ```

4. Apri `.env` e completa i valori (vedi sezioni 1b e 1c qui sotto per Gmail e webhook Stripe).

5. Avvia il server:

   ```
   npm start
   ```

6. Apri il browser su `http://localhost:4242` — il sito è online in locale e i pulsanti "Acquista" ti porteranno al vero Stripe Checkout (in modalità test se usi una chiave `sk_test_`).

## 1b. Configurare l'invio email da Gmail/Google Workspace

I biglietti vengono inviati automaticamente via email dal tuo indirizzo Gmail/Workspace, usando una "Password per le app" (più sicura della password normale, e revocabile in ogni momento).

1. Vai su [myaccount.google.com/security](https://myaccount.google.com/security) e assicurati che la **Verifica in due passaggi** sia attiva (obbligatoria per generare la password per le app)
2. Vai su [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords)
3. Crea una nuova password per le app (dai un nome tipo "Sassari Beer Fest")
4. Copia la password di 16 caratteri generata
5. Inseriscila come `GMAIL_APP_PASSWORD` nel tuo `.env` (o nelle variabili d'ambiente di Render), insieme a `GMAIL_USER` con il tuo indirizzo email completo

## 1c. Configurare il webhook Stripe

Il webhook è ciò che avvisa il server quando un pagamento va a buon fine, permettendo l'invio automatico del biglietto.

1. Vai su [dashboard.stripe.com/webhooks](https://dashboard.stripe.com/webhooks)
2. Clicca **Add endpoint**
3. Come URL inserisci: `https://IL-TUO-DOMINIO/webhook` (es. `https://sassaribeerfest.onrender.com/webhook` — devi prima aver pubblicato il sito, vedi sezione 3)
4. In **Select events to listen to**, cerca e seleziona `checkout.session.completed`
5. Clicca **Add endpoint**
6. Nella pagina dell'endpoint appena creato, clicca **Reveal** sotto "Signing secret" e copia il valore (inizia con `whsec_...`)
7. Inseriscilo come `STRIPE_WEBHOOK_SECRET` nelle variabili d'ambiente di Render

⚠️ Il webhook va configurato **dopo** aver pubblicato il sito su Render (serve l'URL pubblico reale).

## 2. Modificare prezzi o biglietti

Tutti i tipi di biglietto e i prezzi sono definiti in un unico punto, in `server.js`, nell'oggetto `TICKETS`. Per cambiare un prezzo o aggiungere una nuova tipologia (es. "VIP"), modifica solo quella sezione — non serve toccare il frontend per i prezzi.

## 3. Pubblicare il sito online

Il sito ha bisogno di un server attivo (per via del backend che parla con Stripe), quindi non basta un hosting statico come GitHub Pages. Opzioni consigliate, entrambe gratuite per iniziare:

### Render.com (più semplice)
1. Crea un repository Git con questi file (GitHub è la scelta più comune).
2. Su [render.com](https://render.com), crea un nuovo "Web Service" collegato al repository.
3. Imposta il comando di build su `npm install` e il comando di avvio su `npm start`.
4. Nelle variabili d'ambiente del servizio, aggiungi:
   - `STRIPE_SECRET_KEY`
   - `PUBLIC_DOMAIN` (l'URL che Render ti assegna, es. `https://sassari-beer-fest.onrender.com`, senza slash finale)
   - `GMAIL_USER`
   - `GMAIL_APP_PASSWORD`
   - `STRIPE_WEBHOOK_SECRET` (da aggiungere dopo aver configurato il webhook — vedi sezione 1c)

### Railway.app
Stesso principio di Render: collega il repository, imposta le variabili d'ambiente, Railway rileva automaticamente Node.js.

## 4. Passare dai pagamenti di test a quelli reali

Finché usi una chiave che inizia con `sk_test_`, nessun soldo reale viene mosso — utile per fare prove con le [carte di test di Stripe](https://docs.stripe.com/testing). Quando sei pronto a incassare pagamenti veri:

1. Attiva il tuo account Stripe (verifica identità/azienda, se non l'hai già fatto).
2. Sostituisci `STRIPE_SECRET_KEY` nel tuo hosting con la chiave che inizia con `sk_live_`.
3. Ricrea anche il webhook (sezione 1c) usando la modalità Live di Stripe, non quella di test — il signing secret è diverso tra le due modalità.

## 5. Verificare i biglietti all'ingresso

Ogni biglietto emesso ha un codice univoco. Per validarlo all'ingresso, apri (da telefono o tablet, con connessione internet) questo indirizzo, sostituendo il codice con quello scansionato dal QR:

```
https://IL-TUO-DOMINIO/verify-ticket?code=IL-CODICE-DEL-QR
```

La risposta dice se il biglietto è valido, già usato, o inesistente, e segna automaticamente come "usato" il biglietto al primo controllo.

⚠️ Questo sistema tiene i biglietti in memoria: se il server Render si riavvia (capita di tanto in tanto sul piano gratuito, o ad ogni nuovo deploy), l'elenco dei biglietti già usati si azzera. Per un controllo affidabile su grandi numeri conviene, più avanti, collegare un vero database — se ti serve, possiamo aggiungerlo.


## Nota di sicurezza

Non condividere mai la chiave segreta Stripe (`sk_...`) via email, chat o codice pubblico. Va inserita solo come variabile d'ambiente, mai scritta direttamente nei file del progetto.
