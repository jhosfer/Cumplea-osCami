// Portada: pone el nombre de la persona en el título (config.js o ?para=Nombre).
(function () {
  const cfg = window.APP_CONFIG || {};
  const fromUrl = new URLSearchParams(window.location.search).get('para');
  const name = (fromUrl || cfg.HONOREE_NAME || '').trim().slice(0, 40);
  const title = document.getElementById('heroTitle');
  if (!name || !title) return;
  title.textContent = `¡Feliz cumpleaños, ${name}! 🎂`;
  document.title = `¡Feliz cumpleaños, ${name}! 🎂`;
})();
