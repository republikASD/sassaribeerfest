document.querySelectorAll('.btn-buy').forEach((button) => {
  button.addEventListener('click', async () => {
    const ticketType = button.dataset.ticket;
    const qtySelect = document.getElementById(`qty-${ticketType}`);
    const quantity = parseInt(qtySelect.value, 10);
    const errorEl = document.getElementById('error-message');

    const daySelect = document.getElementById(`day-${ticketType}`);
    const day = daySelect ? daySelect.value : null;

    errorEl.hidden = true;
    button.disabled = true;
    const originalText = button.textContent;
    button.textContent = 'Attendere...';

    try {
      const response = await fetch('/create-checkout-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticketType, quantity, day }),
      });

      const data = await response.json();

      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Errore imprevisto.');
      }

      window.location.href = data.url;
    } catch (err) {
      errorEl.textContent = err.message || 'Non è stato possibile avviare il pagamento. Riprova tra poco.';
      errorEl.hidden = false;
      button.disabled = false;
      button.textContent = originalText;
    }
  });
});
