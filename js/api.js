// Capa de acceso a datos (Supabase). Ninguna otra parte del código habla
// directamente con Supabase: si algún día cambias de proveedor, solo se
// reescribe este archivo.
(function () {
  const cfg = window.APP_CONFIG;
  const TABLE = 'birthday_cards';
  // Bucket donde suben los invitados. Debe llamarse igual que en schema.sql.
  const GUEST_BUCKET = 'felicitaciones';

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

  function fileExtension(file, fallback) {
    return (file.name.split('.').pop() || fallback).toLowerCase().replace(/[^a-z0-9]/g, '') || fallback;
  }

  // ---------- Tarjetas ----------
  // Tarjetas de ejemplo para el modo demostración (sin Supabase).
  const demoCards = [
    { id: 'demo-1', title: 'Una sorpresa llena de cariño', name: '', message: 'Aquí pronto habrá una felicitación especial 💌', video_path: null, media_type: null, approved: true },
    { id: 'demo-2', title: 'Un abrazo en video', name: '', message: '', video_path: null, media_type: null, approved: true },
    { id: 'demo-3', title: 'Un deseo para tu nuevo año', name: '', message: '', video_path: null, media_type: null, approved: true },
    { id: 'demo-4', title: 'Un recuerdo bonito', name: '', message: '', video_path: null, media_type: null, approved: true },
    { id: 'demo-5', title: 'Sonríe, hoy es tu día', name: '', message: '', video_path: null, media_type: null, approved: true },
    { id: 'demo-6', title: 'La última sorpresa (por ahora)', name: '', message: '', video_path: null, media_type: null, approved: true }
  ];
  // Felicitaciones de invitados por aprobar, solo para la demostración.
  const demoPending = [
    { id: 'demo-p1', title: 'Mensaje de Ana', name: '', message: '¡Feliz cumpleaños! Que este año te llene de cosas bonitas 🎉', video_path: null, media_type: null, approved: false },
    { id: 'demo-p2', title: 'Mensaje de Luis', name: '', message: 'Gracias por tantos buenos momentos. ¡Te quiero mucho!', video_path: 'demo.jpg', media_type: 'image', approved: false }
  ];

  // En modo demostración el panel de admin trabaja con una copia en memoria
  // (no se guarda nada: al recargar vuelve a empezar).
  const mem = state === 'demo'
    ? [...demoCards, ...demoPending].map((c, i) => ({ ...c, position: i, created_at: new Date(1700000000000 + i * 1000).toISOString() }))
    : null;

  // Una sola tarjeta (la que abre el código QR). data = null si no existe
  // o si todavía no está aprobada.
  async function getCard(id) {
    if (state === 'demo') return { data: mem.find((c) => c.id === id && c.approved !== false) || null, error: null };
    const { data, error } = await client.from(TABLE).select('*').eq('id', id).eq('approved', true).maybeSingle();
    // 22P02: el id no tiene formato de uuid -> simplemente no existe.
    if (error && error.code === '22P02') return { data: null, error: null };
    return { data: data || null, error };
  }

  // Lista pública: solo las tarjetas aprobadas.
  async function listCards() {
    if (mem) return { data: mem.filter((c) => c.approved !== false).sort((a, b) => a.position - b.position), error: null };
    const { data, error } = await client
      .from(TABLE)
      .select('*')
      .eq('approved', true)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true });
    return { data: data || [], error };
  }

  // Lista del panel de administración: aprobadas y pendientes
  // (la base de datos solo se las entrega a un administrador).
  async function listAllCards() {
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
      mem.push({ id: `demo-${uid().slice(0, 6)}`, name: '', message: '', video_path: null, media_type: null, approved: true, created_at: new Date().toISOString(), ...payload, position });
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

  // Aprueba una felicitación de invitado: pasa a verse en el mural, al final.
  function approveCard(id, position) {
    return updateCard(id, { approved: true, position });
  }

  // Borra la fila y, después, el archivo asociado (si lo hay).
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

  // ---------- Archivos (videos y fotos) ----------
  // En la base de datos, `video_path` guarda la ruta del archivo. Los de
  // invitados empiezan con "felicitaciones/" (su bucket); el resto está en
  // el bucket de las tarjetas oficiales.
  function locate(path) {
    const prefix = `${GUEST_BUCKET}/`;
    return path.startsWith(prefix)
      ? { bucket: GUEST_BUCKET, name: path.slice(prefix.length) }
      : { bucket: cfg.BUCKET, name: path };
  }

  function videoUrl(path) {
    const { bucket, name } = locate(path);
    return client.storage.from(bucket).getPublicUrl(name).data.publicUrl;
  }

  // Subida del administrador (tarjetas oficiales).
  async function uploadVideo(file) {
    if (mem) return { path: 'demo.mp4', error: null };
    const path = `${uid()}.${fileExtension(file, 'mp4')}`;
    const { error } = await client.storage
      .from(cfg.BUCKET)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    return { path, error };
  }

  function removeVideo(path) {
    if (mem) return Promise.resolve({ error: null });
    const { bucket, name } = locate(path);
    return client.storage.from(bucket).remove([name]);
  }

  // ---------- Felicitaciones de invitados ----------
  // Un invitado envía nombre, mensaje y (opcional) una foto o un video.
  // Siempre entra como PENDIENTE: no se ve hasta que el administrador la apruebe.
  async function submitGuest({ name, message, file }) {
    const row = {
      title: `Mensaje de ${name}`.slice(0, 80),
      message,
      approved: false,
      video_path: null,
      media_type: null
    };
    const mediaType = file ? (file.type.startsWith('image/') ? 'image' : 'video') : null;

    if (mem) {
      mem.push({
        id: `demo-${uid().slice(0, 6)}`, name: '', position: 0, created_at: new Date().toISOString(),
        ...row, video_path: file ? 'demo.bin' : null, media_type: mediaType
      });
      return { error: null };
    }

    if (file) {
      const objectName = `${uid()}.${fileExtension(file, mediaType === 'image' ? 'jpg' : 'mp4')}`;
      const { error: uploadError } = await client.storage
        .from(GUEST_BUCKET)
        .upload(objectName, file, { contentType: file.type || undefined, upsert: false });
      if (uploadError) return { error: uploadError };
      row.video_path = `${GUEST_BUCKET}/${objectName}`;
      row.media_type = mediaType;
    }
    // Sin .select(): el invitado no puede leer filas pendientes, solo crearlas.
    const { error } = await client.from(TABLE).insert(row);
    return { error };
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
    state, demoCards, getCard, listCards, listAllCards, insertCard, updateCard, approveCard, deleteCard, reorder,
    videoUrl, uploadVideo, removeVideo, submitGuest,
    getSession, checkAdmin, signIn, signOut, onAuthChange
  };
})();
