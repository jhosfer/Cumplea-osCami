// Página de la aventura: mapa, estación abierta con su QR y envío del acertijo.
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (s) => document.querySelector(s);

  let token = '';          // código interno de la estación abierta (llega al escribir su PIN)
  let L = null;            // distribución del mapa
  let princess = null;
  let mapData = [];
  let current = null;      // estación abierta { token, position, ... }
  let pin = '';            // PIN con el que se abrió la estación (si la estación lo pide)
  let busy = false;
  let life = null;         // capa viva del mapa (js/aventura-vida.js)
  let arrivalPending = false;   // mientras corre la cinemática del castillo, la sorpresa sigue oculta
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const form = $('#stForm');
  const sendBtn = $('#stSend');

  function note(text, kind) {
    const el = $('#advMessage');
    el.textContent = text || '';
    el.hidden = !text;
    el.dataset.kind = kind || '';
  }
  function formError(text) {
    const el = $('#stFormError');
    el.textContent = text || '';
    el.hidden = !text;
  }

  // ---------- Foto ----------
  // ---------- Mapa ----------
  function nodePoint(position) {
    return position <= 0 ? L.start : L.nodes[position - 1];
  }

  function routeBetween(fromPos, toPos) {
    const a = fromPos <= 0 ? 0 : L.nodes[fromPos - 1].routeIndex;
    const b = L.nodes[toPos - 1].routeIndex;
    return L.route.slice(a + 1, b + 1);
  }

  function lastCompleted() {
    return mapData.reduce((m, s) => (s.status === 'completed' ? Math.max(m, s.position) : m), 0);
  }

  function renderNodes() {
    const box = $('#advNodes');
    box.replaceChildren();
    mapData.forEach((s, i) => {
      const pt = L.nodes[i];
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `adv-node ${s.status}`;
      b.textContent = s.status === 'completed' ? '★' : String(s.position);
      b.style.left = `${(pt.x / window.AdvMap.W) * 100}%`;
      b.style.top = `${(pt.y / window.AdvMap.H) * 100}%`;
      const label = s.status === 'locked' ? 'bloqueada' : s.title;
      b.setAttribute('aria-label', `Estación ${s.position}: ${label}`);
      b.addEventListener('click', () => {
        if (s.status === 'locked') note('Esta estación está bloqueada. Primero completa la anterior. 🔒');
        else if (current && current.position === s.position) $('#advStation').scrollIntoView({ behavior: 'smooth' });
        else if (s.status === 'completed') note('Ya completaste esta estación. ✨');
        else note('Escanea el código QR de esta estación para abrirla. 📷');
      });
      box.append(b);
    });
    const done = mapData.filter((s) => s.status === 'completed').length;
    $('#advProgress').textContent = `${done} / ${mapData.length} estaciones`;
    $('#advSurprise').hidden = done < mapData.length || arrivalPending;
    if (life) life.setProgress(done, mapData.length);
  }

  // Cinemática: la princesa entra al castillo, se abre la puerta, se encienden
  // las luces y salen fuegos artificiales; al final aparece la sorpresa.
  async function arrival() {
    const map = $('#advMap');
    const geo = life.geometry;
    map.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
    await sleep(reduceMotion ? 0 : 800);

    await princess.walk([{ x: geo.cx, y: geo.bottom + 1 }]);   // sube hasta la puerta
    await life.openDoor();
    await sleep(reduceMotion ? 0 : 250);
    $('#advPrincess').classList.add('gone');                     // entra al castillo
    await princess.walk([{ x: geo.cx, y: geo.bottom - 4 }]);
    life.lightUp();

    const rect = map.getBoundingClientRect();
    const at = (mx, my) => [rect.left + (mx / window.AdvMap.W) * rect.width, rect.top + (my / window.AdvMap.H) * rect.height];
    const shots = [[-16, -46], [15, -40], [0, -56], [-6, -30]];
    for (const [dx, dy] of shots) {
      life.fireworks(geo.cx + dx, geo.bottom + dy);
      if (window.Confetti) { const [x, y] = at(geo.cx + dx, geo.bottom + dy); window.Confetti.burst(x, y, 50); }
      await sleep(reduceMotion ? 0 : 450);
    }

    const banner = $('#advBanner');
    banner.classList.remove('leaving');
    banner.hidden = false;
    await sleep(reduceMotion ? 0 : 1800);
    arrivalPending = false;
    renderNodes();                                              // muestra el botón de la sorpresa
    const surprise = $('#advSurprise');
    surprise.classList.add('pop');
    $('#stFinale').hidden = false;
    await sleep(reduceMotion ? 0 : 2200);
    banner.classList.add('leaving');
    await sleep(reduceMotion ? 0 : 800);
    banner.hidden = true;
  }

  async function loadMap() {
    const { data, error } = await window.Api.adventureMap();
    if (error) { note('No se pudo cargar el mapa. Inténtalo de nuevo en un momento.', 'error'); return false; }
    mapData = (data || []).slice().sort((a, b) => a.position - b.position);
    if (!mapData.length) { note('La aventura todavía no tiene estaciones.'); return false; }
    return true;
  }

  // ---------- Estación ----------
  function showDone(res) {
    form.hidden = true;
    $('#stDone').hidden = false;
    $('#stSuccess').textContent = res.success_message || '¡Estación completada!';
    const next = $('#stNext');
    const fin = $('#stFinale');
    next.hidden = true;
    fin.hidden = true;
    // Video sorpresa: el servidor solo manda su nombre cuando la estación ya está completada.
    const vid = $('#stVideo');
    const url = res.video_path ? window.Api.videoUrl(res.video_path) : '';
    $('#stVideoBox').hidden = !res.video_path;
    $('#stVideoDemo').hidden = !(res.video_path && !url);
    if (url) { vid.src = url; vid.hidden = false; } else { vid.removeAttribute('src'); vid.hidden = true; }
    // Texto del juego de la estación (lo escribes en el panel); aparece al acertar el acertijo.
    const gameText = (current && current.game) || '';
    $('#stGameText').textContent = gameText;
    $('#stGame').hidden = !gameText;
    // El juego contra la casa (estación 1) aparece solo después de acertar el acertijo.
    const isFirst = !!current && current.position === 1;
    $('#stCards').hidden = !isFirst;
    if (isFirst) paintHouse(null);
    if (res.is_last) fin.hidden = false;
    else next.hidden = false;
    $('#advPin').hidden = !!res.is_last;     // para abrir la siguiente estación con su PIN
  }

  // ---- Juego contra la casa (solo estación 1): carta al azar vs. la baraja física de los invitados ----
  const SUITS = { S: '♠', H: '♥', D: '♦', C: '♣' };
  const SUIT_NAMES = { S: 'picas', H: 'corazones', D: 'diamantes', C: 'tréboles' };
  const rankLabel = (r) => ({ 11: 'J', 12: 'Q', 13: 'K', 14: 'A' })[r] || String(r);
  function randInt(n) {
    if (window.crypto && window.crypto.getRandomValues) {
      const a = new Uint32Array(1);
      const limit = Math.floor(4294967296 / n) * n;
      do { window.crypto.getRandomValues(a); } while (a[0] >= limit);
      return a[0] % n;
    }
    return Math.floor(Math.random() * n);
  }
  function paintHouse(card) {
    const node = $('#stHouse');
    node.replaceChildren();
    node.className = 'cg-card cg-small';
    $('#stReveal').hidden = !!card;
    $('#stAgain').hidden = !card;
    if (!card) { node.classList.add('back'); node.setAttribute('aria-label', 'Carta de la casa, boca abajo'); return; }
    if (card.suit === 'H' || card.suit === 'D') node.classList.add('red');
    const corner = document.createElement('span'); corner.className = 'cg-corner'; corner.textContent = `${rankLabel(card.rank)}\n${SUITS[card.suit]}`;
    const center = document.createElement('span'); center.className = 'cg-center';
    const r = document.createElement('span'); r.className = 'cg-rank'; r.textContent = rankLabel(card.rank);
    const s = document.createElement('span'); s.className = 'cg-suit'; s.textContent = SUITS[card.suit];
    center.append(r, s);
    node.append(corner, center);
    node.setAttribute('aria-label', `Carta de la casa: ${rankLabel(card.rank)} de ${SUIT_NAMES[card.suit]}`);
    if (!reduceMotion) node.classList.add('pop');
  }
  const revealHouse = () => paintHouse({ rank: 2 + randInt(13), suit: 'SHDC'[randInt(4)] });

  function showStation(data) {
    current = { token, ...data };
    $('#advPin').hidden = true;
    const oldVid = $('#stVideo');
    oldVid.pause();
    oldVid.removeAttribute('src');
    $('#advStation').hidden = false;
    $('#stNumber').textContent = `Estación ${data.position} de ${data.total || mapData.length}`;
    $('#stTitle').textContent = data.title || '';
    $('#stStory').textContent = data.story || '';
    $('#stRiddle').textContent = data.riddle || '';
    const hint = $('#stHint');
    hint.textContent = data.hint ? `Pista: ${data.hint}` : '';
    hint.hidden = !data.hint;
    form.hidden = !!data.completed;
    $('#stDone').hidden = true;
    if (data.completed) showDone(data);
    document.title = `${data.title || 'Estación'} · La aventura`;
  }

  // ---------- Abrir una estación con su PIN ----------
  function pinError(text) {
    const err = $('#pinError');
    err.textContent = text || '';
    err.hidden = !text;
  }

  async function openByPin(value) {
    const { data, error } = await window.Api.adventureOpenPin(value);
    if (error || !data) { pinError('No se pudo abrir. Revisa tu internet e inténtalo de nuevo.'); return false; }
    if (data.error === 'wrong_pin') { pinError('Ese PIN no abre ninguna estación. Revísalo bien y prueba otra vez. 🔎'); return false; }
    if (data.error === 'locked') { pinError('Ese PIN es de una estación que aún no puedes abrir: primero completa la anterior. 🔒'); return false; }
    pinError('');
    token = data.token;
    pin = value;
    $('#pinInput').value = '';
    showStation(data);
    const pos = data.position;
    const from = data.completed ? pos : pos - 1;
    princess.place(nodePoint(from));
    if (!data.completed) await princess.walk(routeBetween(pos - 1, pos));
    $('#advStation').scrollIntoView({ behavior: 'smooth', block: 'start' });
    return true;
  }

  async function onPinSubmit(ev) {
    ev.preventDefault();
    if (busy) return;
    const value = $('#pinInput').value.trim();
    if (!value) return;
    busy = true;
    const btn = $('#pinSend');
    btn.disabled = true;
    try { await openByPin(value); } finally { busy = false; btn.disabled = false; }
  }

  // ---------- Envío ----------
  async function onSubmit(ev) {
    ev.preventDefault();
    if (busy || !current) return;
    formError('');
    const answer = $('#stAnswer').value.trim();
    if (!answer) { formError('Escribe tu respuesta.'); return; }

    busy = true;
    sendBtn.disabled = true;
    sendBtn.textContent = 'Enviando…';
    try {
      const first = await window.Api.adventureSubmit(current.token, answer, null, pin);
      if (first.error || !first.data) throw new Error('RED');
      const d1 = first.data;
      if (d1.error === 'wrong_answer') { formError('Mmm, esa no es la respuesta. ¡Inténtalo otra vez! 🤔'); await princess.shake(); return; }
      if (d1.error === 'locked' || d1.error === 'not_found') { formError('Esta estación ya no está disponible.'); return; }
      if (d1.error === 'pin_required') { formError('Vuelve a escribir el PIN de la estación para continuar.'); return; }
      if (!d1.ok) { formError('No se pudo guardar. Inténtalo otra vez.'); return; }

      const result = d1;
      showDone(result);
      const finishing = !!result.is_last && !result.already && !!life;
      if (finishing) { arrivalPending = true; $('#stFinale').hidden = true; }
      await loadMap();
      renderNodes();
      if (finishing) {
        try { await arrival(); } finally { arrivalPending = false; $('#stFinale').hidden = false; renderNodes(); }
        return;
      }
      if (!result.already && window.Confetti) {
        const r = $('#stDone').getBoundingClientRect();
        window.Confetti.burst(window.innerWidth / 2, Math.max(120, r.top + 40), 120);
      }
      $('#stDone').scrollIntoView({ behavior: 'smooth', block: 'center' });
      princess.celebrate();
    } catch (err) {
      formError('Algo falló con la conexión. Revisa tu internet e inténtalo otra vez.');
    } finally {
      busy = false;
      sendBtn.disabled = false;
      sendBtn.textContent = 'Enviar respuesta';
    }
  }

  // ---------- Inicio ----------
  async function init() {
    if (window.Api.state === 'demo') $('#demoNotice').hidden = false;
    if (window.Api.state === 'lib-error') { $('#libNotice').hidden = false; return; }
    if (!(await loadMap())) return;
    const me = window.Avatar.load();
    if (me.name) $('.adv-title').textContent = `La aventura de ${me.name}`;
    L = window.AdvMap.draw($('#advCanvas'), mapData.length, { clouds: false });
    if (window.AdvLife) life = window.AdvLife.create($('#advFx'), L, { bg: $('#advCanvas') });
    princess = window.AdvMap.createPrincess($('#advPrincess'));
    princess.place(nodePoint(lastCompleted()));
    renderNodes();
    form.addEventListener('submit', onSubmit);
    $('#stReveal').addEventListener('click', revealHouse);
    $('#stAgain').addEventListener('click', () => paintHouse(null));
    $('#pinForm').addEventListener('submit', onPinSubmit);
    $('#advPin').hidden = false;
  }

  init();
})();
