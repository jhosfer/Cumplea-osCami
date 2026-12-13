// Panel de la aventura: ver las estaciones, sus QR y sus fotos de evidencia;
// crear, editar, borrar y reiniciar estaciones.
(function () {
  const $ = (s) => document.querySelector(s);
  const statusEl = $('#status');
  const sections = { login: $('#loginSection'), denied: $('#deniedSection'), admin: $('#adminSection') };
  const listEl = $('#stationList');
  const dialog = $('#stDialog');
  const form = $('#stForm');
  const qrDialog = $('#qrDialog');
  const qrCanvas = $('#qrCanvas');
  const qrLink = $('#qrLink');
  const qrStatus = $('#qrStatus');

  let stations = [];
  let editing = null;
  let qrStation = null;
  let busy = false;
  let lastUid;

  function el(tag, className, text) {
    const n = document.createElement(tag);
    if (className) n.className = className;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function say(m, kind) { statusEl.textContent = m; statusEl.dataset.kind = kind || ''; }
  function show(which) { Object.entries(sections).forEach(([k, n]) => { n.hidden = k !== which; }); }
  function friendlyError(err) {
    const t = (err && (err.message || err.error_description)) || String(err);
    if ((err && err.code === '42501') || /row-level security|permission denied/i.test(t)) return 'no tienes permisos (¿tu usuario está en "admins"?).';
    if ((err && err.code === '42P01') || /adventure_stations/i.test(t)) return 'falta ejecutar el PASO 5 de schema.sql en Supabase.';
    return t;
  }

  const isPlaceholder = (st) => /^\s*EJEMPLO/i.test(st.riddle || '');
  const answersOf = (st) => (st.answers || []).join(', ');

  function render() {
    listEl.replaceChildren();
    $('#placeholderWarn').hidden = !stations.some(isPlaceholder);
    if (!stations.length) { listEl.append(el('li', 'admin-empty', 'Todavía no hay estaciones. Agrega la primera.')); return; }
    stations.forEach((st) => {
      const item = el('li', `admin-item${st.completed_at ? ' is-done' : ''}`);
      const info = el('div', 'admin-item-info');
      info.append(el('span', 'admin-item-name', `${st.position}. ${st.title}`));
      info.append(el('span', 'admin-item-msg', `Acertijo: ${st.riddle}`));
      info.append(el('span', 'admin-item-video', `Respuestas: ${answersOf(st)}`));
      info.append(el('span', 'admin-item-video', st.pin ? `🔒 PIN para abrirla: ${st.pin}` : '🔓 Sin PIN (el QR abre directo)'));
      info.append(el('span', 'admin-item-video', st.completed_at
        ? `✅ Completada ${new Date(st.completed_at).toLocaleString('es-CO')}`
        : '⏳ Sin completar'));
      if (isPlaceholder(st)) info.append(el('span', 'admin-item-video', '⚠️ Acertijo de ejemplo: edítalo'));
      const actions = el('div', 'admin-item-actions');
      const mk = (label, aria, fn, extra) => {
        const b = el('button', `btn small ${extra || ''}`.trim(), label);
        b.type = 'button';
        b.setAttribute('aria-label', `${aria}: ${st.title}`);
        b.disabled = busy;
        b.addEventListener('click', fn);
        return b;
      };
      actions.append(mk('Editar', 'Editar', () => openDialog(st)));
      if (st.completed_at) actions.append(mk('Reiniciar', 'Reiniciar', () => reset([st], `¿Reiniciar la estación ${st.position}? Volverá a estar sin completar.`), 'secondary'));
      actions.append(mk('Eliminar', 'Eliminar', () => remove(st), 'danger'));
      item.append(info, actions);
      listEl.append(item);
    });
  }

  async function refresh() {
    const { data, error } = await Api.listStations();
    if (error) { say(`No se pudo cargar: ${friendlyError(error)}`, 'error'); return; }
    stations = data;
    render();
  }

  async function run(fn) {
    if (busy) return;
    busy = true; render();
    try { await fn(); } finally { busy = false; render(); }
  }

  // ---------- QR ----------
  function openQr(st) {
    qrStation = st;
    const link = QR.stationLink(st.token);
    $('#qrTitle').textContent = `QR · Estación ${st.position}`;
    QR.render(qrCanvas, link, { size: 360, caption: `Estación ${st.position}` });
    qrLink.value = link;
    $('#qrOpen').href = link;
    qrStatus.textContent = '';
    qrDialog.showModal();
  }
  async function copyQr() {
    try { await navigator.clipboard.writeText(qrLink.value); qrStatus.textContent = 'Link copiado ✔'; }
    catch (e) { qrLink.select(); qrStatus.textContent = 'Quedó seleccionado: cópialo con Ctrl+C.'; }
  }

  async function openPhoto(st) {
    const { url, error } = await Api.evidenceUrl(st.evidence_path);
    if (error || !url) { say(`No se pudo abrir la foto: ${friendlyError(error || 'sin enlace')}`, 'error'); return; }
    $('#photoTitle').textContent = `Evidencia · Estación ${st.position}`;
    $('#photoImg').src = url;
    $('#photoDialog').showModal();
  }

  // ---------- Crear / editar ----------
  function openDialog(st) {
    editing = st || null;
    form.reset();
    $('#dlgTitle').textContent = st ? `Editar estación ${st.position}` : 'Nueva estación';
    $('#fTitle').value = st ? st.title || '' : '';
    $('#fStory').value = st ? st.story || '' : '';
    $('#fRiddle').value = st ? st.riddle || '' : '';
    $('#fAnswers').value = st ? (st.answers || []).join('\n') : '';
    $('#fPin').value = st ? st.pin || '' : '';
    $('#fGame').value = st ? st.game || '' : '';
    $('#fVideo').value = '';
    dlgMsg('');
    $('#fVideoClear').checked = false;
    const hasVideo = !!(st && st.video_path);
    $('#fVideoClearRow').hidden = !hasVideo;
    $('#fVideoNow').textContent = hasVideo ? 'Ya hay un video guardado. Si subes otro, lo reemplaza.' : '';
    $('#fHint').value = st ? st.hint || '' : '';
    $('#fSuccess').value = st ? st.success_message || '' : '';
    dialog.showModal();
    $('#fTitle').focus();
  }

  // Los avisos del formulario salen DENTRO del cuadro (el de la página queda tapado mientras está abierto).
  function dlgMsg(text, kind) {
    const m = $('#stDlgMsg');
    m.textContent = text || '';
    m.dataset.kind = kind || '';
    m.hidden = !text;
    if (text) m.scrollIntoView({ block: 'nearest' });
  }

  async function onSave(ev) {
    ev.preventDefault();
    if (busy) return;
    dlgMsg('');
    const answers = $('#fAnswers').value.split('\n').map((a) => a.trim()).filter(Boolean);
    const payload = {
      title: $('#fTitle').value.trim(), story: $('#fStory').value.trim(), riddle: $('#fRiddle').value.trim(),
      pin: $('#fPin').value.trim(), game: $('#fGame').value.trim(), hint: $('#fHint').value.trim(), answers,
      success_message: $('#fSuccess').value.trim() || '¡Muy bien! Estación completada.'
    };
    if (!payload.title || !payload.riddle) { dlgMsg('Falta el título o el acertijo.', 'error'); return; }
    if (!payload.pin) { dlgMsg('Falta el PIN: es la forma de abrir la estación.', 'error'); return; }
    if (!answers.length) { dlgMsg('Escribe al menos una respuesta válida.', 'error'); return; }
    const videoFile = $('#fVideo').files[0];
    if (videoFile) {
      const mb = (videoFile.size / 1048576).toFixed(1);
      const okType = !videoFile.type || ['video/mp4', 'video/webm', 'video/quicktime'].includes(videoFile.type);
      if (!okType) { dlgMsg(`Ese archivo es "${videoFile.type}". El video debe ser MP4, WebM o MOV.`, 'error'); return; }
      if (videoFile.size > 50 * 1024 * 1024) { dlgMsg(`El video pesa ${mb} MB y el máximo es 50 MB. Recórtalo o comprímelo y súbelo otra vez.`, 'error'); return; }
    }
    const oldVideo = editing ? editing.video_path : '';
    const saveBtn = $('#stSave');
    saveBtn.disabled = true;
    const label = saveBtn.textContent;
    await run(async () => {
      try {
        if (videoFile) {
          saveBtn.textContent = 'Subiendo video…';
          dlgMsg(`Subiendo el video (${(videoFile.size / 1048576).toFixed(1)} MB)… no cierres esta ventana.`, '');
          const up = await Api.uploadVideo(videoFile);
          if (up.error) { dlgMsg(`No se subió el video: ${friendlyError(up.error)}`, 'error'); return; }
          payload.video_path = up.path;
        } else if ($('#fVideoClear').checked) {
          payload.video_path = '';
        }
        saveBtn.textContent = 'Guardando…';
        const { error } = await Api.saveStation(editing ? editing.id : null, payload);
        if (error) { dlgMsg(`No se guardó: ${friendlyError(error)}`, 'error'); return; }
        if (oldVideo && payload.video_path !== undefined && payload.video_path !== oldVideo) await Api.removeVideo(oldVideo);
        dialog.close();
        say(videoFile ? 'Estación guardada con su video 💗' : 'Estación guardada 💗', 'ok');
        await refresh();
      } catch (err) {
        dlgMsg(`Algo falló: ${friendlyError(err)}`, 'error');
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = label;
      }
    });
  }

  async function remove(st) {
    if (!window.confirm(`¿Eliminar la estación ${st.position} "${st.title}"? No se puede deshacer.`)) return;
    await run(async () => {
      const { error, storageError } = await Api.deleteStation(st);
      if (error) { say(`No se eliminó: ${friendlyError(error)}`, 'error'); return; }
      say(storageError ? 'Estación eliminada (su foto no se pudo borrar; bórrala en Supabase > Storage).' : 'Estación eliminada.', storageError ? 'error' : 'ok');
      await refresh();
    });
  }

  async function newToken(st) {
    if (!window.confirm(`¿Cambiar el código de la estación ${st.position}? El QR anterior dejará de funcionar.`)) return;
    await run(async () => {
      const { error } = await Api.regenerateToken(st);
      if (error) { say(`No se cambió: ${friendlyError(error)}`, 'error'); return; }
      say('Código cambiado. Descarga el QR nuevo.', 'ok');
      await refresh();
    });
  }

  async function reset(list, question) {
    if (!list.length || !window.confirm(question)) return;
    await run(async () => {
      const { error, storageError } = await Api.resetStations(list);
      if (error) { say(`No se reinició: ${friendlyError(error)}`, 'error'); return; }
      say(storageError ? 'Reiniciado, pero alguna foto no se pudo borrar.' : 'Reiniciado ✔', storageError ? 'error' : 'ok');
      await refresh();
    });
  }

  // ---------- Sorpresa final ----------
  const finalDialog = $('#finalDialog');
  const lines = (id) => $(id).value.split('\n').map((x) => x.trim()).filter(Boolean);

  let finalPhoto = '';
  function finalMsg(text, kind) {
    const m = $('#finalMsg');
    m.textContent = text || '';
    m.dataset.kind = kind || '';
    m.hidden = !text;
    if (text) m.scrollIntoView({ block: 'nearest' });
  }

  // Reduce la foto en el navegador (lado largo 1600 px, JPG) para que pese poco.
  async function shrinkImage(file) {
    let source;
    try { source = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (e) { source = await createImageBitmap(file); }
    const scale = Math.min(1, 1600 / Math.max(source.width, source.height));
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

  // Muestra si hay foto guardada (con vista previa) o cuál se va a subir.
  let previewUrl = '';
  function showPhotoState() {
    const note = $('#gPhotoNow');
    const img = $('#gPhotoPreview');
    if (previewUrl) { URL.revokeObjectURL(previewUrl); previewUrl = ''; }
    const file = $('#gPhoto').files[0];
    if (file && (!file.type || file.type.startsWith('image/'))) {
      previewUrl = URL.createObjectURL(file);
      img.src = previewUrl; img.hidden = false;
      note.textContent = `📤 Foto elegida (${(file.size / 1048576).toFixed(1)} MB): se sube al pulsar Guardar.`;
    } else if (finalPhoto) {
      const url = Api.videoUrl(finalPhoto);
      if (url) { img.src = url; img.hidden = false; } else { img.hidden = true; }
      note.textContent = '✅ Ya hay una foto guardada (esta es). Si subes otra, la reemplaza.';
    } else {
      img.hidden = true; img.removeAttribute('src');
      note.textContent = 'Todavía no hay foto guardada.';
    }
  }

  async function openFinal() {
    const { data, error } = await Api.getFinalConfig();
    if (error) { say(`No se pudo cargar: ${friendlyError(error)}`, 'error'); return; }
    const f = data || {};
    $('#gPassenger').value = f.passenger || ''; $('#gFlight').value = f.flight_code || '';
    $('#gOrigin').value = f.origin || ''; $('#gDest').value = (f.destinations || []).join('\n');
    $('#gDeparture').value = f.departure || ''; $('#gGate').value = f.gate || ''; $('#gSeat').value = f.seat || '';
    $('#gNote').value = f.boarding_note || ''; $('#gIntro').value = f.clues_intro || '';
    $('#gClues').value = (f.clues || []).join('\n'); $('#gFinal').value = f.final_message || '';
    $('#finalWarn').hidden = !(f.clues || []).some((c) => /^\s*EJEMPLO/i.test(c));
    finalPhoto = f.photo_path || '';
    $('#gPhoto').value = '';
    $('#gPhotoClear').checked = false;
    $('#gPhotoClearRow').hidden = !finalPhoto;
    showPhotoState();
    finalMsg('');
    finalDialog.showModal();
  }

  async function saveFinal(ev) {
    ev.preventDefault();
    const payload = {
      passenger: $('#gPassenger').value.trim() || 'Pasajera VIP', flight_code: $('#gFlight').value.trim() || 'AMOR-2026',
      origin: $('#gOrigin').value.trim() || 'Medellín', destinations: lines('#gDest'),
      departure: $('#gDeparture').value.trim(), gate: $('#gGate').value.trim(), seat: $('#gSeat').value.trim(),
      boarding_note: $('#gNote').value.trim(), clues_intro: $('#gIntro').value.trim(),
      clues: lines('#gClues'), final_message: $('#gFinal').value.trim()
    };
    const photoFile = $('#gPhoto').files[0];
    if (photoFile && photoFile.type && !photoFile.type.startsWith('image/')) { finalMsg('Ese archivo no es una foto (usa JPG o PNG).', 'error'); return; }
    const oldPhoto = finalPhoto;
    const btn = $('#finalSave');
    const label = btn.textContent;
    btn.disabled = true;
    await run(async () => {
      try {
        if (photoFile) {
          btn.textContent = 'Subiendo foto…';
          finalMsg('Subiendo la foto… no cierres esta ventana.', '');
          const small = await shrinkImage(photoFile);
          const up = await Api.uploadCardPhoto(small);
          if (up.error) { finalMsg(`No se subió la foto: ${friendlyError(up.error)}`, 'error'); return; }
          payload.photo_path = up.path;
        } else if ($('#gPhotoClear').checked) {
          payload.photo_path = '';
        }
        btn.textContent = 'Guardando…';
        const { error } = await Api.saveFinalConfig(payload);
        if (error) { finalMsg(`No se guardó: ${friendlyError(error)}`, 'error'); return; }
        if (oldPhoto && payload.photo_path !== undefined && payload.photo_path !== oldPhoto) await Api.removeVideo(oldPhoto);
        // Comprueba que la foto de verdad quedó en la base.
        if (photoFile) {
          const back = await Api.getFinalConfig();
          if (!back.data || back.data.photo_path !== payload.photo_path) {
            finalMsg('La foto se subió pero NO quedó guardada en la sorpresa. ¿Ejecutaste el PASO 5J de schema.sql en Supabase?', 'error');
            return;
          }
        }
        finalDialog.close();
        say(photoFile ? 'Sorpresa final guardada con su foto 📸✅' : 'Sorpresa final guardada 🎫', 'ok');
      } catch (err) {
        finalMsg(`Algo falló: ${friendlyError(err)}`, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = label;
      }
    });
  }

  // ---------- Sesión ----------
  async function handleSession(session) {
    const uid = session ? session.user.id : null;
    if (uid === lastUid) return;
    lastUid = uid;
    if (!session) { show('login'); return; }
    if (!(await Api.checkAdmin(session))) { show('denied'); return; }
    show('admin'); say(''); await refresh();
  }
  async function onLogin(ev) {
    ev.preventDefault();
    const b = $('#loginBtn'); b.disabled = true; say('Iniciando sesión…');
    const { error } = await Api.signIn($('#email').value.trim(), $('#password').value);
    b.disabled = false;
    if (error) { say('Inicio de sesión fallido. Revisa tu correo y contraseña.', 'error'); return; }
    $('#password').value = ''; say('');
  }
  async function onLogout() { await Api.signOut(); say('Sesión cerrada.', 'ok'); }

  function wire() {
    $('#addStation').addEventListener('click', () => openDialog(null));
    $('#resetAll').addEventListener('click', async () => {
      if (busy) return;
      await refresh();                                   // la lista local puede estar vieja (se completó en otra pestaña)
      const done = stations.filter((s) => s.completed_at);
      if (!done.length) { say('No hay estaciones completadas para reiniciar.', ''); return; }
      reset(done, '¿Reiniciar TODA la aventura? Todas las estaciones volverán a estar sin completar.');
    });
    // Al volver a esta pestaña se actualiza el avance (por si se probó la aventura en otra).
    window.addEventListener('focus', () => { if (!sections.admin.hidden && !busy && !dialog.open) refresh(); });
    $('#editFinal').addEventListener('click', openFinal);
    $('#gPhoto').addEventListener('change', showPhotoState);
    $('#gPhotoClear').addEventListener('change', () => { if ($('#gPhotoClear').checked) { $('#gPhotoNow').textContent = '🗑 La foto actual se quitará al guardar.'; $('#gPhotoPreview').hidden = true; } else showPhotoState(); });
    $('#finalCancel').addEventListener('click', () => finalDialog.close());
    $('#finalForm').addEventListener('submit', saveFinal);
    $('#stCancel').addEventListener('click', () => dialog.close());
    form.addEventListener('submit', onSave);
    $('#qrClose').addEventListener('click', () => qrDialog.close());
    $('#qrDownload').addEventListener('click', () => QR.downloadPng(qrCanvas, qrStation ? `estacion-${qrStation.position}` : 'estacion'));
    $('#qrCopy').addEventListener('click', copyQr);
    $('#photoClose').addEventListener('click', () => $('#photoDialog').close());
  }

  function init() {
    wire();
    if (Api.state === 'demo') {
      const E = 'demo@mural.com', P = 'demo1234';
      $('#demoHint').hidden = false;
      $('#email').value = E; $('#password').value = P;
      $('#loginForm').addEventListener('submit', (ev) => {
        ev.preventDefault();
        if ($('#email').value.trim() === E && $('#password').value === P) { show('admin'); say(''); refresh(); }
        else say(`Datos incorrectos. En la demostración usa ${E} / ${P}.`, 'error');
      });
      $('#logoutBtn').addEventListener('click', () => { show('login'); say('Sesión cerrada.', 'ok'); });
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
    Api.onAuthChange((ev, session) => handleSession(session));
    Api.getSession().then(handleSession);
  }
  init();
})();
