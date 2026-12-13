// Sorpresa final: tarjeta de embarque y pistas. Los datos solo llegan cuando
// todas las estaciones están completadas (lo decide la base de datos).
(function () {
  const $ = (s) => document.querySelector(s);
  let clues = [];
  let shown = 0;

  function drawBarcode(canvas, seed) {
    canvas.width = 120;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 120, 48);
    ctx.fillStyle = '#3a1d3f';
    let a = 0;
    for (const ch of String(seed)) a = (a * 31 + ch.charCodeAt(0)) | 0;
    let x = 4;
    while (x < 114) {
      a = (Math.imul(a, 1103515245) + 12345) | 0;
      const w = 1 + ((a >>> 16) % 3);
      if (((a >>> 8) & 1) === 0) ctx.fillRect(x, 3, w, 42);
      x += w + 1;
    }
  }

  function revealNext() {
    if (shown >= clues.length) return;
    const li = document.createElement('li');
    li.textContent = clues[shown];
    $('#cluesList').append(li);
    shown += 1;
    const btn = $('#nextClue');
    if (shown >= clues.length) {
      btn.hidden = true;
      const msg = $('#finalMessage');
      if (msg.textContent) msg.hidden = false;
    } else {
      btn.textContent = `Revelar la pista ${shown + 1} de ${clues.length}`;
    }
  }

  function render(d) {
    $('#tPassenger').textContent = d.passenger || '';
    $('#tFlight').textContent = d.flight_code || '';
    $('#tDeparture').textContent = d.departure || '';
    $('#tGate').textContent = d.gate || '';
    $('#tSeat').textContent = d.seat || '';
    $('#tNote').textContent = d.boarding_note || '';
    const route = $('#tRoute');
    [d.origin].concat(d.destinations || []).filter(Boolean).forEach((place, i) => {
      const li = document.createElement('li');
      li.textContent = i === 0 ? `Sales de ${place}` : place;
      route.append(li);
    });
    drawBarcode($('#tBarcode'), `${d.flight_code}${d.passenger}`);
    $('#skyLocked').hidden = true;
    $('#ticket').hidden = false;

    const photoUrl = d.photo_path ? window.Api.videoUrl(d.photo_path) : '';
    if (photoUrl) { $('#finalPhoto').src = photoUrl; $('#finalPhotoBox').hidden = false; }

    clues = (d.clues || []).filter(Boolean);
    $('#cluesIntro').textContent = d.clues_intro || '';
    $('#finalMessage').textContent = d.final_message || '';
    if (clues.length) {
      $('#clues').hidden = false;
      $('#nextClue').addEventListener('click', revealNext);
    } else if (d.final_message) {
      $('#clues').hidden = false;
      $('#nextClue').hidden = true;
      $('#cluesList').hidden = true;
      $('#finalMessage').hidden = false;
    }
    if (window.Confetti) window.Confetti.burst(window.innerWidth / 2, 140, 140);
  }

  async function init() {
    if (window.Api.state === 'demo') $('#demoNotice').hidden = false;
    if (window.Api.state === 'lib-error') {
      const m = $('#skyMessage');
      m.textContent = 'No se pudo conectar con la base de datos. Revisa tu internet.';
      m.hidden = false;
      return;
    }
    const { data, error } = await window.Api.adventureFinal();
    if (error || !data) { const m = $('#skyMessage'); m.textContent = 'No se pudo cargar la sorpresa. Inténtalo de nuevo.'; m.hidden = false; return; }
    if (data.error) { $('#skyLocked').hidden = false; return; }
    render(data);
  }
  init();
})();
