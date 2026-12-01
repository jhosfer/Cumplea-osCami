// Panel de administración: login, lista de tarjetas, crear/editar/borrar,
// reordenar y subir un video por tarjeta.
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (selector) => document.querySelector(selector);

  const statusEl = $('#status');
  const sections = { login: $('#loginSection'), denied: $('#deniedSection'), admin: $('#adminSection') };
  const listEl = $('#adminList');
  const dialog = $('#cardDialog');
  const form = $('#cardForm');
  const saveBtn = $('#saveCard');
  const cancelBtn = $('#cancelDialog');
  const videoInput = $('#cardVideo');
  const removeVideoRow = $('#removeVideoRow');
  const removeVideoBox = $('#removeVideo');
  const currentVideoEl = $('#currentVideo');

  const qrDialog = $('#qrDialog');
  const qrCanvas = $('#qrCanvas');
  const qrLink = $('#qrLink');
  const qrStatus = $('#qrStatus');
  let qrCard = null;       // tarjeta cuyo QR se está mostrando

  const MAX_BYTES = (cfg.MAX_VIDEO_MB || 50) * 1024 * 1024;
  const ALLOWED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];

  let cards = [];
  let editing = null;      // tarjeta que se está editando (null = nueva)
  let busy = false;        // evita doble clic mientras se guarda
  let lastUid;             // evita repetir la carga por eventos duplicados de sesión

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function say(message, kind) {
    statusEl.textContent = message;
    statusEl.dataset.kind = kind || '';
  }

  function show(which) {
    Object.entries(sections).forEach(([key, node]) => { node.hidden = key !== which; });
  }

  function friendlyError(err) {
    const text = (err && (err.message || err.error_description)) || String(err);
    if ((err && err.code === '42501') || /row-level security|permission denied/i.test(text)) {
      return 'no tienes permisos. Verifica que tu usuario esté en la tabla "admins" (último paso de schema.sql).';
    }
    if (/exceeded the maximum allowed size|too large/i.test(text)) {
      return `el video supera el límite de ${cfg.MAX_VIDEO_MB || 50} MB.`;
    }
    if (/mime type/i.test(text)) return 'formato de video no permitido (usa MP4, WebM o MOV).';
    return text;
  }

  function setBusy(value) {
    busy = value;
    saveBtn.disabled = value;
    cancelBtn.disabled = value;
    saveBtn.textContent = value ? 'Guardando…' : 'Guardar';
    renderList();   // vuelve a pintar los botones con el estado "ocupado" correcto
  }

  // ---------- Lista ----------
  function renderList() {
    listEl.replaceChildren();
    if (!cards.length) {
      listEl.append(el('li', 'admin-empty', 'Todavía no hay tarjetas. Pulsa “Agregar tarjeta” para crear la primera.'));
      return;
    }
    cards.forEach((card, i) => {
      const item = el('li', 'admin-item');
      const info = el('div', 'admin-item-info');
      info.append(el('strong', '', `${i + 1}. ${card.title}`));
      if (card.name) info.append(el('span', 'admin-item-name', card.name));
      if (card.message) {
        const text = card.message.length > 90 ? `${card.message.slice(0, 90)}…` : card.message;
        info.append(el('span', 'admin-item-msg', text));
      }
      info.append(el('span', 'admin-item-video', card.video_path ? '🎥 Con video' : 'Sin video'));

      const actions = el('div', 'admin-item-actions');
      const mk = (label, aria, handler, extra) => {
        const b = el('button', `btn small ${extra || ''}`.trim(), label);
        b.type = 'button';
        b.setAttribute('aria-label', `${aria}: ${card.title}`);
        b.addEventListener('click', handler);
        return b;
      };
      const up = mk('↑', 'Subir', () => move(i, -1), 'secondary');
      const down = mk('↓', 'Bajar', () => move(i, 1), 'secondary');
      const qr = mk('QR', 'Ver código QR de', () => openQr(card), 'info');
      const edit = mk('Editar', 'Editar', () => openDialog(card));
      const del = mk('Eliminar', 'Eliminar', () => removeCard(card), 'danger');
      up.disabled = busy || i === 0;
      down.disabled = busy || i === cards.length - 1;
      edit.disabled = busy;
      del.disabled = busy;
      actions.append(up, down, qr, edit, del);
      item.append(info, actions);
      listEl.append(item);
    });
  }

  async function refresh() {
    const { data, error } = await Api.listCards();
    if (error) {
      console.error('listCards:', error);
      say(`No se pudieron cargar las tarjetas: ${friendlyError(error)}`, 'error');
      return;
    }
    cards = data;
    renderList();
  }

  async function move(index, direction) {
    const target = index + direction;
    if (busy || target < 0 || target >= cards.length) return;
    const next = cards.slice();
    [next[index], next[target]] = [next[target], next[index]];
    setBusy(true);
    const { error } = await Api.reorder(next);
    setBusy(false);
    if (error) {
      console.error('reorder:', error);
      say(`No se pudo reordenar: ${friendlyError(error)}`, 'error');
    }
    await refresh();
  }

  async function removeCard(card) {
    if (busy) return;
    if (!window.confirm(`¿Eliminar la tarjeta “${card.title}”? Esta acción no se puede deshacer.`)) return;
    setBusy(true);
    const { error, storageError } = await Api.deleteCard(card);
    setBusy(false);
    if (error) {
      console.error('deleteCard:', error);
      say(`No se pudo eliminar: ${friendlyError(error)}`, 'error');
      return;
    }
    if (storageError) {
      console.error('removeVideo:', storageError);
      say('Tarjeta eliminada, pero su video no pudo borrarse del almacenamiento.', 'error');
    } else {
      say('Tarjeta eliminada.', 'ok');
    }
    await refresh();
  }

  // ---------- Código QR de una tarjeta ----------
  function openQr(card) {
    qrCard = card;
    const link = QR.cardLink(card.id);
    $('#qrTitle').textContent = `QR · ${card.title}`;
    QR.render(qrCanvas, link, { size: 360, caption: card.title });
    qrLink.value = link;
    $('#qrOpen').href = link;
    qrStatus.textContent = '';
    qrDialog.showModal();
  }

  async function copyQrLink() {
    try {
      await navigator.clipboard.writeText(qrLink.value);
      qrStatus.textContent = 'Link copiado ✔';
    } catch (err) {
      qrLink.select();      // plan B: queda seleccionado para copiarlo a mano
      qrStatus.textContent = 'No se pudo copiar solo: el link quedó seleccionado, cópialo con Ctrl+C.';
    }
  }

  // ---------- Diálogo crear / editar ----------
  function openDialog(card) {
    editing = card || null;
    form.reset();
    $('#dialogTitle').textContent = card ? 'Editar tarjeta' : 'Nueva tarjeta';
    $('#cardTitle').value = card ? card.title : '';
    $('#cardName').value = card ? card.name : '';
    $('#cardMessage').value = card ? card.message : '';
    const hasVideo = !!(card && card.video_path);
    removeVideoRow.hidden = !hasVideo;
    currentVideoEl.textContent = hasVideo ? 'Esta tarjeta ya tiene un video. Si subes otro, lo reemplaza.' : '';
    dialog.showModal();
    $('#cardTitle').focus();
  }

  function validateVideo(file) {
    if (!file) return null;
    if (!ALLOWED_TYPES.includes(file.type)) return 'El video debe ser MP4, WebM o MOV.';
    if (file.size > MAX_BYTES) return `El video pesa más de ${cfg.MAX_VIDEO_MB || 50} MB. Comprímelo o recórtalo.`;
    return null;
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (busy) return;
    const title = $('#cardTitle').value.trim();
    if (!title) return;
    const file = videoInput.files[0] || null;
    const videoProblem = validateVideo(file);
    if (videoProblem) { say(videoProblem, 'error'); return; }

    setBusy(true);
    say(file ? 'Subiendo video… puede tardar un poco.' : 'Guardando…');

    let newPath = null;     // video recién subido (por si hay que deshacerlo)
    let oldPathToRemove = null;
    try {
      let videoPath = editing ? editing.video_path : null;

      if (file) {
        const up = await Api.uploadVideo(file);
        if (up.error) throw up.error;
        newPath = up.path;
        oldPathToRemove = videoPath;
        videoPath = up.path;
      } else if (editing && removeVideoBox.checked && videoPath) {
        oldPathToRemove = videoPath;
        videoPath = null;
      }

      const payload = {
        title,
        name: $('#cardName').value.trim(),
        message: $('#cardMessage').value.trim(),
        video_path: videoPath
      };
      const position = cards.length ? Math.max(...cards.map((c) => c.position || 0)) + 1 : 0;
      const result = editing
        ? await Api.updateCard(editing.id, payload)
        : await Api.insertCard(payload, position);
      if (result.error) throw result.error;

      if (oldPathToRemove) await Api.removeVideo(oldPathToRemove);
      dialog.close();
      say('Tarjeta guardada 💗', 'ok');
      await refresh();
    } catch (err) {
      console.error('save:', err);
      if (newPath) await Api.removeVideo(newPath);   // no dejar videos huérfanos
      say(`No se guardó: ${friendlyError(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  // ---------- Sesión ----------
  async function handleSession(session) {
    const uid = session ? session.user.id : null;
    if (uid === lastUid) return;      // evento repetido para la misma sesión
    lastUid = uid;
    if (!session) { show('login'); return; }
    const isAdmin = await Api.checkAdmin(session);
    if (!isAdmin) { show('denied'); return; }
    show('admin');
    say('');
    await refresh();
  }

  async function onLogin(event) {
    event.preventDefault();
    const button = $('#loginBtn');
    button.disabled = true;
    say('Iniciando sesión…');
    const { error } = await Api.signIn($('#email').value.trim(), $('#password').value);
    button.disabled = false;
    if (error) {
      console.error('signIn:', error);
      say('Inicio de sesión fallido. Revisa tu correo y contraseña.', 'error');
      return;
    }
    $('#password').value = '';
    say('');
    // La carga del panel la dispara onAuthChange.
  }

  async function onLogout() {
    await Api.signOut();
    say('Sesión cerrada.', 'ok');
  }

  function init() {
    if (Api.state === 'demo') {
      // Sin Supabase: panel de demostración con datos de ejemplo (no se guarda nada).
      // Estos datos son solo de la demostración; en el sitio real el login lo hace Supabase.
      const DEMO_EMAIL = 'demo@mural.com', DEMO_PASS = 'demo1234';
      $('#demoHint').hidden = false;
      $('#email').value = DEMO_EMAIL;
      $('#password').value = DEMO_PASS;
      $('#loginForm').addEventListener('submit', (event) => {
        event.preventDefault();
        if ($('#email').value.trim() === DEMO_EMAIL && $('#password').value === DEMO_PASS) {
          show('admin');
          say('');
          refresh();
        } else {
          say(`Datos incorrectos. En la demostración usa ${DEMO_EMAIL} / ${DEMO_PASS}.`, 'error');
        }
      });
      $('#logoutBtn').addEventListener('click', () => { show('login'); say('Sesión cerrada.', 'ok'); });
      $('#addCard').addEventListener('click', () => openDialog(null));
      cancelBtn.addEventListener('click', () => dialog.close());
      form.addEventListener('submit', onSubmit);
      $('#qrClose').addEventListener('click', () => qrDialog.close());
      $('#qrDownload').addEventListener('click', () => QR.downloadPng(qrCanvas, qrCard && qrCard.title));
      $('#qrCopy').addEventListener('click', copyQrLink);
      show('login');
      return;
    }
    if (Api.state === 'lib-error') {
      $('#configNotice').hidden = false;
      $('#configNotice').textContent = 'No se pudo cargar la librería de Supabase. Revisa tu conexión a internet.';
      Object.values(sections).forEach((n) => { n.hidden = true; });
      return;
    }

    $('#loginForm').addEventListener('submit', onLogin);
    $('#logoutBtn').addEventListener('click', onLogout);
    $('#deniedLogout').addEventListener('click', onLogout);
    $('#addCard').addEventListener('click', () => openDialog(null));
    cancelBtn.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', onSubmit);
    $('#qrClose').addEventListener('click', () => qrDialog.close());
    $('#qrDownload').addEventListener('click', () => QR.downloadPng(qrCanvas, qrCard && qrCard.title));
    $('#qrCopy').addEventListener('click', copyQrLink);

    Api.onAuthChange((event, session) => handleSession(session));
    // Respaldo por si la versión de la librería no emite INITIAL_SESSION.
    Api.getSession().then(handleSession);
  }

  init();
})();
