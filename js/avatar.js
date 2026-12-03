// Personaje de la aventura: sprite pixel-art ORIGINAL de 16 x 22 píxeles con
// piezas combinables (peinado, colores, accesorio). Se guarda en el propio
// navegador de quien juega (localStorage); no se envía a ningún servidor.
(function () {
  const KEY = 'cumple_avatar_v1';
  const NAME_MAX = 16;

  const OPTIONS = {
    hair: [
      { id: 'largo', name: 'Largo' },
      { id: 'corto', name: 'Corto' },
      { id: 'coletas', name: 'Coletas' },
      { id: 'mono', name: 'Moño' }
    ],
    hairColor: [
      { id: 'rosa', name: 'Rosa', main: '#ff6fae', hi: '#ffb6d9' },
      { id: 'castano', name: 'Castaño', main: '#7a4a2b', hi: '#a8714a' },
      { id: 'negro', name: 'Negro', main: '#443250', hi: '#74628a' },
      { id: 'rubio', name: 'Rubio', main: '#f2c94c', hi: '#ffe38a' },
      { id: 'pelirrojo', name: 'Pelirrojo', main: '#d9482b', hi: '#ff8a5c' },
      { id: 'morado', name: 'Morado', main: '#9a6bff', hi: '#c9a6ff' },
      { id: 'azul', name: 'Azul', main: '#3aa0e0', hi: '#7fd0f7' },
      { id: 'plata', name: 'Plata', main: '#c9cdd6', hi: '#f2f4f8' }
    ],
    skin: [
      { id: 'muyclara', name: 'Muy clara', main: '#ffe6d6', blush: '#ffa7a7' },
      { id: 'clara', name: 'Clara', main: '#ffdcbf', blush: '#ff9db1' },
      { id: 'trigueña', name: 'Trigueña', main: '#f0b98d', blush: '#e8806f' },
      { id: 'canela', name: 'Canela', main: '#d99a6c', blush: '#c9605a' },
      { id: 'morena', name: 'Morena', main: '#a8693f', blush: '#9a3d3a' },
      { id: 'oscura', name: 'Oscura', main: '#6b3f26', blush: '#a64a43' }
    ],
    eyes: [
      { id: 'oscuros', name: 'Oscuros', main: '#3a1d3f' },
      { id: 'cafe', name: 'Café', main: '#7a4520' },
      { id: 'azules', name: 'Azules', main: '#2477b8' },
      { id: 'verdes', name: 'Verdes', main: '#2f9e4f' },
      { id: 'violeta', name: 'Violeta', main: '#8a4fe0' }
    ],
    dress: [
      { id: 'morado', name: 'Morado', main: '#9a6bff', shade: '#7a4fe0', belt: '#ffd23f' },
      { id: 'rosa', name: 'Rosa', main: '#ff7ab8', shade: '#e0508f', belt: '#ffd23f' },
      { id: 'celeste', name: 'Celeste', main: '#4fb5f5', shade: '#2f8fd0', belt: '#ffd23f' },
      { id: 'verde', name: 'Verde', main: '#4cc46a', shade: '#2f9a4e', belt: '#ffd23f' },
      { id: 'amarillo', name: 'Amarillo', main: '#ffd93d', shade: '#e0b418', belt: '#ff8a3d' },
      { id: 'rojo', name: 'Rojo', main: '#ee4b5f', shade: '#c42f45', belt: '#ffd23f' },
      { id: 'turquesa', name: 'Turquesa', main: '#2fd0c0', shade: '#1ea396', belt: '#ffd23f' },
      { id: 'blanco', name: 'Blanco', main: '#fdf6ff', shade: '#d9c7e8', belt: '#ff6fae' }
    ],
    acc: [
      { id: 'corona', name: 'Corona', icon: '👑' },
      { id: 'lazo', name: 'Lazo', icon: '🎀' },
      { id: 'flor', name: 'Flor', icon: '🌸' },
      { id: 'gafas', name: 'Gafas', icon: '🕶️' },
      { id: 'nada', name: 'Ninguno', icon: '✖️' }
    ]
  };

  const DEFAULT = { name: '', hair: 'largo', hairColor: 'rosa', skin: 'clara', eyes: 'oscuros', dress: 'morado', acc: 'corona' };
  const FIELDS = ['hair', 'hairColor', 'skin', 'eyes', 'dress', 'acc'];

  function find(group, id) { return OPTIONS[group].find((o) => o.id === id); }

  // Deja solo valores válidos (lo que viene de localStorage nunca se da por bueno).
  function sanitize(raw) {
    const out = { ...DEFAULT };
    if (raw && typeof raw === 'object') {
      FIELDS.forEach((f) => { if (typeof raw[f] === 'string' && find(f, raw[f])) out[f] = raw[f]; });
      if (typeof raw.name === 'string') out.name = raw.name.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, NAME_MAX);
    }
    return out;
  }

  function hasSaved() {
    try { return !!window.localStorage.getItem(KEY); } catch (e) { return false; }
  }
  function load() {
    try {
      const txt = window.localStorage.getItem(KEY);
      if (txt) return sanitize(JSON.parse(txt));
    } catch (e) { /* sin guardado */ }
    return { ...DEFAULT };
  }
  function save(av) {
    try { window.localStorage.setItem(KEY, JSON.stringify(sanitize(av))); return true; } catch (e) { return false; }
  }
  function random(keepName) {
    const out = { ...DEFAULT, name: keepName || '' };
    FIELDS.forEach((f) => { const list = OPTIONS[f]; out[f] = list[Math.floor(Math.random() * list.length)].id; });
    return out;
  }

  // ---------- Dibujo ----------
  // Letras: K contorno · P pelo · H brillo del pelo · S piel · B mejilla · E ojos
  // M boca · D vestido · d sombra del vestido · T cinturón · G dorado · W blanco
  const HEAD = [
    '....KPPPPPPK....',
    '...KPPHHPPPPK...',
    '..KPPPHHPPPPPK..',
    '..KPPSSSSSSPPK..',
    '..KPPSESSESPPK..',
    '..KPPSBSSBSPPK..',
    '..KPPSSMMSSPPK..'
  ];
  const LONG = [
    '..KPP.SSSS.PPK..',
    '..KPPDDSSDDPPK..',
    '..KPDDDDDDDDPK..',
    '..KPDWDDDDWDPK..',
    '..KPTTTTTTTTPK..',
    '.KPPDDDDDDDDPPK.',
    '.KPDDDDDDDDDDPK.',
    'KPPDDdDDDDdDDPPK',
    'KPDDDDDDDDDDDDPK',
    '.KDDDdDDDDdDDDK.',
    '.KWWWWWWWWWWWWK.',
    '..KKKKKKKKKKKK..'
  ];
  const SHORT = [
    '...KKPSSSSPKK...',
    '....KDDSSDDK....',
    '...KDDDDDDDDK...',
    '...KDWDDDDWDK...',
    '...KTTTTTTTTK...',
    '..KDDDDDDDDDDK..',
    '..KDDDDDDDDDDK..',
    '.KDDdDDDDDDdDDK.',
    '.KDDDDDDDDDDDDK.',
    'KDDDdDDDDDDdDDDK',
    '.KWWWWWWWWWWWWK.',
    '..KKKKKKKKKKKK..'
  ];
  const FEET = [
    '....KK....KK....',
    '...KK.......KK..',
    '.....KK..KK.....'
  ];
  const BLANK = '................';

  function put(grid, x, y, ch) { if (grid[y] && x >= 0 && x < 16) grid[y][x] = ch; }

  function build(av, frame) {
    const top = av.hair === 'mono' ? ['......KKKK......', '.....KPHPPK.....'] : [BLANK, BLANK];
    const rows = top.concat(HEAD, av.hair === 'largo' ? LONG : SHORT, [FEET[frame] || FEET[0]]);
    const g = rows.map((r) => r.split(''));

    if (av.hair === 'coletas') {                 // dos coletas a los lados
      [[0, 1, 2], [15, 14, 13]].forEach(([o, m, e]) => {
        put(g, m, 6, 'T');
        for (let y = 7; y <= 12; y++) { put(g, o, y, 'K'); put(g, m, y, y === 12 ? 'H' : 'P'); if (y >= 9) put(g, e, y, 'K'); }
        put(g, o, 13, 'K'); put(g, m, 13, 'K'); put(g, e, 13, 'K');
      });
    }

    if (av.acc === 'corona') {
      ['.....G.GG.G.....', '.....GGGGGG.....'].forEach((r, y) => r.split('').forEach((c, x) => { if (c !== '.') put(g, x, y, c); }));
    } else if (av.acc === 'lazo') {              // moño de listón arriba a la derecha
      ['.KK.KK.', 'KWWKWWK', 'KWWKWWK', '.KK.KK.'].forEach((r, dy) => r.split('').forEach((c, dx) => { if (c !== '.') put(g, 8 + dx, dy, c); }));
    } else if (av.acc === 'flor') {              // florcita blanca de centro dorado
      ['KWK', 'WGW', 'KWK'].forEach((r, dy) => r.split('').forEach((c, dx) => put(g, 10 + dx, 2 + dy, c)));
    } else if (av.acc === 'gafas') {             // lentes oscuros con brillo
      [[5, 6], [6, 6], [5, 7], [6, 7], [7, 6], [8, 6], [9, 6], [10, 6], [9, 7], [10, 7]].forEach(([x, y]) => put(g, x, y, 'K'));
      put(g, 5, 6, 'W'); put(g, 9, 6, 'W');
    }
    return g;
  }

  function colors(av) {
    const hair = find('hairColor', av.hairColor);
    const skin = find('skin', av.skin);
    const dress = find('dress', av.dress);
    return {
      K: '#3a1d3f', P: hair.main, H: hair.hi, S: skin.main, B: skin.blush,
      E: find('eyes', av.eyes).main, M: '#d6456b', D: dress.main, d: dress.shade,
      T: dress.belt, G: '#ffd23f', W: '#ffffff'
    };
  }

  // Dibuja el personaje en un <canvas>. frame: 0 parado, 1 y 2 caminando.
  function paint(canvas, avatar, frame) {
    const av = sanitize(avatar);
    if (canvas.width !== 16) canvas.width = 16;
    if (canvas.height !== 22) canvas.height = 22;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, 16, 22);
    const pal = colors(av);
    build(av, frame || 0).forEach((row, y) => {
      row.forEach((ch, x) => {
        if (ch === '.') return;
        ctx.fillStyle = pal[ch] || '#000';
        ctx.fillRect(x, y, 1, 1);
      });
    });
  }

  window.Avatar = { OPTIONS, DEFAULT, NAME_MAX, sanitize, hasSaved, load, save, random, paint };
})();
