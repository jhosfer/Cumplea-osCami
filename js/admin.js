// Panel de administración: login, lista de tarjetas, crear/editar/borrar,
// reordenar, subir un video por tarjeta y aprobar las felicitaciones que
// envían los invitados.
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (selector) => document.querySelector(selector);

  const statusEl = $('#status');
  const sections = { login: $('#loginSection'), denied: $('#deniedSection'), admin: $('#adminSection') };
  const listEl = $('#adminList');
  const pendingSection = $('#pendingSection');
  const pendingListEl = $('#pendingList');
  const pendingCountEl = $('#pendingCount');
  const dialog = $('#cardDialog');
  const form = $('#cardForm');
  const saveBtn = $('#saveCard');
  const cancelBtn = $('#cancelDialog');
  const videoInput = $('#cardVideo');
  const removeVideoRow = $('#removeVideoRow');
  const removeVideoBox = $('#removeVideo');
  const currentVideoEl = $('#currentVideo');


  const MAX_BYTES = (cfg.MAX_VIDEO_MB || 50) * 1024 * 1024;
  const ALLOWED_TYPES = ['video/mp4', 'video/webm', 'video/quicktime'];
  const MAX_IMAGE_INPUT_BYTES = 40 * 1024 * 1024;   // fotos originales: se reducen antes de subir
  const MAX_SIDE = 1600;
  const isImageFile = (f) => !!f && (f.type || '').startsWith('image/');

  // Reduce la foto en el navegador (lado largo 1600 px, JPG) para que pese poco.
  async function shrinkImage(file) {
    let source;
    try { source = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { source = await createImageBitmap(file); }
    const scale = Math.min(1, MAX_SIDE / Math.max(source.width, source.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (source.close) source.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('No pude leer esa foto. Prueba con otra (JPG o PNG).');
    return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
  }

  let cards = [];          // tarjetas aprobadas (las que ve el público)
  let pending = [];        // felicitaciones de invitados por aprobar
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
    renderPending();
  }

  // ---------- Lista ----------
  function mediaLabel(card) {
    if (!card.video_path) return 'Sin archivo';
    return card.media_type === 'image' ? '🖼️ Con foto' : '🎥 Con video';
  }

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
      info.append(el('span', 'admin-item-video', mediaLabel(card)));
      if (card.media_type === 'image' && card.video_path) {
        const label = el('label', 'admin-item-video', 'Foto: ');
        const select = document.createElement('select');
        select.className = 'admin-select';
        [['card', 'En la tarjeta'], ['carousel', 'En el carrusel'], ['none', 'No mostrarla']].forEach(([v, t]) => {
          const o = document.createElement('option');
          o.value = v;
          o.textContent = t;
          select.append(o);
        });
        select.value = card.photo_use || 'card';
        select.disabled = busy;
        select.setAttribute('aria-label', `Dónde se muestra la foto de: ${card.title}`);
        select.addEventListener('change', () => changePhotoUse(card, select.value));
        label.append(select);
        info.append(label);
      }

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
      const edit = mk('Editar', 'Editar', () => openDialog(card));
      const del = mk('Eliminar', 'Eliminar', () => removeCard(card), 'danger');
      up.disabled = busy || i === 0;
      down.disabled = busy || i === cards.length - 1;
      edit.disabled = busy;
      del.disabled = busy;
      actions.append(up, down, edit, del);
      item.append(info, actions);
      listEl.append(item);
    });
  }

  // ---------- Felicitaciones por aprobar ----------
  // Vista previa del archivo que mandó el invitado (foto o video).
  function pendingMedia(card) {
    if (!card.video_path) return null;
    if (Api.state !== 'ready') return el('span', 'admin-item-video', mediaLabel(card));
    const url = Api.videoUrl(card.video_path);
    if (card.media_type === 'image') {
      const img = document.createElement('img');
      img.className = 'admin-thumb';
      img.src = url;
      img.alt = `Foto enviada: ${card.title}`;
      img.loading = 'lazy';
      return img;
    }
    const video = document.createElement('video');
    video.className = 'admin-thumb';
    video.controls = true;
    video.playsInline = true;
    video.preload = 'metadata';
    video.src = url;
    return video;
  }

  function renderPending() {
    pendingListEl.replaceChildren();
    pendingSection.hidden = !pending.length;
    pendingCountEl.textContent = pending.length ? `(${pending.length})` : '';
    pending.forEach((card) => {
      const item = el('li', 'admin-item is-pending');
      const info = el('div', 'admin-item-info');
      info.append(el('strong', '', card.title));
      if (card.message) info.append(el('span', 'admin-item-text', card.message));
      const media = pendingMedia(card);
      if (media) info.append(media);

      const actions = el('div', 'admin-item-actions');
      const hasPhoto = card.media_type === 'image' && !!card.video_path;
      const approveBtn = el('button', 'btn small add', hasPhoto ? 'Aprobar con foto (al carrusel)' : 'Aprobar');
      approveBtn.type = 'button';
      approveBtn.setAttribute('aria-label', `${hasPhoto ? 'Aprobar con foto al carrusel' : 'Aprobar'}: ${card.title}`);
      approveBtn.disabled = busy;
      approveBtn.addEventListener('click', () => approve(card, hasPhoto ? 'carousel' : undefined));
      let textOnlyBtn = null;
      if (hasPhoto) {
        textOnlyBtn = el('button', 'btn small secondary', 'Aprobar solo el mensaje');
        textOnlyBtn.type = 'button';
        textOnlyBtn.setAttribute('aria-label', `Aprobar solo el mensaje, sin la foto: ${card.title}`);
        textOnlyBtn.disabled = busy;
        textOnlyBtn.addEventListener('click', () => approve(card, 'none'));
      }
      const rejectBtn = el('button', 'btn small danger', 'Rechazar');
      rejectBtn.type = 'button';
      rejectBtn.setAttribute('aria-label', `Rechazar: ${card.title}`);
      rejectBtn.disabled = busy;
      rejectBtn.addEventListener('click', () => removeCard(card, true));
      if (textOnlyBtn) actions.append(approveBtn, textOnlyBtn, rejectBtn); else actions.append(approveBtn, rejectBtn);

      item.append(info, actions);
      pendingListEl.append(item);
    });
  }

  // photoUse: 'carousel' (la foto va al carrusel) | 'none' (solo el mensaje) | undefined (sin foto).
  async function approve(card, photoUse) {
    if (busy) return;
    setBusy(true);
    const position = cards.length ? Math.max(...cards.map((c) => c.position || 0)) + 1 : 0;
    const { error } = await Api.approveCard(card.id, position, photoUse);
    setBusy(false);
    if (error) {
      console.error('approveCard:', error);
      say(`No se pudo aprobar: ${friendlyError(error)}`, 'error');
    } else {
      say(photoUse === 'carousel' ? 'Aprobada: el mensaje está en el mural y la foto en el carrusel 💗'
        : photoUse === 'none' ? 'Aprobada solo con el mensaje (sin la foto) 💗'
        : 'Felicitación aprobada: ya aparece en el mural 💗', 'ok');
    }
    await refresh();
  }

  // Cambia a dónde va la foto de una felicitación ya aprobada.
  async function changePhotoUse(card, value) {
    if (busy) return;
    setBusy(true);
    const { error } = await Api.updateCard(card.id, { photo_use: value });
    setBusy(false);
    if (error) {
      console.error('photo_use:', error);
      say(`No se pudo cambiar: ${friendlyError(error)}`, 'error');
    } else {
      say('Listo: la foto se actualizó 💗', 'ok');
    }
    await refresh();
  }

  async function refresh() {
    const { data, error } = await Api.listAllCards();
    if (error) {
      console.error('listAllCards:', error);
      say(`No se pudieron cargar las tarjetas: ${friendlyError(error)}`, 'error');
      return;
    }
    cards = data.filter((c) => c.approved !== false);
    pending = data
      .filter((c) => c.approved === false)
      .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)));
    renderList();
    renderPending();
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

  async function removeCard(card, rejecting) {
    if (busy) return;
    const question = rejecting
      ? `¿Rechazar la felicitación “${card.title}”? Se borrará para siempre, junto con su archivo.`
      : `¿Eliminar la tarjeta “${card.title}”? Esta acción no se puede deshacer.`;
    if (!window.confirm(question)) return;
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
      say('Tarjeta eliminada, pero su archivo no pudo borrarse del almacenamiento.', 'error');
    } else {
      say(rejecting ? 'Felicitación rechazada y borrada.' : 'Tarjeta eliminada.', 'ok');
    }
    await refresh();
  }

  // ---------- Link para invitados ----------
  async function copyGuestLink() {
    const link = new URL('felicitar.html', window.location.href).href;
    try {
      await navigator.clipboard.writeText(link);
      say(`Link para invitados copiado: ${link}`, 'ok');
    } catch (err) {
      say(`Copia este link y compártelo con los invitados: ${link}`, 'ok');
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
    $('#cardPhotoUse').value = (card && card.photo_use) || 'card';
    const hasVideo = !!(card && card.video_path);
    removeVideoRow.hidden = !hasVideo;
    currentVideoEl.textContent = hasVideo ? 'Esta tarjeta ya tiene un archivo (video o foto). Si subes otro archivo, lo reemplaza.' : '';
    dialog.showModal();
    $('#cardTitle').focus();
  }

  function validateVideo(file) {
    if (!file) return null;
    if (isImageFile(file)) return file.size > MAX_IMAGE_INPUT_BYTES ? 'Esa foto es demasiado pesada. Prueba con otra.' : null;
    if (!ALLOWED_TYPES.includes(file.type)) return 'Sube una foto (JPG, PNG) o un video MP4, WebM o MOV.';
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
    say(file ? (isImageFile(file) ? 'Subiendo foto…' : 'Subiendo video… puede tardar un poco.') : 'Guardando…');

    let newPath = null;     // video recién subido (por si hay que deshacerlo)
    let oldPathToRemove = null;
    try {
      let videoPath = editing ? editing.video_path : null;

      if (file) {
        const up = isImageFile(file)
          ? await Api.uploadCardPhoto(await shrinkImage(file))
          : await Api.uploadVideo(file);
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
        video_path: videoPath,
        // Foto o video; si no cambió el archivo, se conserva su tipo.
        media_type: file ? (isImageFile(file) ? 'image' : 'video') : (videoPath ? ((editing && editing.media_type) || 'video') : null)
      };
      // Dónde se muestra la foto (solo aplica si el archivo es una foto).
      if (payload.media_type === 'image') payload.photo_use = $('#cardPhotoUse').value;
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
    $('#guestLink').addEventListener('click', copyGuestLink);
      cancelBtn.addEventListener('click', () => dialog.close());
      form.addEventListener('submit', onSubmit);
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
    $('#guestLink').addEventListener('click', copyGuestLink);
    cancelBtn.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', onSubmit);

    Api.onAuthChange((event, session) => handleSession(session));
    // Respaldo por si la versión de la librería no emite INITIAL_SESSION.
    Api.getSession().then(handleSession);
  }

  init();
})();
