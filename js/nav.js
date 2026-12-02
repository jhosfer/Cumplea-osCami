// Barra de navegación para moverse entre Inicio, Felicitaciones y Aventura.
// Se pega sola al principio de la página (sticky) y marca dónde estás.
(function () {
  const page = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
  const onAdventure = page === 'aventura.html';

  const items = [
    { id: 'inicio', icon: '🏠', label: 'Inicio', href: 'index.html' },
    { id: 'felicitaciones', icon: '💌', label: 'Felicitaciones', href: 'index.html#sorpresas' },
    { id: 'aventura', icon: '🗺️', label: 'Aventura', href: 'aventura.html' }
  ];

  const nav = document.createElement('nav');
  nav.className = 'site-nav';
  nav.setAttribute('aria-label', 'Navegación principal');
  const bar = document.createElement('div');
  bar.className = 'site-nav-bar';
  const links = {};
  items.forEach((it) => {
    const a = document.createElement('a');
    a.className = 'site-nav-link';
    a.href = it.href;
    const icon = document.createElement('span');
    icon.className = 'site-nav-icon';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = it.icon;
    const label = document.createElement('span');
    label.textContent = it.label;
    a.append(icon, label);
    bar.append(a);
    links[it.id] = a;
  });
  nav.append(bar);
  document.body.prepend(nav);

  function activate(id) {
    Object.entries(links).forEach(([key, a]) => {
      if (key === id) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  if (onAdventure) { activate('aventura'); return; }

  // En el inicio: "Felicitaciones" se marca al llegar a la sección de tarjetas.
  activate('inicio');
  const section = document.getElementById('sorpresas');
  if (section && 'IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      entries.forEach((e) => activate(e.isIntersecting ? 'felicitaciones' : 'inicio'));
    }, { rootMargin: '-35% 0px -45% 0px' }).observe(section);
  }
})();
