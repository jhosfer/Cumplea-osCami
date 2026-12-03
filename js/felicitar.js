// Página para invitados: escriben un mensaje y suben (opcional) una foto o un
// video. Todo entra como "pendiente" hasta que el administrador lo apruebe.
(function () {
  const cfg = window.APP_CONFIG;
  const $ = (selector) => document.querySelector(selector);

  const form = $('#guestForm');
  const nameEl = $('#gName');
  const messageEl = $('#gMessage');
  const fileEl = $('#gFile');
  const fileInfo = $('#fileInfo');
  const trap = $('#gWebsite');
  const submitBtn = $('#gSubmit');
  const statusEl = $('#gStatus');
  const counter = $('#gCounter');

  // Debe coincidir con el límite del bucket "felicitaciones" en schema.sql (25 MB).
  const MAX_VIDEO_BYTES = 25 * 1024 * 1024;
  const MAX_IMAGE_INPUT_BYTES = 40 * 1024 * 1024;   // fotos originales: se reducen antes de enviar
  const MAX_SIDE = 1600;                             // lado más largo de la foto ya reducida
  const VIDEO_BY_EXTENSION = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime' };

  let busy = false;

  function say(message, kind) {
    statusEl.textContent = message;
    statusEl.dataset.kind = kind || '';
  }

  function formatSize(bytes) {
    return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }

  // ---------- Personalización con el nombre ----------
  function applyHonoree() {
    const fromUrl = new URLSearchParams(window.location.search).get('para');
    const name = (fromUrl || cfg.HONOREE_NAME || '').trim().slice(0, 40);
    if (!name) return;
    $('#guestTitle').textContent = `Felicita a ${name} 💌`;
    $('#guestIntro').textContent = `Escribe unas palabras para ${name} y, si quieres, suma una foto o un video. Quedará guardado en el mural de cumpleaños.`;
    document.title = `Felicita a ${name} 💌`;
  }

  // ---------- Fotos: se reducen en el celular antes de enviarlas ----------
  async function decodeImage(file) {
    if (window.createImageBitmap) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* se prueba otra forma */ }
      try { return await createImageBitmap(file); } catch (e) { /* se prueba otra forma */ }
    }
    const url = URL.createObjectURL(file);
    try {
      return await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = reject;
        img.src = url;
      });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async function shrinkImage(file) {
    const source = await decodeImage(file);
    const width = source.naturalWidth || source.width;
    const height = source.naturalHeight || source.height;
    const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';                       // los PNG con fondo transparente quedan sobre blanco
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    if (source.close) source.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (!blob) throw new Error('IMAGEN_ILEGIBLE');
    return new File([blob], 'foto.jpg', { type: 'image/jpeg' });
  }

  // Devuelve el archivo listo para enviar, o lanza un error con un motivo claro.
  async function prepareFile(file) {
    const extension = (file.name.split('.').pop() || '').toLowerCase();
    const type = file.type || VIDEO_BY_EXTENSION[extension] || '';

    if (type.startsWith('image/')) {
      if (file.size > MAX_IMAGE_INPUT_BYTES) throw new Error('FOTO_ENORME');
      try {
        return await shrinkImage(file);
      } catch (err) {
        throw new Error('IMAGEN_ILEGIBLE');
      }
    }
    if (Object.values(VIDEO_BY_EXTENSION).includes(type)) {
      if (file.size > MAX_VIDEO_BYTES) throw new Error('VIDEO_GRANDE');
      return file.type ? file : new File([file], file.name, { type });
    }
    throw new Error('FORMATO');
  }

  function friendlyError(err) {
    const text = (err && (err.message || err.error_description)) || String(err);
    if (/IMAGEN_ILEGIBLE/.test(text)) return 'No pude leer esa foto. Prueba con otra (JPG o PNG).';
    if (/FOTO_ENORME/.test(text)) return 'Esa foto es demasiado pesada. Prueba con otra.';
    if (/VIDEO_GRANDE/.test(text)) return 'El video pesa más de 25 MB. Grábalo en calidad baja o recórtalo.';
    if (/FORMATO/.test(text)) return 'Ese formato no sirve. Usa una foto (JPG, PNG) o un video (MP4, WebM, MOV).';
    if (/cupo_pendientes_lleno/.test(text)) return 'Hay muchas felicitaciones esperando aprobación. Inténtalo de nuevo en un rato.';
    if (/exceeded the maximum allowed size|too large|payload/i.test(text)) return 'El archivo es demasiado pesado (máximo 25 MB).';
    if (/mime type/i.test(text)) return 'Ese formato no está permitido. Usa JPG, PNG, MP4, WebM o MOV.';
    return 'No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.';
  }

  // ---------- Envío ----------
  function showThanks() {
    $('#formSection').hidden = true;
    $('#thanksSection').hidden = false;
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (window.Confetti) window.Confetti.burst(window.innerWidth / 2, window.innerHeight * 0.3, 110);
  }

  // Marca en este navegador: quien ya envió su felicitación no vuelve a ver el formulario.
  // (No es infalible: se salta con otro dispositivo o en incógnito; el admin aprueba todo igual.)
  const SENT_KEY = 'birthday_guest_sent';
  function alreadySent() {
    try { return localStorage.getItem(SENT_KEY) === '1'; } catch (e) { return false; }
  }
  function markSent() {
    try { localStorage.setItem(SENT_KEY, '1'); } catch (e) { /* sin almacenamiento: se ignora */ }
  }

  async function onSubmit(event) {
    event.preventDefault();
    if (busy) return;
    if (alreadySent()) { showThanks(); return; }

    if (trap.value) { showThanks(); return; }   // un robot llenó el campo oculto: se ignora en silencio

    const name = nameEl.value.trim();
    const message = messageEl.value.trim();
    const file = fileEl.files[0] || null;
    if (!name) { say('Escribe tu nombre para saber quién felicita 💗', 'error'); nameEl.focus(); return; }
    if (!message && !file) { say('Escribe un mensaje o agrega una foto o un video.', 'error'); messageEl.focus(); return; }

    busy = true;
    submitBtn.disabled = true;
    say(file ? 'Enviando… los videos pueden tardar un poco, no cierres la página.' : 'Enviando…');
    try {
      const ready = file ? await prepareFile(file) : null;
      const { error } = await Api.submitGuest({ name, message, file: ready });
      if (error) throw error;
      form.reset();
      counter.textContent = '0 / 500';
      fileInfo.textContent = '';
      say('');
      markSent();
      showThanks();
    } catch (err) {
      console.error('submitGuest:', err);
      say(friendlyError(err), 'error');
    } finally {
      busy = false;
      submitBtn.disabled = false;
    }
  }

  function onFileChange() {
    const file = fileEl.files[0];
    fileInfo.textContent = file ? `Archivo elegido: ${file.name} (${formatSize(file.size)})` : '';
    if (statusEl.dataset.kind === 'error') say('');
  }

  function init() {
    applyHonoree();
    if (Api.state === 'demo') $('#demoNotice').hidden = false;
    if (Api.state === 'lib-error') {
      $('#libNotice').hidden = false;
      $('#formSection').hidden = true;
      return;
    }
    form.addEventListener('submit', onSubmit);
    fileEl.addEventListener('change', onFileChange);
    messageEl.addEventListener('input', () => { counter.textContent = `${messageEl.value.length} / 500`; });
    if (alreadySent()) {
      $('#formSection').hidden = true;
      $('#thanksSection').hidden = false;
    }
  }

  init();
})();
