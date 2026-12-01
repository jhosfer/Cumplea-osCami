// Hoja imprimible con el QR de todas las tarjetas.
(function () {
  const grid = document.querySelector('#qrGrid');
  const notice = document.querySelector('#sheetNotice');

  function say(text) {
    notice.hidden = !text;
    notice.textContent = text || '';
  }

  async function load() {
    let cards;
    if (Api.state === 'demo') {
      say('Vista de demostración: estos QR son de las tarjetas de ejemplo. Conecta Supabase en js/config.js para ver los reales.');
      cards = Api.demoCards;
    } else if (Api.state === 'lib-error') {
      say('No se pudo cargar la conexión con la base de datos. Revisa tu internet.');
      return;
    } else {
      const result = await Api.listCards();
      if (result.error) {
        console.error('listCards:', result.error);
        say('No se pudieron cargar las tarjetas.');
        return;
      }
      cards = result.data;
    }

    if (!cards.length) { say('Todavía no hay tarjetas. Crea alguna desde el panel.'); grid.setAttribute('aria-busy', 'false'); return; }

    const items = cards.map((card) => {
      const item = document.createElement('figure');
      item.className = 'qr-item';
      const canvas = document.createElement('canvas');
      canvas.className = 'qr-canvas';
      canvas.setAttribute('role', 'img');
      canvas.setAttribute('aria-label', `Código QR de la tarjeta ${card.title}`);
      QR.render(canvas, QR.cardLink(card.id), { size: 320 });
      const caption = document.createElement('figcaption');
      caption.textContent = card.title;
      item.append(canvas, caption);
      return item;
    });
    grid.replaceChildren(...items);
    grid.setAttribute('aria-busy', 'false');
  }

  load();
})();
