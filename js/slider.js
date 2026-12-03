// Carrusel de fotos de la portada. Las fotos se administran desde el panel.
// Si no hay fotos (o no se pueden cargar), la sección queda oculta.
(function () {
  const root = document.getElementById('photoSlider');
  if (!root || !window.Api) return;
  const track = document.getElementById('sliderTrack');
  const dotsBox = document.getElementById('sliderDots');
  const caption = document.getElementById('sliderCaption');
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let slides = [];
  let dots = [];
  let index = 0;
  let timer = 0;
  let paused = false;

  function go(i, smooth) {
    index = (i + slides.length) % slides.length;
    const left = slides[index].el.offsetLeft - track.offsetLeft;
    track.scrollTo({ left, behavior: smooth && !reduce ? 'smooth' : 'auto' });
  }

  function mark(i) {
    index = i;
    dots.forEach((d, k) => { if (k === i) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current'); });
    caption.textContent = slides[i].caption || '';
  }

  function onScroll() {
    const w = track.clientWidth || 1;
    const i = Math.max(0, Math.min(slides.length - 1, Math.round(track.scrollLeft / w)));
    if (i !== index) mark(i);
  }

  function start() {
    if (reduce || slides.length < 2) return;
    window.clearInterval(timer);
    timer = window.setInterval(() => { if (!paused && !document.hidden) go(index + 1, true); }, 5000);
  }
  function pause() { paused = true; window.clearTimeout(pause.t); pause.t = window.setTimeout(() => { paused = false; }, 10000); }

  async function init() {
    const empty = document.getElementById('noPhotos');
    const [own, guests] = await Promise.all([window.Api.listPhotos(), window.Api.listGuestPhotos()]);
    const data = (own.data || []).map((p) => ({ caption: p.caption, url: window.Api.photoUrl(p.photo_path) }));
    // Fotos que mandaron los invitados y que el admin aceptó para el carrusel.
    const fromGuests = (guests.data || []).map((c) => {
      const who = (c.name || String(c.title || '').replace(/^Mensaje de\s+/i, '')).trim();
      return { caption: who ? `📸 ${who}` : '', url: window.Api.videoUrl(c.video_path) };
    });
    if ((own.error && guests.error) || (!data.length && !fromGuests.length)) { if (empty) empty.hidden = false; return; }
    slides = data.concat(fromGuests).filter((s) => s.url);
    if (!slides.length) { if (empty) empty.hidden = false; return; }
    slides.forEach((s, i) => {
      const fig = document.createElement('figure');
      fig.className = 'slide';
      // Fondo difuminado con la misma foto: rellena los lados sin recortar la foto principal.
      const bg = document.createElement('img');
      bg.className = 'slide-bg';
      bg.src = s.url;
      bg.alt = '';
      bg.setAttribute('aria-hidden', 'true');
      bg.loading = i === 0 ? 'eager' : 'lazy';
      fig.append(bg);
      const img = document.createElement('img');
      img.className = 'slide-img';
      img.src = s.url;
      img.alt = s.caption || `Foto ${i + 1} de ${slides.length}`;
      img.loading = i === 0 ? 'eager' : 'lazy';
      img.decoding = 'async';
      fig.append(img);
      track.append(fig);
      s.el = fig;
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'slider-dot';
      dot.setAttribute('aria-label', `Ir a la foto ${i + 1}`);
      dot.addEventListener('click', () => { pause(); go(i, true); });
      dotsBox.append(dot);
      dots.push(dot);
    });
    const many = slides.length > 1;
    root.querySelectorAll('.slider-btn').forEach((b) => { b.hidden = !many; });
    dotsBox.hidden = !many;
    $('prev', () => { pause(); go(index - 1, true); });
    $('next', () => { pause(); go(index + 1, true); });
    track.addEventListener('scroll', () => { window.requestAnimationFrame(onScroll); }, { passive: true });
    track.addEventListener('pointerdown', pause);
    track.addEventListener('mouseenter', () => { paused = true; });
    track.addEventListener('mouseleave', () => { paused = false; });
    window.addEventListener('resize', () => go(index, false));
    root.hidden = false;
    mark(0);
    start();
  }
  function $(name, fn) { const b = document.getElementById(`slider${name[0].toUpperCase()}${name.slice(1)}`); if (b) b.addEventListener('click', fn); }

  init();
})();
