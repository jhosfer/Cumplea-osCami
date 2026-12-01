// Capa de acceso a datos (Supabase). Ninguna otra parte del código habla
// directamente con Supabase: si algún día cambias de proveedor, solo se
// reescribe este archivo.
(function () {
  const cfg = window.APP_CONFIG;
  const TABLE = 'birthday_cards';

  // 'demo'      -> sin configurar: se muestran tarjetas de ejemplo
  // 'lib-error' -> configurado, pero no cargó la librería (sin internet / CDN)
  // 'ready'     -> listo para usar
  const urlOk = /^https:\/\/.+/.test(cfg.SUPABASE_URL || '');
  const keyOk = !!cfg.SUPABASE_ANON_KEY && !cfg.SUPABASE_ANON_KEY.startsWith('PON_');
  let state = 'demo';
  if (urlOk && keyOk) state = window.supabase ? 'ready' : 'lib-error';

  const client = state === 'ready'
    ? window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY)
    : null;

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  // ---------- Tarjetas ----------
  // Tarjetas de ejemplo para el modo demostración (sin Supabase).
  const demoCards = [
    { id: 'demo-1', title: 'Una sorpresa llena de cariño', name: '', message: 'Aquí pronto habrá una felicitación especial 💌', video_path: null },
    { id: 'demo-2', title: 'Un abrazo en video', name: '', message: '', video_path: null },
    { id: 'demo-3', title: 'Un deseo para tu nuevo año', name: '', message: '', video_path: null },
    { id: 'demo-4', title: 'Un recuerdo bonito', name: '', message: '', video_path: null },
    { id: 'demo-5', title: 'Sonríe, hoy es tu día', name: '', message: '', video_path: null },
    { id: 'demo-6', title: 'La última sorpresa (por ahora)', name: '', message: '', video_path: null }
  ];

  // En modo demostración el panel de admin trabaja con una copia en memoria
  // (no se guarda nada: al recargar vuelve a empezar).
  const mem = state === 'demo' ? demoCards.map((c, i) => ({ ...c, position: i, created_at: '' })) : null;

  // Una sola tarjeta (la que abre el código QR). data = null si no existe.
  async function getCard(id) {
    if (state === 'demo') return { data: mem.find((c) => c.id === id) || null, error: null };
    const { data, error } = await client.from(TABLE).select('*').eq('id', id).maybeSingle();
    // 22P02: el id no tiene formato de uuid -> simplemente no existe.
    if (error && error.code === '22P02') return { data: null, error: null };
    return { data: data || null, error };
  }

  async function listCards() {
    if (mem) return { data: mem.slice().sort((a, b) => a.position - b.position), error: null };
    const { data, error } = await client
      .from(TABLE)
      .select('*')
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    return { data: data || [], error };
  }

  function insertCard(payload, position) {
    if (mem) {
      mem.push({ id: `demo-${uid().slice(0, 6)}`, name: '', message: '', video_path: null, created_at: '', ...payload, position });
      return Promise.resolve({ error: null });
    }
    return client.from(TABLE).insert({ ...payload, position });
  }

  function updateCard(id, payload) {
    if (mem) {
      Object.assign(mem.find((c) => c.id === id) || {}, payload);
      return Promise.resolve({ error: null });
    }
    return client.from(TABLE).update(payload).eq('id', id);
  }

  // Borra la fila y, después, el video asociado (si lo hay).
  async function deleteCard(card) {
    if (mem) {
      const i = mem.findIndex((c) => c.id === card.id);
      if (i >= 0) mem.splice(i, 1);
      return { error: null, storageError: null };
    }
    const { error } = await client.from(TABLE).delete().eq('id', card.id);
    if (error) return { error, storageError: null };
    let storageError = null;
    if (card.video_path) storageError = (await removeVideo(card.video_path)).error;
    return { error: null, storageError };
  }

  // Recibe las tarjetas ya en el nuevo orden y guarda solo las que cambiaron.
  async function reorder(cardsInNewOrder) {
    if (mem) {
      cardsInNewOrder.forEach((c, i) => { const m = mem.find((x) => x.id === c.id); if (m) m.position = i; });
      return { error: null };
    }
    const changed = cardsInNewOrder
      .map((c, i) => ({ c, i }))
      .filter(({ c, i }) => c.position !== i);
    const results = await Promise.all(
      changed.map(({ c, i }) => client.from(TABLE).update({ position: i }).eq('id', c.id))
    );
    const failed = results.find((r) => r.error);
    return { error: failed ? failed.error : null };
  }

  // ---------- Videos ----------
  function videoUrl(path) {
    return client.storage.from(cfg.BUCKET).getPublicUrl(path).data.publicUrl;
  }

  async function uploadVideo(file) {
    if (mem) return { path: 'demo.mp4', error: null };
    const ext = (file.name.split('.').pop() || 'mp4').toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
    const path = `${uid()}.${ext}`;
    const { error } = await client.storage
      .from(cfg.BUCKET)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    return { path, error };
  }

  function removeVideo(path) {
    if (mem) return Promise.resolve({ error: null });
    return client.storage.from(cfg.BUCKET).remove([path]);
  }

  // ---------- Sesión de administrador ----------
  async function getSession() {
    const { data } = await client.auth.getSession();
    return data.session;
  }

  // Estar logueado no basta: el usuario debe aparecer en la tabla `admins`.
  async function checkAdmin(session) {
    if (!session) return false;
    const { data, error } = await client
      .from('admins')
      .select('user_id')
      .eq('user_id', session.user.id)
      .maybeSingle();
    if (error) { console.error('checkAdmin:', error); return false; }
    return !!data;
  }

  function signIn(email, password) {
    return client.auth.signInWithPassword({ email, password });
  }

  function signOut() {
    return client.auth.signOut();
  }

  // El setTimeout evita un bloqueo conocido de supabase-js cuando dentro del
  // callback se hacen más llamadas a Supabase.
  function onAuthChange(callback) {
    client.auth.onAuthStateChange((event, session) => {
      setTimeout(() => callback(event, session), 0);
    });
  }

  window.Api = {
    state, demoCards, getCard, listCards, insertCard, updateCard, deleteCard, reorder,
    videoUrl, uploadVideo, removeVideo,
    getSession, checkAdmin, signIn, signOut, onAuthChange
  };
})();
