// Sassari Beer Fest — backend Stripe Checkout dinamico
require('dotenv').config();
const express = require('express');
const Stripe = require('stripe');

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

    const DAY_LABELS = {
      '1': 'Giorno 1 — Giovedì 1 Ottobre',
      '2': 'Giorno 2 — Venerdì 2 Ottobre',
      '3': 'Giorno 3 — Sabato 3 Ottobre',
    };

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
      success_url: `${DOMAIN}/success.html?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${DOMAIN}/index.html`,
    });

    res.json({ url: session.url });
  } catch (err) {
    console.error('Errore creazione sessione Stripe:', err.message);
    res.status(500).json({ error: 'Errore nella creazione del pagamento. Riprova più tardi.' });
  }
});

app.listen(PORT, () => {
  console.log(`Sassari Beer Fest server attivo su ${DOMAIN}`);
});
