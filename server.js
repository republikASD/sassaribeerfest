// Sassari Beer Fest — backend Stripe Checkout dinamico + biglietto via email con QR code
require('dotenv').config();
const express = require('express');
const Stripe = require('stripe');
const QRCode = require('qrcode');
const crypto = require('crypto');
const { Redis } = require('@upstash/redis');

const app = express();
const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

const PORT = process.env.PORT || 4242;
const DOMAIN = process.env.PUBLIC_DOMAIN || `http://localhost:${PORT}`;

// Catalogo biglietti — unica fonte di verità per prezzi e nomi.
// Modifica qui se cambiano prezzi o aggiungi tipologie.
const TICKETS = {
  giornaliero: {
    name: 'Beer Pass — Giornaliero',
    description: 'Ingresso valido per un giorno a scelta del Sassari Beer Fest, con 3 birre comprese',
    amount: 1500, // in centesimi
  },
  tre_giorni: {
    name: 'Beer Pass — 3 Giorni',
    description: 'Ingresso valido per tutti e 3 i giorni del Sassari Beer Fest, con 3 birre comprese ogni giorno',
    amount: 4000,
  },
};

const DAY_LABELS = {
  '1': 'Giorno 1 — Giovedì 1 Ottobre',
  '2': 'Giorno 2 — Venerdì 2 Ottobre',
  '3': 'Giorno 3 — Sabato 3 Ottobre',
};

// Capienza massima per ciascun giorno del festival.
// Modifica questi numeri se cambia la capienza del luogo.
const CAPACITY_PER_DAY = {
  '1': 2000,
  '2': 2000,
  '3': 2000,
};

// Birre incluse in ciascun tipo di biglietto (usate dal lettore QR al banco birre).
// Per il pass 3 giorni, le 3 birre/giorno x 3 giorni sono conteggiate come un unico
// totale di 9, consumabile liberamente durante l'evento (più semplice da gestire al
// banco senza dover verificare ogni volta quale giorno sta usando il cliente).
const BIRRE_INCLUSE = {
  giornaliero: 3,
  tre_giorni: 9,
};

// Prezzo di una birra extra, oltre quelle incluse nel pass, pagata col credito
// ricaricato al banco. Modifica qui se cambia il prezzo.
const PREZZO_BIRRA_EXTRA_CENTS = 500; // €5,00

// Conteggio posti venduti e archivio biglietti — con salvataggio permanente.
//
// Se le variabili UPSTASH_REDIS_REST_URL e UPSTASH_REDIS_REST_TOKEN sono
// configurate, i dati vengono salvati su un piccolo database esterno gratuito
// (Upstash Redis), che NON si azzera mai, nemmeno se il server Render si
// riavvia o viene rifatto il deploy — fondamentale per non perdere mai il
// conteggio dei biglietti venduti durante l'evento.
//
// Se quelle variabili non sono presenti (es. mentre sviluppi in locale senza
// configurarle), il sito continua a funzionare usando solo la memoria, con lo
// stesso comportamento di prima (si azzera ad ogni riavvio). Vedi il README
// per le istruzioni su come creare il database gratuito.
const usingPersistentStore = Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);

const redis = usingPersistentStore
  ? new Redis({
      url: process.env.UPSTASH_REDIS_REST_URL,
      token: process.env.UPSTASH_REDIS_REST_TOKEN,
    })
  : null;

console.log(
  usingPersistentStore
    ? 'Conteggio biglietti: salvataggio permanente su Upstash Redis attivo.'
    : 'Conteggio biglietti: ATTENZIONE, in memoria soltanto (si azzera ad ogni riavvio). Configura Upstash per renderlo permanente — vedi README.'
);

// Fallback in memoria, usato solo se Upstash non è configurato.
const memorySoldPerDay = { '1': 0, '2': 0, '3': 0 };
const memoryTickets = new Map();

async function getSoldForDay(day) {
  if (usingPersistentStore) {
    const value = await redis.get(`sold:day:${day}`);
    return Number(value) || 0;
  }
  return memorySoldPerDay[day];
}

async function addSoldForDay(day, qty) {
  if (usingPersistentStore) {
    await redis.incrby(`sold:day:${day}`, qty);
  } else {
    memorySoldPerDay[day] += qty;
  }
}

async function remainingSeats(day) {
  const sold = await getSoldForDay(day);
  return CAPACITY_PER_DAY[day] - sold;
}

async function saveTicket(code, data) {
  if (usingPersistentStore) {
    await redis.set(`ticket:${code}`, JSON.stringify(data));
  } else {
    memoryTickets.set(code, data);
  }
}

async function getTicket(code) {
  if (usingPersistentStore) {
    const raw = await redis.get(`ticket:${code}`);
    if (!raw) return null;
    return typeof raw === 'string' ? JSON.parse(raw) : raw;
  }
  return memoryTickets.get(code) || null;
}

async function markTicketUsed(code, ticket) {
  ticket.usato = true;
  if (usingPersistentStore) {
    await redis.set(`ticket:${code}`, JSON.stringify(ticket));
  }
  // Nel caso in memoria, l'oggetto è già lo stesso riferimento nella Map: nessuna azione ulteriore.
}

// Invio email via SendGrid (API HTTPS, porta 443) invece che via SMTP.
// Alcuni hosting (Render compreso) bloccano le connessioni SMTP dirette in uscita
// per prevenire lo spam, indipendentemente dalla porta usata: passando a una API
// via HTTPS aggiriamo del tutto il problema, perché è lo stesso tipo di traffico
// di una normale visita a un sito web.
//
// Richiede un account gratuito SendGrid con un "Single Sender" verificato
// (il tuo indirizzo email) — vedi la sezione 1b del README.
async function sendEmail({ to, subject, html, attachments = [] }) {
  const payload = {
    personalizations: [{ to: [{ email: to }] }],
    from: { email: process.env.SENDER_EMAIL, name: 'Sassari Beer Fest' },
    subject,
    content: [{ type: 'text/html', value: html }],
  };

  if (attachments.length) {
    payload.attachments = attachments.map((a) => ({
      content: a.content.toString('base64'),
      filename: a.filename,
      type: a.type || 'application/octet-stream',
      disposition: a.cid ? 'inline' : 'attachment',
      content_id: a.cid,
    }));
  }

  const response = await fetch('https://api.sendgrid.com/v3/mail/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.SENDGRID_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`SendGrid ha risposto con errore ${response.status}: ${errorText}`);
  }
}

async function sendTicketEmail({ toEmail, nomeCliente, dataNascita, ticketType, day, quantity }) {
  const ticket = TICKETS[ticketType];
  const dayLabel = ticketType === 'giornaliero' && day ? DAY_LABELS[day] : null;

  const emailsSent = [];

  // Per ogni unità acquistata generiamo un QR code univoco e un'email separata,
  // così ogni ingresso ha un codice diverso da validare.
  for (let i = 0; i < quantity; i++) {
    const ticketCode = crypto.randomUUID();
    await saveTicket(ticketCode, {
      usato: false,
      tipo: ticketType,
      giorno: day || null,
      email: toEmail,
      nome: nomeCliente || null,
      dataNascita: dataNascita || null,
      birreIncluse: BIRRE_INCLUSE[ticketType] || 0,
      birreUsate: 0,
      creditoCents: 0,
    });

    const qrDataUrl = await QRCode.toDataURL(ticketCode, { width: 320, margin: 2 });
    const qrBase64 = qrDataUrl.split(',')[1];

    const html = `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h1 style="color:#12203a;">Sassari Beer Fest</h1>
        <h2 style="color:#b5651d;">${ticket.name}</h2>
        ${nomeCliente ? `<p><strong>Intestato a:</strong> ${nomeCliente}</p>` : ''}
        ${dataNascita ? `<p><strong>Data di nascita:</strong> ${dataNascita}</p>` : ''}
        ${dayLabel ? `<p><strong>${dayLabel}</strong></p>` : '<p><strong>Valido tutti e 3 i giorni</strong></p>'}
        <p>Mostra questo QR code all'ingresso:</p>
        <img src="cid:qrcode" alt="QR code biglietto" style="width:240px;height:240px;" />
        <p style="font-size:12px;color:#888;">Codice biglietto: ${ticketCode}</p>
        <p style="margin-top:24px;padding:12px;background:#fdf3e3;border-left:3px solid #d4a02a;font-size:14px;">
          ⚠️ L'ingresso è riservato ai maggiorenni. Presentati con un documento d'identità valido: verrà controllato all'ingresso.
        </p>
        <p style="margin-top:16px;font-size:13px;color:#888;">
          Non trovi questa email? Controlla anche nella cartella Spam/Posta indesiderata.
        </p>
        <p style="margin-top:24px;">Ti aspettiamo!</p>
      </div>
    `;

    await sendEmail({
      to: toEmail,
      subject: `Il tuo Beer Pass — Sassari Beer Fest`,
      html,
      attachments: [
        {
          filename: 'qrcode.png',
          content: Buffer.from(qrBase64, 'base64'),
          cid: 'qrcode',
          type: 'image/png',
        },
      ],
    });

    emailsSent.push(ticketCode);
  }

  return emailsSent;
}

async function sendDailySummaryEmail() {
  const to = process.env.SUMMARY_EMAIL_TO || process.env.SENDER_EMAIL;

  const rowsData = await Promise.all(
    ['1', '2', '3'].map(async (day) => {
      const venduti = await getSoldForDay(day);
      const rimanenti = CAPACITY_PER_DAY[day] - venduti;
      return { day, venduti, rimanenti };
    })
  );

  const rows = rowsData
    .map(
      ({ day, venduti, rimanenti }) => `<tr>
        <td style="padding:6px 12px;border-bottom:1px solid #eee;">${DAY_LABELS[day]}</td>
        <td style="padding:6px 12px;border-bottom:1px solid #eee;text-align:right;">${venduti}</td>
        <td style="padding:6px 12px;border-bottom:1px solid #eee;text-align:right;">${rimanenti}</td>
      </tr>`
    )
    .join('');

  const html = `
    <div style="font-family: sans-serif; max-width: 520px; margin: 0 auto;">
      <h1 style="color:#12203a;">Sassari Beer Fest — Riepilogo vendite</h1>
      <p style="color:#888;font-size:13px;">Aggiornato al ${new Date().toLocaleString('it-IT', { timeZone: 'Europe/Rome' })}</p>
      <table style="width:100%;border-collapse:collapse;margin-top:16px;">
        <thead>
          <tr>
            <th style="text-align:left;padding:6px 12px;border-bottom:2px solid #12203a;">Giorno</th>
            <th style="text-align:right;padding:6px 12px;border-bottom:2px solid #12203a;">Venduti</th>
            <th style="text-align:right;padding:6px 12px;border-bottom:2px solid #12203a;">Posti rimanenti</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
  `;

  await sendEmail({
    to,
    subject: `Riepilogo vendite Sassari Beer Fest — ${new Date().toLocaleDateString('it-IT')}`,
    html,
  });
}

// La rotta webhook richiede il body "grezzo" (non JSON-parsato) per poter verificare
// la firma di Stripe, quindi va dichiarata PRIMA di express.json().
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
  const sig = req.headers['stripe-signature'];
  let event;

  try {
    event = stripe.webhooks.constructEvent(req.body, sig, process.env.STRIPE_WEBHOOK_SECRET);
  } catch (err) {
    console.error('Firma webhook non valida:', err.message);
    return res.status(400).send(`Webhook Error: ${err.message}`);
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const email = session.customer_details?.email;
    const { ticketType, day, quantity } = session.metadata || {};
    const qty = parseInt(quantity, 10) || 1;

    // Il nome e la data di nascita del cliente arrivano come "custom field" del Checkout Stripe.
    const nomeField = (session.custom_fields || []).find((f) => f.key === 'nome_cliente');
    const nomeCliente = nomeField?.text?.value || null;
    const dataNascitaField = (session.custom_fields || []).find((f) => f.key === 'data_nascita');
    const dataNascita = dataNascitaField?.text?.value || null;

    // Aggiorniamo il conteggio posti venduti per il/i giorno/i interessato/i.
    if (ticketType === 'tre_giorni') {
      await Promise.all(['1', '2', '3'].map((d) => addSoldForDay(d, qty)));
    } else if (ticketType === 'giornaliero' && day) {
      await addSoldForDay(day, qty);
    }

    if (email && ticketType) {
      try {
        await sendTicketEmail({
          toEmail: email,
          nomeCliente,
          dataNascita,
          ticketType,
          day,
          quantity: qty,
        });
        console.log(`Biglietto/i inviati a ${email}`);
      } catch (err) {
        console.error('Errore invio email biglietto:', err.message);
      }
    }
  }

  res.json({ received: true });
});

app.use(express.static('public'));
app.use(express.json());

app.post('/create-checkout-session', async (req, res) => {
  try {
    const { ticketType, quantity, day } = req.body;
    const ticket = TICKETS[ticketType];

    if (!ticket) {
      return res.status(400).json({ error: 'Tipo di biglietto non valido.' });
    }

    const qty = Number.isInteger(quantity) && quantity > 0 && quantity <= 10 ? quantity : 1;

    // Controllo capienza prima di aprire il pagamento, per non vendere oltre il limite.
    if (ticketType === 'giornaliero') {
      if (!day || !DAY_LABELS[day]) {
        return res.status(400).json({ error: 'Giorno non valido.' });
      }
      if ((await remainingSeats(day)) < qty) {
        return res.status(409).json({ error: `Posti esauriti per ${DAY_LABELS[day]}.` });
      }
    } else if (ticketType === 'tre_giorni') {
      const [r1, r2, r3] = await Promise.all([remainingSeats('1'), remainingSeats('2'), remainingSeats('3')]);
      const minRemaining = Math.min(r1, r2, r3);
      if (minRemaining < qty) {
        return res.status(409).json({ error: 'Posti esauriti per il pass 3 giorni.' });
      }
    }

    // Per il pass giornaliero il cliente sceglie il giorno; lo aggiungiamo al nome
    // del prodotto così risulta chiaro sia nel checkout che nella ricevuta.
    let productName = ticket.name;
    if (ticketType === 'giornaliero' && day && DAY_LABELS[day]) {
      productName = `${ticket.name} — ${DAY_LABELS[day]}`;
    }

    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [
        {
          price_data: {
            currency: 'eur',
            product_data: {
              name: productName,
              description: ticket.description,
            },
            unit_amount: ticket.amount,
          },
          quantity: qty,
        },
      ],
      // Chiediamo nome/cognome e data di nascita, così il biglietto risulta nominativo
      // e possiamo verificare l'età all'ingresso (controllo documento in loco).
      custom_fields: [
        {
          key: 'nome_cliente',
          label: { type: 'custom', custom: 'Nome e Cognome (per il biglietto)' },
          type: 'text',
          optional: false,
        },
        {
          key: 'data_nascita',
          label: { type: 'custom', custom: 'Data di nascita (GG/MM/AAAA)' },
          type: 'text',
          text: { minimum_length: 8, maximum_length: 10 },
          optional: false,
        },
      ],
      metadata: {
        ticketType,
        day: day || '',
        quantity: String(qty),
      },
      success_url: `${DOMAIN}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${DOMAIN}/index.html`,
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error('Errore creazione sessione Stripe:', err.message);
    res.status(500).json({ error: 'Errore nella creazione del pagamento. Riprova più tardi.' });
  }
});

// --- Endpoint per lo staff al banco (birre e ricariche) ---
// Tutti protetti dalla stessa password ADMIN_SECRET, passata come "secret".

function checkStaffAuth(req, res) {
  const secret = req.query.secret || req.body?.secret;
  if (secret !== process.env.ADMIN_SECRET) {
    res.status(403).json({ error: 'Non autorizzato.' });
    return false;
  }
  return true;
}

// Restituisce i dettagli di un biglietto: nome, tipo, birre rimanenti, credito.
app.get('/staff/ticket-info', async (req, res) => {
  if (!checkStaffAuth(req, res)) return;

  const ticket = await getTicket(req.query.code);
  if (!ticket) {
    return res.status(404).json({ error: 'Biglietto non trovato.' });
  }
  res.json({ ok: true, ticket });
});

// Segna una birra come servita: scala prima dalle birre incluse nel pass,
// poi (se esaurite) dal credito ricaricato, al prezzo di una birra extra.
app.post('/staff/serve-beer', async (req, res) => {
  if (!checkStaffAuth(req, res)) return;

  const { code } = req.body;
  const ticket = await getTicket(code);
  if (!ticket) {
    return res.status(404).json({ error: 'Biglietto non trovato.' });
  }

  if (ticket.birreUsate < ticket.birreIncluse) {
    ticket.birreUsate += 1;
  } else if (ticket.creditoCents >= PREZZO_BIRRA_EXTRA_CENTS) {
    ticket.creditoCents -= PREZZO_BIRRA_EXTRA_CENTS;
  } else {
    return res.status(409).json({
      error: 'Birre incluse esaurite e credito insufficiente per una birra extra.',
      ticket,
    });
  }

  await saveTicket(code, ticket);
  res.json({ ok: true, ticket });
});

// Aggiunge credito al biglietto (il cliente paga in contanti/carta al banco ricariche).
app.post('/staff/recharge', async (req, res) => {
  if (!checkStaffAuth(req, res)) return;

  const { code, importoEuro } = req.body;
  const importo = Number(importoEuro);
  if (!importo || importo <= 0) {
    return res.status(400).json({ error: 'Importo non valido.' });
  }

  const ticket = await getTicket(code);
  if (!ticket) {
    return res.status(404).json({ error: 'Biglietto non trovato.' });
  }

  ticket.creditoCents += Math.round(importo * 100);
  await saveTicket(code, ticket);
  res.json({ ok: true, ticket });
});

// Endpoint semplice per verificare/validare un biglietto all'ingresso.
// Uso: GET /verify-ticket?code=XXXX  → segna il biglietto come usato se è la prima volta.
app.get('/verify-ticket', async (req, res) => {
  const { code } = req.query;
  const ticket = await getTicket(code);

  if (!ticket) {
    return res.status(404).json({ valid: false, message: 'Biglietto non trovato.' });
  }
  if (ticket.usato) {
    return res.status(409).json({ valid: false, message: 'Biglietto già utilizzato.' });
  }

  await markTicketUsed(code, ticket);
  res.json({ valid: true, message: 'Biglietto valido — ingresso consentito.', dettagli: ticket });
});

// Invia l'email di riepilogo vendite. Protetto da una password semplice (ADMIN_SECRET)
// così solo tu puoi attivarlo. Pensato per essere richiamato una volta al giorno da un
// servizio esterno gratuito di cron (es. cron-job.org) — vedi il README per la configurazione.
app.get('/send-daily-summary', async (req, res) => {
  if (req.query.secret !== process.env.ADMIN_SECRET) {
    return res.status(403).json({ error: 'Non autorizzato.' });
  }

  try {
    await sendDailySummaryEmail();
    res.json({ sent: true });
  } catch (err) {
    console.error('Errore invio riepilogo giornaliero:', err.message);
    res.status(500).json({ error: 'Errore nell\'invio del riepilogo.' });
  }
});

// Endpoint di test per verificare l'invio email SENZA dover fare un pagamento vero.
// Protetto dalla stessa password ADMIN_SECRET. Utile solo per il debug.
app.get('/test-email', async (req, res) => {
  if (req.query.secret !== process.env.ADMIN_SECRET) {
    return res.status(403).json({ error: 'Non autorizzato.' });
  }
  const to = req.query.to || process.env.SENDER_EMAIL;

  try {
    await sendEmail({
      to,
      subject: 'Test invio email — Sassari Beer Fest',
      html: '<p>Questa è una mail di prova per verificare l\'invio via SendGrid.</p>',
    });
    res.json({ sent: true });
  } catch (err) {
    console.error('Errore test email:', err.message);
    res.status(500).json({
      error: err.message,
      senderEmailUsato: JSON.stringify(process.env.SENDER_EMAIL),
    });
  }
});

app.listen(PORT, () => {
  console.log(`Sassari Beer Fest server attivo su ${DOMAIN}`);
});
