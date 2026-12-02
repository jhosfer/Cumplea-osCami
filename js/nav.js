// Navegación y contador de la aventura.
// · En el inicio NO hay barra (ahí ya están las tarjetas y los botones de la
//   portada); solo se actualiza el contador del botón "Ir a la aventura".
// · En las demás páginas (felicitaciones, aventura, sorpresa) hay una barra fija.
(function () {
  const page = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const inAdventure = page === 'aventura.html' || page === 'sorpresa.html';
  const inCards = page === 'felicitaciones.html';

  let advLabel = null;
  if (inAdventure || inCards) {
    const items = [
      { icon: '🏠', label: 'Inicio', href: 'index.html', current: false },
      { icon: '💌', label: 'Felicitaciones', href: 'felicitaciones.html', current: inCards },
      { icon: '🗺️', label: 'Aventura', href: 'aventura.html', current: inAdventure, adv: true }
    ];
    const nav = document.createElement('nav');
    nav.className = 'site-nav';
    nav.setAttribute('aria-label', 'Navegación principal');
    const bar = document.createElement('div');
    bar.className = 'site-nav-bar';
    items.forEach((it) => {
      const a = document.createElement('a');
      a.className = 'site-nav-link';
      a.href = it.href;
      if (it.current) a.setAttribute('aria-current', 'page');
      const icon = document.createElement('span');
      icon.className = 'site-nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = it.icon;
      const label = document.createElement('span');
      label.textContent = it.label;
      if (it.adv) advLabel = label;
      a.append(icon, label);
      bar.append(a);
    });
    nav.append(bar);
    document.body.prepend(nav);
  }

  // Contador "1/4" (si no se puede consultar, queda sin número).
  async function showProgress() {
    try {
      if (!window.Api || window.Api.state === 'lib-error') return;
      const { data } = await window.Api.adventureMap();
      if (!Array.isArray(data) || !data.length) return;
      const done = data.filter((x) => x.status === 'completed').length;
      if (advLabel) advLabel.textContent = `Aventura · ${done}/${data.length}`;
      const hero = document.getElementById('heroAdv');
      if (hero) hero.textContent = `🗺️ Ir a la aventura · ${done} de ${data.length}`;
    } catch (e) { /* sin contador */ }
  }
  showProgress();
})();
