// Los QR de tarjetas antiguos apuntaban a index.html?c=<id>: ahora las tarjetas
// viven en felicitaciones.html, así que se redirigen sin romper esos links.
(function () {
  const params = new URLSearchParams(window.location.search);
  if (params.get('c')) window.location.replace(`felicitaciones.html?${params.toString()}`);
})();
