// Página pública: muestra el mural de tarjetas que se "abren" al tocarlas.
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (selector) => document.querySelector(selector);
  const grid = $('#cards');
  const notice = $('#demoNotice');
  const counter = $('#cardCount');
  const allLink = $('#allLink');
  // ?c=<id>: es el link que abre el código QR de una tarjeta.
  const singleId = new URLSearchParams(window.location.search).get('c');

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---------- Personalización con el nombre ----------
  function applyHonoree() {
    const fromUrl = new URLSearchParams(window.location.search).get('para');
    const name = (fromUrl || cfg.HONOREE_NAME || '').trim().slice(0, 40);
    if (!name) return;
    const t = $('#heroTitle');
    if (!t) return;
    t.textContent = `¡Feliz cumpleaños, ${name}! 🎂`;
    document.title = `¡Feliz cumpleaños, ${name}! 🎂`;
  }

  // ---------- Tarjeta ----------
  function buildContent(card) {
    const content = el('div', 'card-content');
    if (card.name) content.append(el('div', 'card-name', card.name));
    if (card.message) content.append(el('p', 'card-message', card.message));

    // Foto que el admin mandó al carrusel (o descartó): no sale dentro de la tarjeta.
    const photoElsewhere = card.media_type === 'image' && !!card.photo_use && card.photo_use !== 'card';

    if (card.video_path && !photoElsewhere && Api.state === 'ready') {
      const url = Api.videoUrl(card.video_path);
      if (card.media_type === 'image') {
        const img = document.createElement('img');
        img.src = url;
        img.alt = `Foto de la felicitación: ${card.title}`;
        img.loading = 'lazy';
        img.decoding = 'async';
        content.append(img);
      } else {
        const video = document.createElement('video');
        video.controls = true;
        video.playsInline = true;
        video.preload = 'metadata';
        video.src = url;
        video.setAttribute('aria-label', `Video de felicitación: ${card.title}`);
        content.append(video);
      }
    } else if (!card.message) {
      // Solo se muestra el aviso cuando la tarjeta no tiene nada más que mostrar.
      const note = !photoElsewhere ? '🎥 La felicitación en video aparecerá aquí'
        : card.photo_use === 'carousel' ? '📸 Su foto está en el carrusel de la portada' : '💌 Con mucho cariño';
      content.append(el('div', 'empty-video', note));
    }
    return content;
  }

  function createCard(card, index) {
    const article = el('article', 'card');
    article.dataset.tone = String(index % 6);
    const bodyId = `card-body-${index}`;

    const toggle = el('button', 'card-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-controls', bodyId);
    const icon = el('span', 'card-icon', '💌');
    icon.setAttribute('aria-hidden', 'true');
    const title = el('span', 'card-title', card.title || `Sorpresa ${index + 1}`);
    const hint = el('span', 'card-hint', 'Toca para abrir');
    toggle.append(icon, title, hint);

    const body = el('div', 'card-body');
    body.id = bodyId;
    body.inert = true;
    const inner = el('div', 'card-body-inner');
    body.append(inner);

    let built = false;
    toggle.addEventListener('click', () => {
      const opening = !article.classList.contains('is-open');
      if (opening && !built) {
        // El video y su contenido se crean solo al abrir: así no se descargan
        // los videos de tarjetas que nadie ha abierto.
        inner.append(buildContent(card));
        built = true;
      }
      article.classList.toggle('is-open', opening);
      toggle.setAttribute('aria-expanded', String(opening));
      body.inert = !opening;
      hint.textContent = opening ? 'Toca para cerrar' : 'Toca para abrir';
      icon.textContent = opening ? '💖' : '💌';
      if (opening) {
        const r = toggle.getBoundingClientRect();
        window.Confetti.burst(r.left + r.width / 2, r.top + 30, 60);
      } else {
        body.querySelectorAll('video').forEach((v) => v.pause());
      }
    });

    article.append(toggle, body);
    return article;
  }

  // ---------- Estados de la lista ----------
  function setCount(n) {
    counter.textContent = n === 1 ? '1 sorpresa te espera' : `${n} sorpresas te esperan`;
  }

  function renderCards(cards) {
    grid.replaceChildren(...cards.map(createCard));
    grid.setAttribute('aria-busy', 'false');
    setCount(cards.length);
  }

  function renderMessage(text, withRetry) {
    const box = el('div', 'grid-message');
    box.append(el('p', '', text));
    if (withRetry) {
      const retry = el('button', 'btn', 'Reintentar');
      retry.type = 'button';
      retry.addEventListener('click', load);
      box.append(retry);
    }
    grid.replaceChildren(box);
    grid.setAttribute('aria-busy', 'false');
    counter.textContent = '';
  }

  // ---------- Una sola tarjeta (código QR) ----------
  function enterSingleMode() {
    document.body.classList.add('single-mode');
    grid.classList.add('is-single');
    $('#cardsHeading').textContent = 'Una sorpresa para ti 💌';
    $('#cardsIntro').textContent = 'Toca la tarjeta para abrirla.';
    const cta = $('#heroCta');
    if (cta) cta.textContent = 'Abrir mi sorpresa ↓';
    counter.textContent = '';
    allLink.hidden = false;
  }

  async function loadSingle() {
    enterSingleMode();
    if (Api.state === 'lib-error') {
      renderMessage('No se pudo cargar la conexión con la base de datos. Revisa tu internet e inténtalo de nuevo.', true);
      return;
    }
    if (Api.state === 'demo') notice.hidden = false;
    renderMessage('Cargando tu sorpresa…', false);
    grid.setAttribute('aria-busy', 'true');

    const { data, error } = await Api.getCard(singleId);
    if (error) {
      console.error('getCard:', error);
      renderMessage('No se pudo cargar la tarjeta. Inténtalo de nuevo en un momento.', true);
      return;
    }
    if (!data) {
      renderMessage('Esta tarjeta ya no existe o el código no es correcto.', false);
      return;
    }
    const node = createCard(data, 0);
    grid.replaceChildren(node);
    grid.setAttribute('aria-busy', 'false');
    counter.textContent = '';
    // Se abre sola para que el QR lleve directo a la sorpresa.
    window.setTimeout(() => node.querySelector('.card-toggle').click(), 700);
  }

  async function load() {
    if (singleId) { await loadSingle(); return; }
    grid.setAttribute('aria-busy', 'true');

    if (Api.state === 'demo') {
      notice.hidden = false;
      renderCards(Api.demoCards);
      return;
    }
    if (Api.state === 'lib-error') {
      renderMessage('No se pudo cargar la conexión con la base de datos. Revisa tu internet e inténtalo de nuevo.', true);
      return;
    }

    renderMessage('Cargando sorpresas…', false);
    grid.setAttribute('aria-busy', 'true');
    const { data, error } = await Api.listCards();
    if (error) {
      console.error('listCards:', error);
      renderMessage('No se pudieron cargar las tarjetas. Inténtalo de nuevo en un momento.', true);
      return;
    }
    if (!data.length) {
      renderMessage('Aún no hay tarjetas. ¡Pronto llegarán las sorpresas! 💗', false);
      return;
    }
    renderCards(data);
  }

  applyHonoree();
  load();
  // Pequeña lluvia de confeti al entrar.
  if (!singleId) window.setTimeout(() => window.Confetti.burst(window.innerWidth / 2, window.innerHeight * 0.28, 90), 450);
})();
