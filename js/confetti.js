// Confeti ligero en <canvas>, sin librerías. No hace nada si la persona
// tiene activado "reducir movimiento" en su sistema.
(function () {
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const COLORS = ['#e84c91', '#8054c7', '#ffc83d', '#3bb9a3', '#4aa8ff', '#ff8a65'];
  let canvas, ctx, width = 0, height = 0, particles = [], raf = 0;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.className = 'confetti-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.append(canvas);
    ctx = canvas.getContext('2d');
    resize();
    window.addEventListener('resize', resize);
  }

  function tick() {
    ctx.clearRect(0, 0, width, height);
    particles = particles.filter((p) => p.life < p.max && p.y < height + 30);
    for (const p of particles) {
      p.life += 1;
      p.vy += 0.28;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vr;
      const fade = p.max - p.life < 25 ? (p.max - p.life) / 25 : 1;
      ctx.save();
      ctx.globalAlpha = Math.max(fade, 0);
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.round) {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
      }
      ctx.restore();
    }
    raf = particles.length ? requestAnimationFrame(tick) : 0;
    if (!raf) ctx.clearRect(0, 0, width, height);
  }

  function burst(x, y, count) {
    if (reduceMotion.matches) return;
    ensureCanvas();
    const n = count || 70;
    for (let i = 0; i < n; i++) {
      particles.push({
        x, y,
        vx: (Math.random() - 0.5) * 11,
        vy: -Math.random() * 10 - 4,
        size: 6 + Math.random() * 7,
        rot: Math.random() * Math.PI * 2,
        vr: (Math.random() - 0.5) * 0.35,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        round: Math.random() < 0.3,
        life: 0,
        max: 90 + Math.random() * 50
      });
    }
    if (!raf) raf = requestAnimationFrame(tick);
  }

  window.Confetti = { burst };
})();
