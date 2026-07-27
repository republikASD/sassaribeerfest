// Sassari Beer Fest — backend Stripe Checkout dinamico + biglietto via email con QR code
require('dotenv').config();
const express = require('express');
const Stripe = require('stripe');
const QRCode = require('qrcode');
const nodemailer = require('nodemailer');
const crypto = require('crypto');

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

// Archivio in memoria dei biglietti emessi, per la verifica all'ingresso.
// NOTA: su Render (piano free) questo si azzera ad ogni riavvio del servizio.
// Per un evento reale con molti biglietti conviene sostituirlo con un vero database
// (es. una piccola tabella Postgres su Render, o Airtable/Google Sheet via API).
const issuedTickets = new Map(); // codice -> { usato: bool, tipo, giorno, email }

// Configurazione trasporto email via Gmail / Google Workspace.
// Richiede una "Password per le app" generata dall'account Google (non la password normale).
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

async function sendTicketEmail({ toEmail, ticketType, day, quantity }) {
  const ticket = TICKETS[ticketType];
  const dayLabel = ticketType === 'giornaliero' && day ? DAY_LABELS[day] : null;

  const emailsSent = [];

  // Per ogni unità acquistata generiamo un QR code univoco e un'email separata,
  // così ogni ingresso ha un codice diverso da validare.
  for (let i = 0; i < quantity; i++) {
    const ticketCode = crypto.randomUUID();
    issuedTickets.set(ticketCode, {
      usato: false,
      tipo: ticketType,
      giorno: day || null,
      email: toEmail,
    });

    const qrDataUrl = await QRCode.toDataURL(ticketCode, { width: 320, margin: 2 });
    const qrBase64 = qrDataUrl.split(',')[1];

    const html = `
      <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
        <h1 style="color:#12203a;">Sassari Beer Fest</h1>
        <h2 style="color:#b5651d;">${ticket.name}</h2>
        ${dayLabel ? `<p><strong>${dayLabel}</strong></p>` : '<p><strong>Valido tutti e 3 i giorni</strong></p>'}
        <p>Mostra questo QR code all'ingresso:</p>
        <img src="cid:qrcode" alt="QR code biglietto" style="width:240px;height:240px;" />
        <p style="font-size:12px;color:#888;">Codice biglietto: ${ticketCode}</p>
        <p style="margin-top:24px;">Ti aspettiamo!</p>
      </div>
    `;

    await transporter.sendMail({
      from: `"Sassari Beer Fest" <${process.env.GMAIL_USER}>`,
      to: toEmail,
      subject: `Il tuo Beer Pass — Sassari Beer Fest`,
      html,
      attachments: [
        {
          filename: 'qrcode.png',
          content: Buffer.from(qrBase64, 'base64'),
          cid: 'qrcode',
        },
      ],
    });

    emailsSent.push(ticketCode);
  }

  return emailsSent;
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

    if (email && ticketType) {
      try {
        await sendTicketEmail({
          toEmail: email,
          ticketType,
          day,
          quantity: parseInt(quantity, 10) || 1,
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

// Endpoint semplice per verificare/validare un biglietto all'ingresso.
// Uso: GET /verify-ticket?code=XXXX  → segna il biglietto come usato se è la prima volta.
app.get('/verify-ticket', (req, res) => {
  const { code } = req.query;
  const ticket = issuedTickets.get(code);

  if (!ticket) {
    return res.status(404).json({ valid: false, message: 'Biglietto non trovato.' });
  }
  if (ticket.usato) {
    return res.status(409).json({ valid: false, message: 'Biglietto già utilizzato.' });
  }

  ticket.usato = true;
  res.json({ valid: true, message: 'Biglietto valido — ingresso consentito.', dettagli: ticket });
});

app.listen(PORT, () => {
  console.log(`Sassari Beer Fest server attivo su ${DOMAIN}`);
});
