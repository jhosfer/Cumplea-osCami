// Personalizar el personaje y ver sus estadísticas.
(function () {
  const $ = (s) => document.querySelector(s);
  const A = window.Avatar;
  let av = A.load();
  const canvas = $('#charPreview');
  const nameInput = $('#charName');
  const savedMsg = $('#charSaved');
  let savedTimer = 0;

  const GROUPS = [
    { key: 'hair', label: 'Peinado', kind: 'text' },
    { key: 'hairColor', label: 'Color de pelo', kind: 'swatch', color: (o) => o.main },
    { key: 'skin', label: 'Piel', kind: 'swatch', color: (o) => o.main },
    { key: 'eyes', label: 'Ojos', kind: 'swatch', color: (o) => o.main },
    { key: 'dress', label: 'Vestido', kind: 'swatch', color: (o) => o.main },
    { key: 'acc', label: 'Accesorio', kind: 'text', icon: true }
  ];
  const buttons = {};   // key -> [{ btn, id }]

  function el(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; }

  function flash() {
    const ok = A.save(av);
    savedMsg.textContent = ok ? 'Guardado ✔' : 'No se pudo guardar en este navegador.';
    window.clearTimeout(savedTimer);
    savedTimer = window.setTimeout(() => { savedMsg.textContent = ''; }, 1800);
  }

  function refresh() {
    A.paint(canvas, av, 0);
    GROUPS.forEach((g) => buttons[g.key].forEach(({ btn, id }) => btn.setAttribute('aria-checked', String(av[g.key] === id))));
    if (nameInput.value !== av.name) nameInput.value = av.name;
  }

  function choose(key, id) { av = A.sanitize({ ...av, [key]: id }); refresh(); flash(); }

  function buildOptions() {
    const box = $('#charOptions');
    GROUPS.forEach((g) => {
      const set = el('div', 'char-group');
      const label = el('p', 'char-label', g.label);
      label.id = `lbl-${g.key}`;
      const row = el('div', `char-row char-row-${g.kind}`);
      row.setAttribute('role', 'radiogroup');
      row.setAttribute('aria-labelledby', label.id);
      buttons[g.key] = [];
      A.OPTIONS[g.key].forEach((o) => {
        const b = el('button', g.kind === 'swatch' ? 'opt opt-swatch' : 'opt opt-text');
        b.type = 'button';
        b.setAttribute('role', 'radio');
        b.setAttribute('aria-label', o.name);
        b.title = o.name;
        if (g.kind === 'swatch') b.style.background = g.color(o);
        else b.textContent = g.icon ? `${o.icon} ${o.name}` : o.name;
        b.addEventListener('click', () => choose(g.key, o.id));
        row.append(b);
        buttons[g.key].push({ btn: b, id: o.id });
      });
      set.append(label, row);
      box.append(set);
    });
  }

  async function loadStats() {
    if (!window.Api || window.Api.state === 'lib-error') return;
    const { data, error } = await window.Api.listStats();
    if (error || !data || !data.length) return;
    const list = $('#statsList');
    const fills = [];
    data.forEach((s) => {
      const v = Math.max(0, Math.min(100, Number(s.value) || 0));
      const li = el('li', 'stat');
      const head = el('div', 'stat-head');
      head.append(el('span', 'stat-icon', s.icon), el('span', 'stat-label', s.label), el('span', 'stat-value', String(v)));
      const bar = el('div', 'stat-bar');
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', `${s.label}: ${v} de 100`);
      const fill = el('div', 'stat-fill');
      fill.style.setProperty('--v', '0');
      bar.append(fill);
      li.append(head, bar);
      list.append(li);
      fills.push([fill, v]);
    });
    $('#statsCard').hidden = false;
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => fills.forEach(([f, v]) => f.style.setProperty('--v', String(v)))));
  }

  function init() {
    buildOptions();
    refresh();
    nameInput.addEventListener('input', () => { av = A.sanitize({ ...av, name: nameInput.value }); A.paint(canvas, av, 0); flash(); });
    $('#charRandom').addEventListener('click', () => { av = A.random(av.name); refresh(); flash(); });
    // La primera vez que entra, se guarda el aspecto inicial para que ya no se muestre como "nuevo".
    if (!A.hasSaved()) A.save(av);
    loadStats();
  }
  init();
})();
