// Mapa pixel-art ORIGINAL de la aventura y la princesa de pelo rosado.
// Todo se dibuja con código (rectángulos de píxeles) sobre un lienzo pequeño
// de 160 x 240 que el navegador amplía sin suavizar. Ningún dibujo viene de
// otro juego ni de otro personaje.
(function () {
  const W = 160;
  const H = 240;

  const C = {
    ink: '#3a1d3f',
    grass: '#6fcf4f', grass2: '#58b83c', grass3: '#8be062',
    water: '#3aa0e0', water2: '#7fd0f7', waterDark: '#2477b8',
    sand: '#f6dfa8', sand2: '#e2bf7e', sandDark: '#b98f4e',
    stone: '#f1e6f2', stoneShade: '#cdbfd2',
    roof: '#ff6fae', roofDark: '#d6407f', gold: '#ffd23f'
  };

  // ---------- Utilidades de dibujo ----------
  function px(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function rng(seed) {                       // números "al azar" siempre iguales
    let a = seed;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Elipse de píxeles con borde, luz arriba a la izquierda y sombra abajo.
  function blob(ctx, cx, cy, rx, ry, colors) {
    for (let y = -ry; y <= ry; y++) {
      for (let x = -rx; x <= rx; x++) {
        const v = (x * x) / (rx * rx) + (y * y) / (ry * ry);
        if (v > 1) continue;
        let color = colors.fill;
        if (v > 0.72) color = colors.outline;
        else if (x < -rx * 0.15 && y < -ry * 0.2 && v < 0.5) color = colors.hi;
        else if (y > ry * 0.35 && x > -rx * 0.3) color = colors.lo;
        px(ctx, cx + x, cy + y, 1, 1, color);
      }
    }
  }

  function circle(ctx, cx, cy, r, color) {
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        if (x * x + y * y <= r * r + r * 0.4) px(ctx, cx + x, cy + y, 1, 1, color);
      }
    }
  }

  // ---------- Distribución de las estaciones ----------
  // Las estaciones van zigzagueando de abajo hacia arriba; el camino da
  // vueltas en ángulo recto, como en los mapas de aventura clásicos.
  function layout(n) {
    const count = Math.max(1, n);
    const top = count > 1 ? 56 : 120;
    const bottom = 196;
    const start = { x: 80, y: 226 };
    const nodes = [];
    const route = [start];
    let prev = start;
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0 : i / (count - 1);
      const node = { x: i % 2 === 0 ? 46 : 114, y: Math.round(bottom - t * (bottom - top)) };
      const midY = Math.round((prev.y + node.y) / 2);
      route.push({ x: prev.x, y: midY }, { x: node.x, y: midY }, { x: node.x, y: node.y });
      node.routeIndex = route.length - 1;
      nodes.push(node);
      prev = node;
    }
    return { nodes, route, start, last: nodes[nodes.length - 1] };
  }

  // Distancia de un punto a un tramo recto del camino.
  function distToSegment(x, y, a, b) {
    const minX = Math.min(a.x, b.x), maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y), maxY = Math.max(a.y, b.y);
    const dx = Math.max(minX - x, 0, x - maxX);
    const dy = Math.max(minY - y, 0, y - maxY);
    return Math.hypot(dx, dy);
  }

  // ---------- Dibujos sueltos ----------
  function drawBush(ctx, x, y) {
    blob(ctx, x, y, 7, 5, { fill: '#4cbf3a', outline: '#1f6b2b', hi: '#8be062', lo: '#37992d' });
  }

  function drawTree(ctx, x, y, blossom) {
    px(ctx, x - 1, y - 1, 3, 7, '#7a4a2a');
    px(ctx, x + 1, y - 1, 1, 7, '#5c3720');
    blob(ctx, x, y - 7, 7, 8, blossom
      ? { fill: '#ffb3d9', outline: '#c2467f', hi: '#ffe0ef', lo: '#f08cbd' }
      : { fill: '#38b24a', outline: '#1b5e2a', hi: '#7fe06a', lo: '#278a38' });
  }

  function drawFlower(ctx, x, y, color) {
    px(ctx, x, y - 1, 1, 1, color);
    px(ctx, x - 1, y, 1, 1, color);
    px(ctx, x + 1, y, 1, 1, color);
    px(ctx, x, y + 1, 1, 1, color);
    px(ctx, x, y, 1, 1, C.gold);
  }

  function drawRock(ctx, x, y) {
    blob(ctx, x, y, 4, 3, { fill: '#b8b0c0', outline: '#5a5068', hi: '#e0dae8', lo: '#8a8298' });
  }

  function drawCloud(ctx, x, y) {
    blob(ctx, x, y, 11, 4, { fill: '#ffffff', outline: '#dcefff', hi: '#ffffff', lo: '#e6f3ff' });
    blob(ctx, x - 4, y - 3, 5, 3, { fill: '#ffffff', outline: '#dcefff', hi: '#ffffff', lo: '#e6f3ff' });
  }

  function cone(ctx, cx, topY, baseW, h, color, dark) {
    for (let r = 0; r < h; r++) {
      const w = Math.max(1, Math.round((baseW * (r + 1)) / h));
      px(ctx, cx - w / 2, topY + r, w, 1, color);
      px(ctx, cx - w / 2, topY + r, 1, 1, dark);
      px(ctx, cx + w / 2 - 1, topY + r, 1, 1, dark);
    }
  }

  // Castillo rosa (diseño propio) que marca la última estación.
  function drawCastle(ctx, cx, bottom) {
    const outline = C.ink;
    const tower = (x) => {
      px(ctx, x - 1, bottom - 27, 11, 27, outline);
      px(ctx, x, bottom - 26, 9, 26, C.stone);
      px(ctx, x + 6, bottom - 26, 3, 26, C.stoneShade);
      for (let b = 0; b < 3; b++) px(ctx, x + b * 4, bottom - 29, 2, 3, outline);
      cone(ctx, x + 4.5, bottom - 38, 13, 11, C.roof, C.roofDark);
    };
    tower(cx - 19);
    tower(cx + 10);
    // Cuerpo central
    px(ctx, cx - 11, bottom - 21, 22, 21, outline);
    px(ctx, cx - 10, bottom - 20, 20, 20, C.stone);
    px(ctx, cx + 5, bottom - 20, 5, 20, C.stoneShade);
    for (let b = 0; b < 4; b++) px(ctx, cx - 10 + b * 6, bottom - 24, 3, 4, outline);
    // Torre central con bandera
    px(ctx, cx - 6, bottom - 33, 12, 14, outline);
    px(ctx, cx - 5, bottom - 32, 10, 13, C.stone);
    cone(ctx, cx, bottom - 44, 16, 12, C.roof, C.roofDark);
    px(ctx, cx, bottom - 53, 1, 10, outline);
    px(ctx, cx + 1, bottom - 53, 5, 1, C.gold);
    px(ctx, cx + 1, bottom - 52, 4, 1, C.gold);
    px(ctx, cx + 1, bottom - 51, 2, 1, C.gold);
    // Puerta y ventanas
    px(ctx, cx - 3, bottom - 9, 6, 9, outline);
    px(ctx, cx - 2, bottom - 11, 4, 2, outline);
    px(ctx, cx - 1, bottom - 6, 1, 1, C.gold);
    px(ctx, cx - 1, bottom - 29, 2, 4, outline);
    px(ctx, cx - 16, bottom - 20, 2, 4, outline);
    px(ctx, cx + 14, bottom - 20, 2, 4, outline);
  }

  function drawStartFlag(ctx, x, y) {
    px(ctx, x, y - 16, 1, 17, '#6b4b3a');
    for (let r = 0; r < 6; r++) px(ctx, x + 1, y - 16 + r, 7 - Math.abs(r - 2) * 2, 1, C.roof);
    px(ctx, x - 1, y + 1, 3, 1, '#6b4b3a');
  }

  // ---------- Mapa completo ----------
  function draw(canvas, n) {
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    const L = layout(n);
    const rand = rng(11);

    // Pasto con matitas
    px(ctx, 0, 0, W, H, C.grass);
    for (let i = 0; i < 170; i++) {
      const x = Math.floor(rand() * W), y = Math.floor(rand() * H);
      px(ctx, x, y, 2, 1, C.grass2);
      px(ctx, x + 1, y - 1, 1, 1, C.grass3);
    }

    // Río a la derecha y estanque a la izquierda
    for (let y = 0; y < H; y++) {
      const edge = 146 + Math.round(2 * Math.sin(y / 11));
      px(ctx, edge - 2, y, 2, 1, C.sandDark);
      px(ctx, edge, y, W - edge, 1, C.water);
      if (y % 7 === 0) px(ctx, edge + 3 + ((y * 5) % 6), y, 4, 1, C.water2);
    }
    blob(ctx, 6, 158, 20, 26, { fill: C.water, outline: C.waterDark, hi: C.water2, lo: C.waterDark });
    px(ctx, 8, 150, 5, 1, C.water2);
    px(ctx, 5, 166, 6, 1, C.water2);

    // Colina
    blob(ctx, 10, 78, 24, 20, { fill: '#7bdc5a', outline: '#2f7a2c', hi: '#a5ee7c', lo: '#58b83c' });

    // Camino
    const seg = [];
    for (let i = 0; i < L.route.length - 1; i++) seg.push([L.route[i], L.route[i + 1]]);
    const strip = (extra, color) => seg.forEach(([a, b]) => {
      px(ctx, Math.min(a.x, b.x) - extra, Math.min(a.y, b.y) - extra,
        Math.abs(a.x - b.x) + extra * 2 + 1, Math.abs(a.y - b.y) + extra * 2 + 1, color);
    });
    strip(5, C.sandDark);
    strip(4, C.sand);
    for (let i = 0; i < 90; i++) {
      const [a, b] = seg[Math.floor(rand() * seg.length)];
      px(ctx, Math.min(a.x, b.x) - 3 + Math.floor(rand() * (Math.abs(a.x - b.x) + 6)),
        Math.min(a.y, b.y) - 3 + Math.floor(rand() * (Math.abs(a.y - b.y) + 6)), 1, 1, C.sand2);
    }

    // Plazas de las estaciones
    L.nodes.forEach((nd) => {
      circle(ctx, nd.x, nd.y, 12, C.sandDark);
      circle(ctx, nd.x, nd.y, 10, C.sand);
    });
    drawStartFlag(ctx, L.start.x + 14, L.start.y);

    // Decoración al azar, sin tapar el camino, las plazas ni el castillo
    const placed = [];
    const types = ['bush', 'bush', 'bush', 'tree', 'tree', 'flower', 'flower', 'flower', 'rock'];
    const radius = { bush: 8, tree: 9, flower: 4, rock: 5 };
    for (let attempt = 0; attempt < 700 && placed.length < 40; attempt++) {
      const type = types[Math.floor(rand() * types.length)];
      const r = radius[type];
      const x = 6 + Math.floor(rand() * (W - 12));
      const y = 14 + Math.floor(rand() * (H - 24));
      if (x + r > 142) continue;                                             // río
      if (((x - 6) / (22 + r)) ** 2 + ((y - 158) / (28 + r)) ** 2 < 1) continue;   // estanque
      if (((x - 10) / (26 + r)) ** 2 + ((y - 78) / (22 + r)) ** 2 < 1) continue;   // colina
      if (Math.abs(x - L.last.x) < 26 + r && y < L.last.y + 6) continue;          // castillo
      if (Math.hypot(x - L.start.x, y - L.start.y) < 22 + r) continue;             // salida
      if (seg.some(([a, b]) => distToSegment(x, y, a, b) < 8 + r)) continue;      // camino
      if (L.nodes.some((nd) => Math.hypot(x - nd.x, y - nd.y) < 17 + r)) continue; // plazas
      if (placed.some((p) => Math.hypot(x - p.x, y - p.y) < (r + p.r) * 0.85)) continue;
      placed.push({ x, y, r, type, blossom: rand() < 0.45, color: ['#ff6fae', '#ffffff', '#ffd23f', '#c9a6ff'][Math.floor(rand() * 4)] });
    }
    placed.sort((a, b) => a.y - b.y).forEach((p) => {
      if (p.type === 'bush') drawBush(ctx, p.x, p.y);
      else if (p.type === 'tree') drawTree(ctx, p.x, p.y, p.blossom);
      else if (p.type === 'flower') drawFlower(ctx, p.x, p.y, p.color);
      else drawRock(ctx, p.x, p.y);
    });

    // Castillo en la última estación y nubes en el lado libre
    drawCastle(ctx, L.last.x, L.last.y - 13);
    const cloudSide = L.last.x < 80 ? 1 : 0;
    drawCloud(ctx, cloudSide ? 118 : 40, 18);
    drawCloud(ctx, cloudSide ? 140 : 18, 44);
    return L;
  }

  // ---------- La princesa (personaje original, pelo rosado) ----------
  const PALETTE = {
    K: '#3a1d3f', P: '#ff6fae', H: '#ffb6d9', S: '#ffdcbf', E: '#3a1d3f',
    B: '#ff9db1', M: '#d6456b', G: '#ffd23f', D: '#9a6bff', d: '#7a4fe0', W: '#ffffff'
  };
  const BODY = [
    '.....G.GG.G.....',
    '.....GGGGGG.....',
    '....KPPPPPPK....',
    '...KPPHHPPPPK...',
    '..KPPPHHPPPPPK..',
    '..KPPSSSSSSPPK..',
    '..KPPSESSESPPK..',
    '..KPPSBSSBSPPK..',
    '..KPPSSMMSSPPK..',
    '..KPP.SSSS.PPK..',
    '..KPPDDSSDDPPK..',
    '..KPDDDDDDDDPK..',
    '..KPDWDDDDWDPK..',
    '..KPGGGGGGGGPK..',
    '.KPPDDDDDDDDPPK.',
    '.KPDDDDDDDDDDPK.',
    'KPPDDdDDDDdDDPPK',
    'KPDDDDDDDDDDDDPK',
    '.KDDDdDDDDdDDDK.',
    '.KWWWWWWWWWWWWK.',
    '..KKKKKKKKKKKK..'
  ];
  const FEET = [
    '....KK....KK....',
    '...KK.......KK..',
    '.....KK..KK.....'
  ];

  function paintPrincess(canvas, frame) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    BODY.concat([FEET[frame] || FEET[0]]).forEach((row, y) => {
      for (let x = 0; x < row.length; x++) {
        const ch = row[x];
        if (ch !== '.') px(ctx, x, y, 1, 1, PALETTE[ch]);
      }
    });
  }

  // Maneja a la princesa sobre el mapa: ponerla, hacerla caminar, saltar y negar.
  function createPrincess(el) {
    el.width = 16;
    el.height = 22;
    paintPrincess(el, 0);
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let at = { x: 80, y: 226 };
    let bob = 0;
    let shift = 0;

    function put() {
      el.style.left = `${((at.x + shift) / W) * 100}%`;
      el.style.top = `${((at.y - bob) / H) * 100}%`;
    }
    function place(point) { at = { x: point.x, y: point.y }; bob = 0; shift = 0; paintPrincess(el, 0); put(); }

    // Anima durante `ms` milisegundos; step(t) recibe 0..1.
    function animate(ms, step) {
      return new Promise((resolve) => {
        if (reduce) { step(1); resolve(); return; }
        const t0 = performance.now();
        (function tick(now) {
          const t = Math.min(1, (now - t0) / ms);
          step(t);
          if (t < 1) requestAnimationFrame(tick); else resolve();
        })(t0);
      });
    }

    function walk(points) {
      if (!points.length) return Promise.resolve();
      if (reduce) { place(points[points.length - 1]); return Promise.resolve(); }
      const SPEED = 46;                                   // píxeles del mapa por segundo
      const lengths = [];
      let total = 0;
      let prev = at;
      points.forEach((p) => { const d = Math.hypot(p.x - prev.x, p.y - prev.y); lengths.push(d); total += d; prev = p; });
      const origin = at;
      return animate((total / SPEED) * 1000, (t) => {
        let dist = t * total;
        let from = origin;
        for (let i = 0; i < points.length; i++) {
          if (dist <= lengths[i] || i === points.length - 1) {
            const k = lengths[i] ? Math.min(1, dist / lengths[i]) : 1;
            at = { x: from.x + (points[i].x - from.x) * k, y: from.y + (points[i].y - from.y) * k };
            break;
          }
          dist -= lengths[i];
          from = points[i];
        }
        const phase = Math.floor((t * total) / 5) % 4;
        paintPrincess(el, [1, 0, 2, 0][phase]);
        bob = Math.abs(Math.sin((t * total) / 3)) * 1.5;
        put();
      }).then(() => { bob = 0; paintPrincess(el, 0); put(); });
    }

    function celebrate() {                                // saltitos de alegría
      return animate(1200, (t) => { bob = Math.abs(Math.sin(t * Math.PI * 3)) * 7; put(); })
        .then(() => { bob = 0; put(); });
    }

    function shake() {                                    // "mmm, esa no es"
      return animate(450, (t) => { shift = Math.sin(t * Math.PI * 6) * 2.5 * (1 - t); put(); })
        .then(() => { shift = 0; put(); });
    }

    return { place, walk, celebrate, shake };
  }

  window.AdvMap = { W, H, layout, draw, createPrincess };
})();
