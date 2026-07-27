# Sassari Beer Fest — Sito con Stripe integrato

Sito per la vendita dei Beer Pass del Sassari Beer Fest, con checkout dinamico gestito tramite le API di Stripe.

## Cosa include

- `public/index.html` + `styles.css` + `script.js` — pagina dell'evento con i due Beer Pass (Giornaliero €25, 3 Giorni €60)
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

4. Apri `.env` e inserisci la tua **chiave segreta Stripe** (la trovi su [dashboard.stripe.com/apikeys](https://dashboard.stripe.com/apikeys), inizia con `sk_test_` in modalità test o `sk_live_` in produzione).

5. Avvia il server:

   ```
   npm start
   ```

6. Apri il browser su `http://localhost:4242` — il sito è online in locale e i pulsanti "Acquista" ti porteranno al vero Stripe Checkout (in modalità test se usi una chiave `sk_test_`).

## 2. Modificare prezzi o biglietti

Tutti i tipi di biglietto e i prezzi sono definiti in un unico punto, in `server.js`, nell'oggetto `TICKETS`. Per cambiare un prezzo o aggiungere una nuova tipologia (es. "VIP"), modifica solo quella sezione — non serve toccare il frontend per i prezzi.

## 3. Pubblicare il sito online

Il sito ha bisogno di un server attivo (per via del backend che parla con Stripe), quindi non basta un hosting statico come GitHub Pages. Opzioni consigliate, entrambe gratuite per iniziare:

### Render.com (più semplice)
1. Crea un repository Git con questi file (GitHub è la scelta più comune).
2. Su [render.com](https://render.com), crea un nuovo "Web Service" collegato al repository.
3. Imposta il comando di build su `npm install` e il comando di avvio su `npm start`.
4. Nelle variabili d'ambiente del servizio, aggiungi `STRIPE_SECRET_KEY` e `PUBLIC_DOMAIN` (quest'ultimo con l'URL che Render ti assegna, es. `https://sassari-beer-fest.onrender.com`).

### Railway.app
Stesso principio di Render: collega il repository, imposta le variabili d'ambiente, Railway rileva automaticamente Node.js.

## 4. Passare dai pagamenti di test a quelli reali

Finché usi una chiave che inizia con `sk_test_`, nessun soldo reale viene mosso — utile per fare prove con le [carte di test di Stripe](https://docs.stripe.com/testing). Quando sei pronto a incassare pagamenti veri:

1. Attiva il tuo account Stripe (verifica identità/azienda, se non l'hai già fatto).
2. Sostituisci `STRIPE_SECRET_KEY` nel tuo hosting con la chiave che inizia con `sk_live_`.

## Nota di sicurezza

Non condividere mai la chiave segreta Stripe (`sk_...`) via email, chat o codice pubblico. Va inserita solo come variabile d'ambiente, mai scritta direttamente nei file del progetto.
