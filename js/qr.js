// Códigos QR de las estaciones de la aventura. Cada estación tiene su propio
// código secreto y su QR abre aventura.html?e=<código>.
// Usa el codificador de js/vendor/qrcode.js (sin internet).
(function () {
  const { QRCode, QRErrorCorrectLevel } = window.QRCodeLib;

  // Link de una estación. Se calcula desde la dirección actual, así funciona
  // igual en localhost y en GitHub Pages.
  function stationLink(token) {
    const url = new URL('aventura.html', window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('e', token);
    return url.toString();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const lines = [];
    let line = '';
    for (const word of text.split(/\s+/)) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width <= maxWidth || !line) {
        line = test;
      } else {
        lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    if (lines.length > maxLines) {
      lines.length = maxLines;
      lines[maxLines - 1] = `${lines[maxLines - 1].replace(/\s*\S*$/, '')}…`;
    }
    return lines;
  }

  // Dibuja el QR en un <canvas>. opts.size = ancho aproximado en píxeles;
  // opts.caption = texto debajo del QR (útil al imprimir).
  function render(canvas, text, opts) {
    const options = opts || {};
    const qr = new QRCode(-1, QRErrorCorrectLevel.Q);   // -1: tamaño automático
    qr.addData(text);
    qr.make();

    const count = qr.getModuleCount();
    const quiet = 4;                                     // margen blanco obligatorio
    const module = Math.max(2, Math.floor((options.size || 320) / (count + quiet * 2)));
    const side = module * (count + quiet * 2);
    const caption = (options.caption || '').trim();
    const captionHeight = caption ? Math.round(side * 0.22) : 0;

    canvas.width = side;
    canvas.height = side + captionHeight;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#000';
    for (let row = 0; row < count; row++) {
      for (let col = 0; col < count; col++) {
        if (qr.isDark(row, col)) ctx.fillRect((col + quiet) * module, (row + quiet) * module, module, module);
      }
    }

    if (caption) {
      const fontSize = Math.round(side * 0.062);
      ctx.fillStyle = '#4a2c4f';
      ctx.font = `700 ${fontSize}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      const lines = wrapLines(ctx, caption, side * 0.88, 2);
      lines.forEach((l, i) => ctx.fillText(l, side / 2, side + fontSize * 0.1 + i * fontSize * 1.25));
    }
    return canvas;
  }

  function slug(text) {
    return (text || 'estacion')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'estacion';
  }

  // Descarga el contenido del canvas como PNG.
  function downloadPng(canvas, title) {
    canvas.toBlob((blob) => {
      if (!blob) return;
      const href = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = href;
      a.download = `qr-${slug(title)}.png`;
      document.body.append(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(href), 2000);
    }, 'image/png');
  }

  window.QR = { stationLink, render, downloadPng };
})();
