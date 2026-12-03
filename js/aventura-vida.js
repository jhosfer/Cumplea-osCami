// Capa viva del mapa de la aventura (pixel-art, todo dibujado con código):
//   · Vida: nubes que flotan, brillos en el agua, flores que titilan y mariposas.
//   · Progreso: el mapa empieza entre neblina y va despertando con cada estación
//     (la neblina se retira, florecen flores y brillos alrededor de la plaza).
//   · Castillo: al terminar se abre la puerta, se encienden las ventanas y salen
//     fuegos artificiales de píxeles.
// Con "reducir movimiento" activado, no hay bucle: se dibuja un solo cuadro.
(function () {
  const W = 160;
  const H = 240;
  const FRAME_MS = 80;                        // ~12 cuadros por segundo: se siente "pixel"
  const reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function px(ctx, x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), w, h);
  }

  function rng(seed) {
    let a = seed;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function offscreen(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const x = c.getContext('2d');
    x.imageSmoothingEnabled = false;
    return { c, x };
  }

  // Neblina: una imagen que se repite al llegar a los bordes (para que pueda deslizarse).
  function makeFog() {
    const { c, x } = offscreen(W, H);
    const rand = rng(77);
    px(x, 0, 0, W, H, 'rgba(228, 218, 250, 0.62)');
    for (let i = 0; i < 26; i++) {
      const cx = Math.floor(rand() * W);
      const cy = Math.floor(rand() * H);
      const rx = 10 + Math.floor(rand() * 14);
      const ry = 3 + Math.floor(rand() * 4);
      for (let dy = -ry; dy <= ry; dy++) {
        const half = Math.round(rx * Math.sqrt(1 - (dy * dy) / (ry * ry + 0.01)));
        for (const off of [-W, 0, W]) {
          px(x, cx - half + off, cy + dy, half * 2, 1, 'rgba(255, 255, 255, 0.55)');
        }
      }
    }
    return c;
  }

  function makeCloud() {
    const { c, x } = offscreen(28, 14);
    window.AdvMap.sprites.cloud(x, 14, 8);
    return c;
  }

  function create(canvas, L, opts) {
    const options = opts || {};
    const bg = options.bg || null;            // lienzo del fondo: se le sube el color con el progreso
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    const geo = window.AdvMap.castleGeometry(L);
    const flowers = (L.decor || []).filter((d) => d.type === 'flower');
    const fogImg = makeFog();
    const cloudImg = makeCloud();

    const clouds = [
      { x: 20, y: 9, speed: 2.6 },
      { x: 96, y: 21, speed: 1.7 },
      { x: 150, y: 5, speed: 2.1 }
    ];
    const butterflies = [0, 1, 2].map((i) => {
      const f = flowers[(i * 7) % Math.max(1, flowers.length)];
      return {
        cx: Math.min(132, f ? f.x : 40 + i * 30),
        cy: f ? f.y : 110 + i * 40,
        ax: 14 + i * 4, ay: 9 + i * 3,
        speed: 0.7 + i * 0.25, phase: i * 2.1,
        color: ['#ff6fae', '#ffd23f', '#c9a6ff'][i]
      };
    });
    const pondSparkles = [[3, 146], [11, 152], [6, 160], [13, 168], [4, 172], [10, 142]];
    const bloomOffsets = [];                  // flores alrededor de una plaza (relativas al centro)
    for (let k = 0; k < 14; k++) {
      const a = (k / 14) * Math.PI * 2 + 0.2;
      if (Math.abs(Math.cos(a)) < 0.3) continue;      // por ahí pasa el camino
      bloomOffsets.push({ dx: Math.round(Math.cos(a) * 16), dy: Math.round(Math.sin(a) * 15), k });
    }
    const bloomColors = ['#ff6fae', '#ffffff', '#ffd23f', '#c9a6ff'];

    let done = 0;
    let total = 0;
    let firstSet = true;
    let bornAt = [];                          // cuándo se completó cada estación (segundos)
    let fogY = 0;                             // altura actual de la neblina (baja o sube suave)
    let fogTarget = 0;
    let door = 0;                             // 0 cerrada · 1 abierta
    let doorGoal = 0;
    let lit = 0;                              // ventanas encendidas 0..1
    let litGoal = 0;
    let clock = 0;
    let particles = [];
    let timer = 0;
    let rafId = 0;
    let doorResolvers = [];

    function frame(t, dt) {
      ctx.clearRect(0, 0, W, H);

      // Agua: destellos en el río y en el estanque
      for (let i = 0; i < 5; i++) {
        const y = (t * 9 + i * 49) % H;
        px(ctx, 151 + ((i * 3) % 4), y, 3, 1, 'rgba(255,255,255,0.55)');
      }
      pondSparkles.forEach(([x, y], i) => {
        if (Math.sin(t * 2.2 + i * 1.9) > 0.55) px(ctx, x, y, 2, 1, 'rgba(255,255,255,0.85)');
      });

      // Flores del campo que titilan
      flowers.slice(0, 24).forEach((f, i) => {
        if ((t * 0.9 + i * 1.37) % 5 < 0.3) px(ctx, f.x, f.y, 1, 1, '#ffffff');
      });

      // Estaciones completadas: florecen alrededor de la plaza y brillan
      for (let i = 0; i < done && i < L.nodes.length; i++) {
        const nd = L.nodes[i];
        const age = t - (bornAt[i] == null ? -999 : bornAt[i]);
        bloomOffsets.forEach((o) => {
          const delay = o.k * 0.08;
          if (age < delay) return;
          const x = nd.x + o.dx;
          const y = nd.y + o.dy;
          if (age < delay + 0.3) px(ctx, x, y, 1, 2, '#2f9a3a');
          else window.AdvMap.sprites.flower(ctx, x, y, bloomColors[(o.k + i) % 4]);
        });
        for (let s = 0; s < 4; s++) {
          const a = (s / 4) * Math.PI * 2 + i;
          const sx = Math.round(nd.x + Math.cos(a) * 13);
          const sy = Math.round(nd.y + Math.sin(a) * 12);
          if ((t * 1.3 + s * 0.8 + i) % 3 < 0.5) {
            px(ctx, sx, sy - 1, 1, 3, '#fff3b0');
            px(ctx, sx - 1, sy, 3, 1, '#fff3b0');
          }
        }
      }

      // Castillo: luz de la puerta, ventanas y banderín
      if (door > 0.01) {
        const w = Math.max(1, Math.round(4 * door));
        const x0 = geo.cx - Math.floor(w / 2);
        px(ctx, x0, geo.door.y, w, geo.door.h, '#fff2b8');
        if (w >= 3) px(ctx, x0, geo.door.y, 1, geo.door.h, '#ffd23f');
        if (w >= 3) px(ctx, x0 + w - 1, geo.door.y, 1, geo.door.h, '#ffd23f');
        px(ctx, geo.cx - Math.floor(Math.min(2, w) / 2), geo.door.y - 2, Math.min(2, w), 2, '#fff2b8');
        for (let k = 0; k < 6; k++) {                  // haz de luz sobre el suelo
          const half = Math.round((2 + k) * door);
          px(ctx, geo.cx - half, geo.bottom + k, half * 2, 1, `rgba(255, 242, 184, ${(0.34 * (1 - k / 6) * door).toFixed(3)})`);
        }
      }
      if (lit > 0.01) {
        geo.windows.forEach((w) => {
          px(ctx, w.x - 1, w.y - 1, w.w + 2, w.h + 2, `rgba(255, 210, 63, ${(0.25 * lit).toFixed(3)})`);
          px(ctx, w.x, w.y, w.w, w.h, `rgba(255, 233, 140, ${lit.toFixed(3)})`);
        });
        if ((t * 2) % 2 < 1.2) px(ctx, geo.flag.x + 6, geo.flag.y - 1, 1, 1, '#ffffff');
      }

      // Mariposas (quedan tapadas por la neblina)
      const flap = Math.floor(t * 6) % 2;
      butterflies.forEach((b) => {
        const x = b.cx + Math.sin(t * b.speed + b.phase) * b.ax;
        const y = b.cy + Math.sin(t * b.speed * 2 + b.phase) * b.ay;
        px(ctx, x - 1, y, 1, 1, b.color);
        px(ctx, x + 1, y, 1, 1, b.color);
        if (flap === 0) {
          px(ctx, x - 1, y - 1, 1, 1, b.color);
          px(ctx, x + 1, y - 1, 1, 1, b.color);
        }
        px(ctx, x, y, 1, 1, '#3a1d3f');
      });

      // Neblina: tapa lo que está por encima de la estación abierta
      if (fogY > 1) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, W, fogY);
        ctx.clip();
        const off = Math.floor((t * 3) % W);
        ctx.drawImage(fogImg, off, 0);
        ctx.drawImage(fogImg, off - W, 0);
        ctx.restore();
        for (let k = 0; k < 4; k++) {                  // borde suave
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, fogY + k * 3, W, 3);
          ctx.clip();
          ctx.globalAlpha = 0.7 - k * 0.2;
          ctx.drawImage(fogImg, off, 0);
          ctx.drawImage(fogImg, off - W, 0);
          ctx.restore();
        }
      }

      // Nubes
      clouds.forEach((cl) => {
        cl.x += cl.speed * dt;
        if (cl.x > W + 16) cl.x = -16;
        ctx.globalAlpha = 0.85;
        ctx.drawImage(cloudImg, Math.round(cl.x - 14), cl.y - 8);
        ctx.globalAlpha = 1;
      });

      // Fuegos artificiales de píxeles
      particles = particles.filter((p) => p.life > 0);
      particles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 38 * dt;
        p.life -= dt;
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 1.6));
        px(ctx, p.x, p.y, p.size, p.size, p.color);
        ctx.globalAlpha = 1;
      });
    }

    function step(now) {
      const t = now / 1000;
      const dt = Math.min(0.2, Math.max(0, t - clock));
      clock = t;
      // Animaciones suaves hacia sus metas
      fogY += Math.sign(fogTarget - fogY) * Math.min(Math.abs(fogTarget - fogY), 26 * dt);
      const dd = Math.sign(doorGoal - door) * Math.min(Math.abs(doorGoal - door), dt / 1.1);
      door += dd;
      lit += Math.sign(litGoal - lit) * Math.min(Math.abs(litGoal - lit), dt / 0.9);
      if (doorResolvers.length && Math.abs(doorGoal - door) < 0.001) {
        doorResolvers.forEach((r) => r());
        doorResolvers = [];
      }
      frame(t, dt);
    }

    function loop(now) {
      rafId = requestAnimationFrame(loop);
      if (now - (loop.last || 0) < FRAME_MS) return;
      loop.last = now;
      step(now);
    }

    function start() {
      if (reduce) { step(performance.now()); return; }
      if (!rafId) rafId = requestAnimationFrame(loop);
    }
    function stop() {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      clearTimeout(timer);
    }

    // done = estaciones completadas; total = estaciones que hay.
    function setProgress(newDone, newTotal) {
      const prev = done;
      done = newDone;
      total = newTotal;
      const now = performance.now() / 1000;
      for (let i = 0; i < done; i++) {
        if (bornAt[i] == null) bornAt[i] = firstSet || reduce ? -999 : now;   // al abrir la página ya están florecidas
      }
      fogTarget = done >= total ? -4 : Math.max(0, L.nodes[done].y - 20);
      if (firstSet || reduce) fogY = Math.max(0, fogTarget);
      // Al abrir la página con la aventura ya terminada, el castillo aparece encendido;
      // si termina en vivo, lo abre la cinemática (openDoor / lightUp).
      if ((firstSet || reduce) && done >= total) { door = doorGoal = 1; lit = litGoal = 1; }
      if (bg) {                                // el color del mundo vuelve poco a poco
        const wake = total ? done / total : 0;
        bg.style.filter = `saturate(${(0.55 + 0.55 * wake).toFixed(2)}) brightness(${(0.9 + 0.12 * wake).toFixed(2)})`;
      }
      firstSet = false;
      if (reduce) step(performance.now());
      return done > prev;
    }

    function openDoor() {
      doorGoal = 1;
      if (reduce) { door = 1; step(performance.now()); return Promise.resolve(); }
      return new Promise((resolve) => doorResolvers.push(resolve));
    }

    function lightUp() {
      litGoal = 1;
      if (reduce) { lit = 1; step(performance.now()); }
    }

    // Fuegos artificiales en coordenadas del mapa.
    function fireworks(x, y, colors) {
      if (reduce) return;
      const palette = colors || ['#ffd23f', '#ff6fae', '#ffffff', '#c9a6ff'];
      for (let i = 0; i < 26; i++) {
        const a = (i / 26) * Math.PI * 2;
        const sp = 22 + Math.random() * 20;
        particles.push({
          x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 10,
          life: 0.9 + Math.random() * 0.5, size: Math.random() < 0.3 ? 2 : 1,
          color: palette[i % palette.length]
        });
      }
    }

    start();
    return { setProgress, openDoor, lightUp, fireworks, start, stop, geometry: geo };
  }

  window.AdvLife = { create };
})();
