// Menú de inicio: escena pixel-art, personaje de ella y accesos.
(function () {
  const $ = (s) => document.querySelector(s);
  const M = window.AdvMap;
  const W = 160;
  const H = 120;

  function drawScene(canvas) {
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    const { px, rng, sprites } = M;
    const rand = rng(20261202);

    // Cielo en franjas
    ['#7fcdfb', '#96d8fc', '#b0e2fd', '#cdeafd', '#e6f0fb', '#fbe6f1'].forEach((c, i) => px(ctx, 0, i * 14, W, 14, c));
    // Colinas lejanas
    for (let x = 0; x < W; x++) {
      const h1 = 70 - Math.round(8 * Math.sin(x / 19) + 5 * Math.sin(x / 7 + 1));
      px(ctx, x, h1, 1, H - h1, '#8be062');
      const h2 = 80 - Math.round(6 * Math.sin(x / 13 + 2) + 3 * Math.sin(x / 5));
      px(ctx, x, h2, 1, H - h2, '#58b83c');
    }
    // Nubes
    sprites.cloud(ctx, 32, 18);
    sprites.cloud(ctx, 112, 30);
    sprites.cloud(ctx, 78, 9);
    // Castillo en la colina
    sprites.castle(ctx, 124, 76);
    // Pradera
    px(ctx, 0, 84, W, H - 84, '#6fcf4f');
    for (let i = 0; i < 90; i++) {
      const x = Math.floor(rand() * W);
      const y = 86 + Math.floor(rand() * (H - 86));
      px(ctx, x, y, 2, 1, rand() < 0.5 ? '#8be062' : '#58b83c');
    }
    // Camino de arena hacia el castillo
    for (let y = 84; y < H; y++) {
      const t = (y - 84) / (H - 84);
      const cx = 124 - t * 60 + Math.sin(t * 5) * 4;
      const half = 4 + t * 14;
      px(ctx, cx - half, y, half * 2, 1, '#f6dfa8');
      px(ctx, cx - half, y, 1, 1, '#e2bf7e');
      px(ctx, cx + half - 1, y, 1, 1, '#e2bf7e');
    }
    // Árboles y flores
    sprites.tree(ctx, 16, 96, true);
    sprites.tree(ctx, 142, 104, false);
    sprites.bush(ctx, 34, 108);
    const flowers = ['#ff6fae', '#ffffff', '#ffd23f', '#c9a6ff'];
    for (let i = 0; i < 16; i++) {
      const x = 4 + Math.floor(rand() * (W - 8));
      const y = 94 + Math.floor(rand() * 22);
      if (Math.abs(x - 80) < 22 && y > 100) continue;   // deja libre donde va el personaje
      sprites.flower(ctx, x, y, flowers[i % 4]);
    }
    // Globos
    [[18, 40, '#ff6fae'], [132, 46, '#ffd23f'], [148, 28, '#4fb5f5']].forEach(([x, y, c]) => {
      for (let yy = -4; yy <= 4; yy++) for (let xx = -3; xx <= 3; xx++) {
        const v = (xx * xx) / 12 + (yy * yy) / 20;
        if (v <= 1) px(ctx, x + xx, y + yy, 1, 1, v > 0.7 ? '#3a1d3f' : c);
      }
      px(ctx, x - 1, y - 2, 1, 1, '#ffffffcc');
      px(ctx, x, y + 5, 1, 7, '#3a1d3f');
    });
  }

  function showAvatar() {
    const av = window.Avatar.load();
    window.Avatar.paint($('#menuAvatar'), av, 0);
    const name = $('#menuName');
    if (av.name) { name.textContent = av.name; name.hidden = false; }
    if (!window.Avatar.hasSaved()) {
      const link = $('#menuChar');
      link.classList.add('is-new');
      const tag = document.createElement('span');
      tag.className = 'menu-tag';
      tag.textContent = '¡Nuevo!';
      link.append(tag);
      const hint = $('#menuHint');
      hint.textContent = 'Primero crea tu personaje 🎨 y luego empieza la aventura.';
      hint.hidden = false;
    }
  }

  // Flechas arriba/abajo para moverse por el menú, como en un juego.
  function keys() {
    const items = Array.from(document.querySelectorAll('.menu-item'));
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      const i = items.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown' ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
      items[next].focus();
      e.preventDefault();
    });
  }

  if (M && window.Avatar) {
    drawScene($('#menuScene'));
    showAvatar();
  }
  keys();
})();
