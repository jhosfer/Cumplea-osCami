// Navegación y contador de la aventura.
// · En el menú de inicio NO hay barra (el menú ya es la navegación); solo se
//   actualiza el texto del botón de la aventura ("Continuar · 2/4").
// · En las demás páginas hay una barra fija: Menú · Aventura · Personaje · Recuerdos.
//   Felicitaciones cuelga de Recuerdos.
(function () {
  const page = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const inAdventure = page === 'aventura.html' || page === 'sorpresa.html';
  const inMemories = page === 'recuerdos.html' || page === 'felicitaciones.html';
  const inCharacter = page === 'personaje.html';
  const isMenu = page === 'index.html' || page === '';

  let advBadge = null;
  if (!isMenu && (inAdventure || inMemories || inCharacter)) {
    const items = [
      { icon: '🏠', label: 'Menú', href: 'index.html', current: false },
      { icon: '🗺️', label: 'Aventura', href: 'aventura.html', current: inAdventure, adv: true },
      { icon: '🎨', label: 'Personaje', href: 'personaje.html', current: inCharacter },
      { icon: '📷', label: 'Recuerdos', href: 'recuerdos.html', current: inMemories }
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
      a.setAttribute('aria-label', it.label);
      if (it.current) a.setAttribute('aria-current', 'page');
      const icon = document.createElement('span');
      icon.className = 'site-nav-icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = it.icon;
      const label = document.createElement('span');
      label.className = 'site-nav-label';
      label.textContent = it.label;
      a.append(icon, label);
      if (it.adv) {
        advBadge = document.createElement('span');
        advBadge.className = 'site-nav-badge';
        advBadge.hidden = true;
        a.append(advBadge);
      }
      bar.append(a);
    });
    nav.append(bar);
    document.body.prepend(nav);
  }

  function a11y(node, text) { if (node.parentElement) node.parentElement.setAttribute('aria-label', `Aventura, ${text}`); }

  // Contador "1/4" (si no se puede consultar, queda sin número).
  async function showProgress() {
    try {
      if (!window.Api || window.Api.state === 'lib-error') return;
      const { data } = await window.Api.adventureMap();
      if (!Array.isArray(data) || !data.length) return;
      const done = data.filter((x) => x.status === 'completed').length;
      if (advBadge) { advBadge.textContent = `${done}/${data.length}`; advBadge.hidden = false; a11y(advBadge, `${done} de ${data.length} estaciones`); }
      const start = document.getElementById('menuAdv');
      const startLabel = start && start.querySelector('.menu-label');
      if (startLabel) {
        if (done >= data.length) { startLabel.textContent = `Ver mi sorpresa · ${done}/${data.length}`; start.setAttribute('href', 'sorpresa.html'); }
        else if (done > 0) startLabel.textContent = `Continuar · ${done}/${data.length}`;
      }
    } catch (e) { /* sin contador */ }
  }
  showProgress();
})();
