// Panel de estadísticas del personaje: añadir, editar, ordenar y borrar.
(function () {
  const $ = (s) => document.querySelector(s);
  const statusEl = $('#status');
  const sections = { login: $('#loginSection'), denied: $('#deniedSection'), admin: $('#adminSection') };
  const listEl = $('#statList');
  let stats = [];
  let busy = false;
  let lastUid;

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }
  function say(m, kind) { statusEl.textContent = m; statusEl.dataset.kind = kind || ''; }
  function show(w) { Object.entries(sections).forEach(([k, n]) => { n.hidden = k !== w; }); }
  function friendlyError(err) {
    const t = (err && (err.message || err.error_description)) || String(err);
    if ((err && err.code === '42501') || /row-level security|permission denied/i.test(t)) return 'no tienes permisos (¿tu usuario está en "admins"?).';
    if ((err && err.code === '42P01') || /hero_stats/i.test(t)) return 'falta ejecutar el PASO 5D de schema.sql en Supabase.';
    return t;
  }
  const clampValue = (v) => Math.max(0, Math.min(100, Math.round(Number(v) || 0)));

  function render() {
    listEl.replaceChildren();
    if (!stats.length) { listEl.append(el('li', 'admin-empty', 'Todavía no hay estadísticas. Añade la primera con "＋ Añadir estadística".')); return; }
    stats.forEach((s, i) => {
      const item = el('li', 'admin-item');
      const row = el('div', 'admin-stat-row');
      const icon = document.createElement('input');
      icon.className = 'admin-stat-icon'; icon.maxLength = 8; icon.value = s.icon; icon.setAttribute('aria-label', `Emoji de la estadística ${i + 1}`);
      const label = document.createElement('input');
      label.maxLength = 30; label.value = s.label; label.placeholder = 'Nombre (ej. Valentía)'; label.setAttribute('aria-label', `Nombre de la estadística ${i + 1}`);
      const value = document.createElement('input');
      value.className = 'admin-stat-value'; value.type = 'number'; value.min = '0'; value.max = '100'; value.step = '1'; value.value = String(s.value);
      value.setAttribute('aria-label', `Valor (0 a 100) de la estadística ${i + 1}`);
      [icon, label, value].forEach((inp) => { inp.disabled = busy; });
      const save = () => saveStat(s, { icon: icon.value.trim() || '⭐', label: label.value.trim(), value: clampValue(value.value) }, [icon, label, value]);
      [icon, label, value].forEach((inp) => inp.addEventListener('change', save));
      row.append(icon, label, value);
      const info = el('div', 'admin-item-info');
      info.append(row);
      const actions = el('div', 'admin-item-actions');
      const mk = (text, aria, fn, extra, off) => { const b = el('button', `btn small ${extra || ''}`.trim(), text); b.type = 'button'; b.setAttribute('aria-label', `${aria} estadística ${i + 1}`); b.disabled = busy || !!off; b.addEventListener('click', fn); return b; };
      actions.append(mk('↑', 'Subir', () => move(i, -1), 'secondary', i === 0), mk('↓', 'Bajar', () => move(i, 1), 'secondary', i === stats.length - 1), mk('Eliminar', 'Eliminar', () => remove(s), 'danger'));
      item.append(info, actions);
      listEl.append(item);
    });
  }

  async function refresh() {
    const { data, error } = await Api.listStats();
    if (error) { say(`No se pudo cargar: ${friendlyError(error)}`, 'error'); return; }
    stats = data; render();
  }
  async function run(fn) { if (busy) return; busy = true; render(); try { await fn(); } finally { busy = false; render(); } }

  async function saveStat(s, payload, inputs) {
    if (!payload.label) { say('El nombre no puede quedar vacío.', 'error'); inputs[1].value = s.label; return; }
    await run(async () => {
      const { error } = await Api.updateStat(s.id, payload);
      if (error) { say(`No se guardó: ${friendlyError(error)}`, 'error'); return; }
      Object.assign(s, payload); say('Guardado ✔', 'ok');
    });
  }
  async function add() {
    await run(async () => {
      const position = stats.reduce((m, s) => Math.max(m, s.position), -1) + 1;
      const { error } = await Api.addStat({ icon: '⭐', label: 'Nueva estadística', value: 50, position });
      if (error) { say(`No se pudo añadir: ${friendlyError(error)}`, 'error'); return; }
      await refresh(); say('Añadida. Cámbiale el nombre y el valor.', 'ok');
    });
  }
  async function move(i, d) {
    const j = i + d; if (j < 0 || j >= stats.length) return;
    const next = stats.slice(); [next[i], next[j]] = [next[j], next[i]];
    await run(async () => {
      const { error } = await Api.reorderStats(next);
      if (error) { say(`No se pudo reordenar: ${friendlyError(error)}`, 'error'); return; }
      await refresh();
    });
  }
  async function remove(s) {
    if (!window.confirm(`¿Eliminar "${s.label}"?`)) return;
    await run(async () => {
      const { error } = await Api.deleteStat(s.id);
      if (error) { say(`No se eliminó: ${friendlyError(error)}`, 'error'); return; }
      say('Estadística eliminada.', 'ok'); await refresh();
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
    $('#addStat').addEventListener('click', add);
    if (Api.state === 'demo') {
      $('#demoHint').hidden = false; $('#email').value = 'demo@mural.com'; $('#password').value = 'demo1234';
      $('#loginForm').addEventListener('submit', async (ev) => { ev.preventDefault(); show('admin'); say(''); await refresh(); });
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
