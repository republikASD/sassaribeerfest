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

## 1b. Configurare l'invio email (SendGrid)

I biglietti vengono inviati automaticamente via email usando **SendGrid**, un servizio gratuito (100 email/giorno) che invia via API HTTPS. Questo evita i blocchi che alcuni hosting (Render compreso) applicano alle connessioni email dirette (SMTP), indipendentemente da quale account email si usi.

### 1. Crea un account gratuito
Vai su **[signup.sendgrid.com](https://signup.sendgrid.com)** e registrati.

### 2. Verifica il tuo indirizzo come "Single Sender"
Questo passaggio dice a SendGrid che sei davvero il proprietario dell'indirizzo email da cui vuoi inviare i biglietti (basta il tuo indirizzo, non serve possedere un dominio):

1. Nella dashboard SendGrid, vai su **Settings → Sender Authentication**
2. Cerca **"Single Sender Verification"** e clicca **"Get Started"** (o **"Create New Sender"**)
3. Compila il modulo con il tuo nome, il tuo indirizzo email (es. la tua Gmail/Workspace) e un indirizzo postale (richiesto dalle normative anti-spam, va bene anche quello di casa/associazione)
4. Clicca **"Create"**
5. Controlla la posta di quell'indirizzo: arriva un'email di conferma da SendGrid — clicca il link per verificare

### 3. Crea una chiave API
1. Vai su **Settings → API Keys**
2. Clicca **"Create API Key"**
3. Dai un nome (es. `Sassari Beer Fest`), permessi **"Full Access"** (o almeno "Mail Send")
4. Clicca **"Create & View"**
5. Copia subito la chiave (inizia con `SG.`) — SendGrid la mostra una sola volta

### 4. Aggiungi le variabili su Render
Nel tuo Web Service → Environment:

| Key | Value |
|---|---|
| `SENDGRID_API_KEY` | la chiave `SG....` appena copiata |
| `SENDER_EMAIL` | lo stesso indirizzo email verificato al punto 2 |

Salva — da questo momento l'invio email funziona in modo affidabile, indipendentemente da eventuali blocchi di rete sull'hosting.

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
   - `SENDGRID_API_KEY`
   - `SENDER_EMAIL`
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

⚠️ Questo sistema tiene i biglietti in memoria per impostazione predefinita: se il server Render si riavvia, l'elenco dei biglietti già usati si azzera. Vedi la sezione 7 per collegare un database gratuito e risolvere definitivamente il problema.

## 5b. Banco birre e ricariche (per lo staff)

Sono due pagine separate, pensate per due postazioni fisiche diverse (o due persone diverse) durante l'evento. Entrambe da telefono o tablet (con connessione internet), password = valore di `ADMIN_SECRET`.

### Banco Birre
```
https://sassaribeerfest.onrender.com/staff-birre.html
```
Chi lavora qui **scansiona il QR code del cliente** (o inserisce il codice a mano) e vede subito nome, birre incluse rimanenti e credito extra — poi conferma con un tocco su **"Conferma — Servi 1 birra"**, che scala prima dalle birre incluse nel pass, poi (se esaurite) dal credito, al prezzo di una birra extra (attualmente €5, modificabile in `server.js` nella costante `PREZZO_BIRRA_EXTRA_CENTS`). La conferma esplicita evita che una scansione accidentale o una prova ripetuta scali birre/credito per errore.

### Banco Ricariche
```
https://sassaribeerfest.onrender.com/staff-ricariche.html
```
Chi lavora qui **cerca il biglietto (scansione o codice manuale) e aggiunge credito** quando il cliente vuole comprare birre oltre a quelle incluse nel pass. Questa pagina non serve birre, solo ricariche.

Ogni Beer Pass Giornaliero include 3 birre; il Pass 3 Giorni ne include 9 in totale (3 al giorno x 3 giorni), consumabili liberamente durante l'evento senza vincolo di giorno specifico.


## 6. Capienza massima e riepilogo vendite giornaliero

Il sito blocca automaticamente la vendita quando si raggiunge la capienza massima impostata per ciascun giorno (attualmente 2000 posti/giorno — modificabile in `server.js` nell'oggetto `CAPACITY_PER_DAY`). Il Beer Pass 3 Giorni consuma un posto da tutti e 3 i giorni contemporaneamente.

⚠️ Anche questo conteggio vive in memoria per impostazione predefinita e si azzera se il servizio si riavvia. Vedi la sezione 7 per renderlo permanente con un database gratuito.

Per ricevere un'email di riepilogo automatica ogni giorno con i posti venduti/rimanenti per ciascuna giornata:

### 1. Aggiungi le variabili su Render
- `ADMIN_SECRET` — inventa una password lunga e casuale (serve a impedire che chiunque possa attivare il riepilogo)
- `SUMMARY_EMAIL_TO` — l'indirizzo dove vuoi ricevere il riepilogo (se lo lasci vuoto, userà `SENDER_EMAIL`)

### 2. Configura un promemoria automatico gratuito
Il sito da solo non "si ricorda" di inviare l'email ogni giorno — serve un servizio esterno gratuito che lo richiami una volta al giorno. Il più semplice è [cron-job.org](https://cron-job.org):

1. Crea un account gratuito su [cron-job.org](https://cron-job.org)
2. Crea un nuovo cron job con questo URL (sostituendo `LA-TUA-PASSWORD` con il valore che hai messo in `ADMIN_SECRET`):
   ```
   https://sassaribeerfest.onrender.com/send-daily-summary?secret=LA-TUA-PASSWORD
   ```
3. Imposta l'orario che preferisci (es. ogni giorno alle 20:00)
4. Salva

Da quel momento riceverai un'email di riepilogo automatica ogni giorno all'orario scelto.

## 7. Non perdere mai il conteggio dei biglietti (database gratuito)

Per impostazione predefinita, il conteggio dei posti venduti, i biglietti emessi e le birre/crediti al banco vengono tenuti in memoria — comodo per iniziare, ma si azzera se il server Render si riavvia (capita ad ogni redeploy). Per un evento reale, conviene collegare un piccolo database gratuito che conserva tutto per sempre. La buona notizia: **puoi crearlo direttamente su Render, senza bisogno di registrarti altrove.**

### 1. Crea il database
1. Sulla dashboard di Render, clicca **"New"** (di solito in alto) → cerca **"Key Value"** (il database Redis di Render)
2. Dai un nome, es. `sassari-beer-fest-db`
3. Scegli il piano **Free**
4. Crea

### 2. Collega il database al tuo Web Service
Questo è il passaggio più importante — un database creato da solo non basta, va **collegato**:
1. Vai sul tuo Web Service **sassaribeerfest** → **Environment**
2. Cerca un'opzione per collegare una risorsa Render esistente (es. **"Add from Render Resource"**, o simile) e seleziona il database appena creato
3. Se questa opzione non è disponibile nella tua versione dell'interfaccia, vai invece sulla pagina del database **sassari-beer-fest-db** stesso, cerca la sezione **"Connect"** o **"Info"**, e copia la stringa **"Internal Connection String"** (inizia con `redis://` o `rediss://`)
4. Torna sul Web Service → Environment → **Add Environment Variable** → Key: `REDIS_URL`, Value: la stringa copiata

### 3. Salva
Render farà un nuovo deploy automatico. Da questo momento, il conteggio biglietti, le birre e i crediti vengono salvati in modo permanente, anche se il server si riavvia o viene rifatto un deploy.

⚠️ Il piano gratuito ("Free") del database Key Value di Render ha una capacità limitata (pochi MB), ma più che sufficiente per i dati di questo sito (poche migliaia di biglietti/numeri).

Se non colleghi questa variabile, il sito continua a funzionare normalmente, ma torna al comportamento in memoria (si azzera ad ogni riavvio).

## Nota di sicurezza

Non condividere mai la chiave segreta Stripe (`sk_...`) via email, chat o codice pubblico. Va inserita solo come variabile d'ambiente, mai scritta direttamente nei file del progetto.
