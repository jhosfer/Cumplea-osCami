// Panel de fotos del carrusel: subir (varias a la vez), ordenar, pie de foto y borrar.
(function () {
  const $ = (s) => document.querySelector(s);
  const statusEl = $('#status');
  const sections = { login: $('#loginSection'), denied: $('#deniedSection'), admin: $('#adminSection') };
  const listEl = $('#photoList');
  const MAX_SIDE = 1280;
  const MAX_INPUT = 40 * 1024 * 1024;
  let photos = [];
  let busy = false;
  let lastUid;

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function say(m, kind) { statusEl.textContent = m; statusEl.dataset.kind = kind || ''; }
  function show(w) { Object.entries(sections).forEach(([k, n]) => { n.hidden = k !== w; }); }
  function friendlyError(err) {
    const t = (err && (err.message || err.error_description)) || String(err);
    if ((err && err.code === '42501') || /row-level security|permission denied/i.test(t)) return 'no tienes permisos (¿tu usuario está en "admins"?).';
    if ((err && err.code === '42P01') || /home_photos/i.test(t)) return 'falta ejecutar el PASO 5C de schema.sql en Supabase.';
    if (/mime type/i.test(t)) return 'formato no permitido (usa JPG, PNG o WebP).';
    return t;
  }

  // ---------- Reducir la foto antes de subirla ----------
  async function decode(file) {
    if (window.createImageBitmap) {
      // El navegador decodifica la foto ya reducida (mucho más rápido que abrirla completa).
      try { return await createImageBitmap(file, { imageOrientation: 'from-image', resizeWidth: MAX_SIDE * 2, resizeQuality: 'medium' }); } catch (e) { /* otra forma */ }
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* otra forma */ }
      try { return await createImageBitmap(file); } catch (e) { /* otra forma */ }
    }
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    } finally { URL.revokeObjectURL(url); }
  }
  async function shrink(file) {
    const src = await decode(file);
    const w = src.naturalWidth || src.width, h = src.naturalHeight || src.height;
    const k = Math.min(1, MAX_SIDE / Math.max(w, h));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(src, 0, 0, c.width, c.height);
    if (src.close) src.close();
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
    if (!blob) throw new Error('IMAGEN_ILEGIBLE');
    return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
  }

  // ---------- Lista ----------
  function render() {
    listEl.replaceChildren();
    if (!photos.length) { listEl.append(el('li', 'admin-empty', 'Todavía no hay fotos. Sube la primera con "＋ Subir fotos".')); return; }
    photos.forEach((p, i) => {
      const item = el('li', 'admin-item');
      const img = document.createElement('img');
      img.className = 'admin-thumb';
      img.src = Api.photoUrl(p.photo_path);
      img.alt = p.caption || `Foto ${i + 1}`;
      img.loading = 'lazy';
      const info = el('div', 'admin-item-info');
      info.append(el('span', 'admin-item-name', `Foto ${i + 1}`));
      const cap = document.createElement('input');
      cap.maxLength = 120; cap.value = p.caption || ''; cap.placeholder = 'Pie de foto (opcional)';
      cap.setAttribute('aria-label', `Pie de foto ${i + 1}`);
      cap.addEventListener('change', () => saveCaption(p, cap.value.trim()));
      info.append(cap);
      const actions = el('div', 'admin-item-actions');
      const mk = (label, aria, fn, extra, off) => { const b = el('button', `btn small ${extra || ''}`.trim(), label); b.type = 'button'; b.setAttribute('aria-label', `${aria} foto ${i + 1}`); b.disabled = busy || !!off; b.addEventListener('click', fn); return b; };
      actions.append(mk('↑', 'Subir', () => move(i, -1), 'secondary', i === 0), mk('↓', 'Bajar', () => move(i, 1), 'secondary', i === photos.length - 1), mk('Eliminar', 'Eliminar', () => remove(p), 'danger'));
      item.append(img, info, actions);
      listEl.append(item);
    });
  }

  async function refresh() {
    const { data, error } = await Api.listPhotos();
    if (error) { say(`No se pudo cargar: ${friendlyError(error)}`, 'error'); return; }
    photos = data; render();
  }
  async function run(fn) { if (busy) return; busy = true; render(); try { await fn(); } finally { busy = false; render(); } }

  async function saveCaption(p, caption) {
    await run(async () => {
      const { error } = await Api.updatePhoto(p.id, { caption });
      if (error) { say(`No se guardó: ${friendlyError(error)}`, 'error'); return; }
      p.caption = caption; say('Pie de foto guardado ✔', 'ok');
    });
  }
  async function move(i, d) {
    const j = i + d; if (j < 0 || j >= photos.length) return;
    const next = photos.slice(); [next[i], next[j]] = [next[j], next[i]];
    await run(async () => {
      const { error } = await Api.reorderPhotos(next);
      if (error) { say(`No se pudo reordenar: ${friendlyError(error)}`, 'error'); return; }
      await refresh();
    });
  }
  async function remove(p) {
    if (!window.confirm('¿Eliminar esta foto del carrusel?')) return;
    await run(async () => {
      const { error, storageError } = await Api.deletePhoto(p);
      if (error) { say(`No se eliminó: ${friendlyError(error)}`, 'error'); return; }
      say(storageError ? 'Foto quitada (el archivo no se pudo borrar; bórralo en Supabase > Storage).' : 'Foto eliminada.', storageError ? 'error' : 'ok');
      await refresh();
    });
  }

  async function onFiles(ev) {
    const files = Array.from(ev.target.files || []);
    ev.target.value = '';
    if (!files.length) return;
    await run(async () => {
      let ok = 0; let timing = ''; const problems = [];
      let position = photos.reduce((m, p) => Math.max(m, p.position), -1) + 1;
      for (const [n, f] of files.entries()) {
        say(`Subiendo ${n + 1} de ${files.length}…`);
        if (f.type && !f.type.startsWith('image/')) { problems.push(`${f.name}: no es una imagen`); continue; }
        if (f.size > MAX_INPUT) { problems.push(`${f.name}: pesa demasiado`); continue; }
        const t0 = performance.now();
        say(`Foto ${n + 1} de ${files.length}: reduciendo (${(f.size / 1048576).toFixed(1)} MB)…`);
        let small;
        try { small = await shrink(f); } catch (e) { problems.push(`${f.name}: no se pudo leer`); continue; }
        const t1 = performance.now();
        say(`Foto ${n + 1} de ${files.length}: subiendo (${Math.max(1, Math.round(small.size / 1024))} KB)…`);
        const up = await Api.uploadPhoto(small);
        const t2 = performance.now();
        timing = `reducir ${((t1 - t0) / 1000).toFixed(1)} s · subir ${((t2 - t1) / 1000).toFixed(1)} s`;
        say(`Foto ${n + 1} de ${files.length}: guardando…`);
        if (up.error) { problems.push(`${f.name}: ${up.error.message === 'DEMO' ? 'en demostración no se sube nada' : friendlyError(up.error)}`); continue; }
        const add = await Api.addPhoto(up.path, '', position);
        if (add.error) { problems.push(`${f.name}: ${friendlyError(add.error)}`); continue; }
        position += 1; ok += 1;
      }
      await refresh();
      say(problems.length ? `Subidas: ${ok}. Con problema: ${problems.join(' · ')}` : `Listo: ${ok} foto${ok === 1 ? '' : 's'} subida${ok === 1 ? '' : 's'} 📷${timing ? ` (última: ${timing})` : ''}`, problems.length ? 'error' : 'ok');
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

  function init() {
    $('#photoInput').addEventListener('change', onFiles);
    if (Api.state === 'demo') {
      const E = 'demo@mural.com', P = 'demo1234';
      $('#demoHint').hidden = false; $('#email').value = E; $('#password').value = P;
      $('#loginForm').addEventListener('submit', (ev) => { ev.preventDefault(); show('admin'); say(''); render(); });
      $('#logoutBtn').addEventListener('click', () => { show('login'); });
      show('login'); return;
    }
    if (Api.state === 'lib-error') { $('#configNotice').hidden = false; $('#configNotice').textContent = 'No se pudo cargar la librería de Supabase. Revisa tu conexión a internet.'; Object.values(sections).forEach((n) => { n.hidden = true; }); return; }
    $('#loginForm').addEventListener('submit', onLogin);
    $('#logoutBtn').addEventListener('click', onLogout);
    $('#deniedLogout').addEventListener('click', onLogout);
    Api.onAuthChange((ev, session) => handleSession(session));
    Api.getSession().then(handleSession);
  }
  init();
})();
