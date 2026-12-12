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
  // photoUse (solo para felicitaciones con foto): 'carousel' | 'none' | 'card'.
  function approveCard(id, position, photoUse) {
    const payload = { approved: true, position };
    if (photoUse) payload.photo_use = photoUse;
    return updateCard(id, payload);
  }

  // Fotos de felicitaciones aprobadas que el admin mandó al carrusel de la portada.
  async function listGuestPhotos() {
    if (state !== 'ready') return { data: [], error: null };   // demo: sin fotos
    const { data, error } = await client.from(TABLE)
      .select('id, title, name, video_path, created_at')
      .eq('approved', true).eq('media_type', 'image').eq('photo_use', 'carousel')
      .order('created_at', { ascending: true });
    return { data: data || [], error };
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
    if (!client) return '';
    const { bucket, name } = locate(path);
    return client.storage.from(bucket).getPublicUrl(name).data.publicUrl;
  }

  // Foto de una tarjeta oficial: va al bucket de felicitaciones (acepta imágenes y
  // el admin puede subir y borrar). Se guarda como "felicitaciones/<archivo>".
  async function uploadCardPhoto(file) {
    if (mem) return { path: 'demo.jpg', error: null };
    const name = `${uid()}.${fileExtension(file, 'jpg')}`;
    const { error } = await client.storage
      .from(GUEST_BUCKET)
      .upload(name, file, { contentType: file.type || undefined, upsert: false });
    return { path: `${GUEST_BUCKET}/${name}`, error };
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

  // ---------- Aventura (estaciones con QR) ----------
  // La respuesta del acertijo se valida SIEMPRE dentro de la base de datos
  // (funciones adventure_*): nunca viaja al navegador. Ver schema.sql.
  const EVIDENCE_BUCKET = 'evidencias';

  function normalizeAnswer(text) {
    return String(text || '').toLowerCase().normalize('NFD')
      .replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  }

  // Estaciones de ejemplo para la demostración (misma lógica que el SQL).
  const demoStations = state === 'demo' ? [
    ['La primera estación', 'Bienvenida, princesa. Tu aventura empieza aquí.', 'EJEMPLO: Tengo manos pero no puedo aplaudir. ¿Qué soy?', 'Marca las horas.', ['reloj'], 'Toma una foto con un reloj.', '¡Muy bien! La siguiente estación te espera.'],
    ['La segunda estación', 'El camino sigue.', 'EJEMPLO: Cuanto más quitas, más grande me hago. ¿Qué soy?', 'Se cava en la tierra.', ['agujero'], 'Toma una foto de lo que encuentres.', '¡Increíble! Falta poco.'],
    ['La tercera estación', 'Casi llegas al final.', 'EJEMPLO: Siempre te sigo pero nunca me alcanzas. ¿Qué soy?', 'Aparece con la luz.', ['sombra'], 'Toma una foto de tu sombra.', '¡Solo queda una estación!'],
    ['La última estación', 'Aquí empieza la sorpresa.', 'EJEMPLO: Hablo sin boca y escucho sin oídos. ¿Qué soy?', 'Lo oyes en las montañas.', ['eco'], 'Toma una foto donde estás.', '¡Completaste la aventura! 💗']
  ].map(([title, story, riddle, hint, answers, evidence_prompt, success_message], i) => ({
    id: `ds-${i + 1}`, position: i + 1, title, story, riddle, hint, answers, evidence_prompt, success_message,
    pin: ['sol', 'luna', 'estrella', 'castillo'][i],   // demo: PIN de cada estación
    game: i === 2 ? 'EJEMPLO: Aquí escribes de qué trata el juego de esta estación.' : '',
    video_path: i === 2 ? 'demo.mp4' : '',
    token: `demo-estacion-${i + 1}`, completed_at: null, evidence_path: null, created_at: new Date(1700000000000 + i * 1000).toISOString()
  })) : null;
  const demoPinOk = (st, given) => !st.pin || (!!normalizeAnswer(given) && normalizeAnswer(given) === normalizeAnswer(st.pin));

  const stationsSorted = () => demoStations.slice().sort((a, b) => a.position - b.position);
  const demoUnlocked = (st) => demoStations.every((o) => o.position >= st.position || o.completed_at);
  const demoNext = (st) => stationsSorted().find((o) => o.position > st.position) || null;

  // Mapa: posición y estado de cada estación (las bloqueadas no muestran título).
  async function adventureMap() {
    if (demoStations) {
      return { error: null, data: stationsSorted().map((st) => {
        const open = demoUnlocked(st);
        return { position: st.position, status: st.completed_at ? 'completed' : (open ? 'open' : 'locked'), title: (st.completed_at || open) ? st.title : '???' };
      }) };
    }
    const { data, error } = await client.rpc('adventure_map');
    return { data: data || [], error };
  }

  // Abre una estación con el código de su QR (y su PIN, si tiene).
  // data.error: 'not_found' | 'locked' | 'pin_required' | 'wrong_pin'.
  async function adventureOpen(token, pin) {
    if (demoStations) {
      const st = demoStations.find((o) => o.token === token);
      if (!st) return { error: null, data: { error: 'not_found' } };
      if (!demoUnlocked(st)) return { error: null, data: { error: 'locked' } };
      if (!demoPinOk(st, pin)) return { error: null, data: { error: pin ? 'wrong_pin' : 'pin_required', position: st.position } };
      const next = demoNext(st);
      return { error: null, data: {
        position: st.position, title: st.title, story: st.story, riddle: st.riddle, hint: st.hint, game: st.game || '', video_path: st.completed_at && st.video_path ? st.video_path : null,
        evidence_prompt: st.evidence_prompt, completed: !!st.completed_at,
        success_message: st.completed_at ? st.success_message : null,
        next_token: null,
        is_last: !next, total: demoStations.length
      } };
    }
    const { data, error } = await client.rpc('adventure_open', { p_token: token, p_pin: pin || null });
    return { data, error };
  }

  // Abre la estación cuyo PIN se escribió (sin QR). Devuelve la estación con su 'token' interno.
  // data.error: 'wrong_pin' | 'locked'.
  async function adventureOpenPin(pin) {
    if (demoStations) {
      const st = demoStations.find((o) => o.pin && demoPinOk(o, pin));
      if (!st) return { error: null, data: { error: 'wrong_pin' } };
      const res = await adventureOpen(st.token, pin);
      return { error: res.error, data: res.data && !res.data.error ? { ...res.data, token: st.token } : res.data };
    }
    const { data, error } = await client.rpc('adventure_open_pin', { p_pin: pin });
    return { data, error };
  }

  // Envía la respuesta. Sin foto: solo la comprueba ('need_evidence' = correcta).
  // Con la ruta de la foto: si todo está bien, completa la estación.
  async function adventureSubmit(token, answer, evidencePath, pin) {
    if (demoStations) {
      const st = demoStations.find((o) => o.token === token);
      if (!st) return { error: null, data: { error: 'not_found' } };
      if (!demoUnlocked(st)) return { error: null, data: { error: 'locked' } };
      if (!demoPinOk(st, pin)) return { error: null, data: { ok: false, error: 'pin_required' } };
      const next = demoNext(st);
      const result = (already) => ({ ok: true, already, success_message: st.success_message, video_path: st.video_path || null, next_token: null, is_last: !next });
      if (st.completed_at) return { error: null, data: result(true) };
      if (!st.answers.some((a) => normalizeAnswer(a) && normalizeAnswer(a) === normalizeAnswer(answer))) {
        return { error: null, data: { ok: false, error: 'wrong_answer' } };
      }
      st.completed_at = new Date().toISOString();
      return { error: null, data: result(false) };
    }
    const { data, error } = await client.rpc('adventure_submit', { p_token: token, p_answer: answer, p_evidence: evidencePath || null, p_pin: pin || null });
    return { data, error };
  }

  // Sube la foto de evidencia a la carpeta de la estación (bucket privado).
  async function adventureUpload(token, file) {
    if (demoStations) return { path: `${token}/demo.jpg`, error: null };
    const path = `${token}/${uid()}.${fileExtension(file, 'jpg')}`;
    const { error } = await client.storage
      .from(EVIDENCE_BUCKET)
      .upload(path, file, { contentType: file.type || undefined, upsert: false });
    return { path, error };
  }

  // ----- Panel de administración de la aventura -----
  async function listStations() {
    if (demoStations) return { data: stationsSorted(), error: null };
    const { data, error } = await client.from('adventure_stations').select('*').order('position', { ascending: true });
    return { data: data || [], error };
  }

  // Crea (id = null) o actualiza una estación.
  async function saveStation(id, payload) {
    if (demoStations) {
      if (id) Object.assign(demoStations.find((o) => o.id === id) || {}, payload);
      else {
        const position = demoStations.reduce((m, o) => Math.max(m, o.position), 0) + 1;
        demoStations.push({ id: `ds-${uid().slice(0, 6)}`, position, token: `demo-${uid().slice(0, 8)}`, completed_at: null, evidence_path: null, created_at: new Date().toISOString(), ...payload });
      }
      return { error: null };
    }
    if (id) return client.from('adventure_stations').update(payload).eq('id', id);
    const { data: last } = await client.from('adventure_stations').select('position').order('position', { ascending: false }).limit(1);
    const position = last && last.length ? last[0].position + 1 : 1;
    return client.from('adventure_stations').insert({ ...payload, position });
  }

  async function removeEvidence(paths) {
    const list = (paths || []).filter(Boolean);
    if (demoStations || !list.length) return { error: null };
    return client.storage.from(EVIDENCE_BUCKET).remove(list);
  }

  async function deleteStation(station) {
    if (demoStations) {
      const i = demoStations.findIndex((o) => o.id === station.id);
      if (i >= 0) demoStations.splice(i, 1);
      return { error: null, storageError: null };
    }
    const { error } = await client.from('adventure_stations').delete().eq('id', station.id);
    if (error) return { error, storageError: null };
    const storageError = (await removeEvidence([station.evidence_path])).error;
    if (station.video_path) await removeVideo(station.video_path);
    return { error: null, storageError };
  }

  // Deja una estación (o todas) como si no se hubiera jugado: borra la foto también.
  async function resetStations(stations) {
    const list = Array.isArray(stations) ? stations : [stations];
    if (demoStations) {
      list.forEach((st) => { const d = demoStations.find((o) => o.id === st.id); if (d) { d.completed_at = null; d.evidence_path = null; } });
      return { error: null, storageError: null };
    }
    const { error } = await client.from('adventure_stations')
      .update({ completed_at: null, evidence_path: null })
      .in('id', list.map((st) => st.id));
    if (error) return { error, storageError: null };
    return { error: null, storageError: (await removeEvidence(list.map((st) => st.evidence_path))).error };
  }

  // Cambia el código de una estación: el QR anterior deja de funcionar.
  function regenerateToken(station) {
    return saveStation(station.id, { token: uid().replace(/-/g, '') });
  }

  // Enlace temporal (1 hora) para ver una foto de evidencia (bucket privado).
  async function evidenceUrl(path) {
    if (demoStations) return { url: null, error: null };
    const { data, error } = await client.storage.from(EVIDENCE_BUCKET).createSignedUrl(path, 3600);
    return { url: data ? data.signedUrl : null, error };
  }

  // ----- Sorpresa final (ticket + pistas): solo se entrega al completar todo -----
  const demoFinal = state === 'demo' ? {
    id: 1, passenger: 'Pasajera VIP', flight_code: 'AMOR-2026', origin: 'Medellín',
    destinations: ['Paraguay', 'Argentina', 'Brasil'], departure: '¡Es sorpresa! 🤫', gate: '∞', seat: 'Junto a mí',
    boarding_note: 'Presenta este ticket y tu mejor sonrisa.',
    clues_intro: 'Tu equipaje de mano está escondido. Sigue las pistas 🎁',
    clues: ['EJEMPLO: busca donde guardas tus libros.', 'EJEMPLO: ahora mira donde se enfría la comida.', 'EJEMPLO: la última pista te lleva al regalo.'],
    final_message: 'Gracias por ser mi compañera de aventuras. ¡Nos vamos de viaje! 💗'
  } : null;

  async function adventureFinal() {
    if (demoStations) {
      if (!demoStations.length || demoStations.some((o) => !o.completed_at)) return { error: null, data: { error: 'locked' } };
      const { id, ...visible } = demoFinal;
      return { error: null, data: { ...visible } };
    }
    const { data, error } = await client.rpc('adventure_final');
    return { data, error };
  }

  async function getFinalConfig() {
    if (demoFinal) return { data: { ...demoFinal }, error: null };
    const { data, error } = await client.from('adventure_final').select('*').eq('id', 1).maybeSingle();
    return { data, error };
  }

  async function saveFinalConfig(payload) {
    if (demoFinal) { Object.assign(demoFinal, payload); return { error: null }; }
    return client.from('adventure_final').upsert({ ...payload, id: 1, updated_at: new Date().toISOString() });
  }

  // ---------- Fotos del carrusel de la portada ----------
  const PHOTO_BUCKET = 'fotos-inicio';

  function photoUrl(path) {
    if (state !== 'ready') return '';
    return client.storage.from(PHOTO_BUCKET).getPublicUrl(path).data.publicUrl;
  }

  async function listPhotos() {
    if (state !== 'ready') return { data: [], error: null };   // demo: sin fotos
    const { data, error } = await client.from('home_photos').select('*').order('position', { ascending: true }).order('created_at', { ascending: true });
    return { data: data || [], error };
  }

  async function uploadPhoto(file) {
    if (state !== 'ready') return { path: null, error: new Error('DEMO') };
    const path = `${uid()}.${fileExtension(file, 'jpg')}`;
    const { error } = await client.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type || undefined, upsert: false });
    return { path, error };
  }

  async function addPhoto(path, caption, position) {
    return client.from('home_photos').insert({ photo_path: path, caption: caption || '', position });
  }

  async function updatePhoto(id, payload) {
    return client.from('home_photos').update(payload).eq('id', id);
  }

  async function reorderPhotos(photosInNewOrder) {
    const changed = photosInNewOrder.map((p, i) => ({ p, i })).filter(({ p, i }) => p.position !== i);
    const results = await Promise.all(changed.map(({ p, i }) => client.from('home_photos').update({ position: i }).eq('id', p.id)));
    const failed = results.find((r) => r.error);
    return { error: failed ? failed.error : null };
  }

  async function deletePhoto(photo) {
    const { error } = await client.from('home_photos').delete().eq('id', photo.id);
    if (error) return { error, storageError: null };
    const res = await client.storage.from(PHOTO_BUCKET).remove([photo.photo_path]);
    return { error: null, storageError: res.error };
  }

  // ---------- Estadísticas del personaje ----------
  const demoStats = state === 'demo' ? [
    { id: 'st-1', position: 0, icon: '❤️', label: 'Amor', value: 100 },
    { id: 'st-2', position: 1, icon: '😄', label: 'Alegría', value: 95 },
    { id: 'st-3', position: 2, icon: '⚔️', label: 'Valentía', value: 90 },
    { id: 'st-4', position: 3, icon: '✨', label: 'Magia', value: 88 }
  ] : null;

  async function listStats() {
    if (demoStats) return { data: demoStats.slice().sort((a, b) => a.position - b.position), error: null };
    const { data, error } = await client.from('hero_stats').select('*').order('position', { ascending: true }).order('created_at', { ascending: true });
    return { data: data || [], error };
  }

  async function addStat(payload) {
    if (demoStats) {
      const row = { id: `st-${uid().slice(0, 6)}`, ...payload };
      demoStats.push(row);
      return { data: row, error: null };
    }
    const { data, error } = await client.from('hero_stats').insert(payload).select().single();
    return { data, error };
  }

  async function updateStat(id, payload) {
    if (demoStats) { Object.assign(demoStats.find((o) => o.id === id) || {}, payload); return { error: null }; }
    return client.from('hero_stats').update(payload).eq('id', id);
  }

  async function deleteStat(id) {
    if (demoStats) { const i = demoStats.findIndex((o) => o.id === id); if (i >= 0) demoStats.splice(i, 1); return { error: null }; }
    return client.from('hero_stats').delete().eq('id', id);
  }

  async function reorderStats(inNewOrder) {
    const changed = inNewOrder.map((s, i) => ({ s, i })).filter(({ s, i }) => s.position !== i);
    if (demoStats) { changed.forEach(({ s, i }) => { const d = demoStats.find((o) => o.id === s.id); if (d) d.position = i; }); return { error: null }; }
    const results = await Promise.all(changed.map(({ s, i }) => client.from('hero_stats').update({ position: i }).eq('id', s.id)));
    const failed = results.find((r) => r.error);
    return { error: failed ? failed.error : null };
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
    state, demoCards, getCard, listCards, listAllCards, insertCard, updateCard, approveCard, listGuestPhotos, deleteCard, reorder,
    videoUrl, uploadVideo, uploadCardPhoto, removeVideo, submitGuest,
    adventureMap, adventureOpen, adventureOpenPin, adventureSubmit, adventureUpload,
    listStations, saveStation, deleteStation, resetStations, regenerateToken, evidenceUrl,
    adventureFinal, getFinalConfig, saveFinalConfig,
    photoUrl, listPhotos, uploadPhoto, addPhoto, updatePhoto, reorderPhotos, deletePhoto,
    listStats, addStat, updateStat, deleteStat, reorderStats,
    getSession, checkAdmin, signIn, signOut, onAuthChange
  };
})();
