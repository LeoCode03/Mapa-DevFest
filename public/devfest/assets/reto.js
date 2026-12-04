/* Reto del modo desarrollador: 3 fotos con los experts + selfie del espejo. */
(() => {
'use strict';
const { $, esc, api, toast, reduceMotion } = window.DF;

const SLOTS = ['expert1', 'expert2', 'expert3', 'selfie'];
const ICONO_MAS = '<svg class="mas" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M11 5h2v14h-2zM5 11h14v2H5z"/></svg>';
const ICONO_OK = '<span class="ok" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M9.5 16.2 5.3 12l-1.4 1.4 5.6 5.6 11-11-1.4-1.4z"/></svg></span>';

const st = { datos: null, fotos: {}, previas: {}, slot: null, subiendo: new Set() };

function verSinAcceso(codigo, titulo, texto) {
  $('#cargando').hidden = true;
  $('#sinAcceso').hidden = false;
  $('#sinCodigo').textContent = codigo;
  $('#sinCodigo').dataset.text = codigo;
  $('#sinTitulo').textContent = titulo;
  $('#sinTexto').textContent = texto;
}

function urlFoto(slot) {
  if (st.previas[slot]) return st.previas[slot];
  const f = st.fotos[slot];
  return f ? `/devfest/api/foto/${f.id}?v=${f.subido_en || 0}` : null;
}

function cuadroHTML(slot, nombre, ig) {
  const url = urlFoto(slot);
  const cargando = st.subiendo.has(slot);
  const bloqueado = !st.datos.abierto || st.datos.pasos.completado;
  return `<button class="cuadro" type="button" data-slot="${slot}" ${bloqueado ? 'disabled' : ''}
      aria-label="${url ? 'Cambiar' : 'Subir'} foto${nombre ? ' con ' + esc(nombre) : ''}">
    <span class="box">${url ? `<img src="${esc(url)}" alt="">${ICONO_OK}` : ICONO_MAS}${cargando ? '<span class="cargando"><span class="spinner"></span></span>' : ''}</span>
    ${nombre ? `<span class="nom">${esc(nombre)}</span>` : ''}
    ${ig ? `<span class="ig">@${esc(ig)}</span>` : ''}
  </button>`;
}

function render() {
  const d = st.datos;
  const experts = ['expert1', 'expert2', 'expert3'].map((slot) => d.experts.find((e) => e.slot === slot) || { slot, nombre: 'Expert', ig: '' });
  $('#cuadros').innerHTML = experts.map((e) => cuadroHTML(e.slot, e.nombre, e.ig)).join('');
  $('#cuadroSelfie').innerHTML = cuadroHTML('selfie', '', '');
  document.querySelectorAll('.cuadro').forEach((b) => b.addEventListener('click', () => elegir(b.dataset.slot)));
  const faltan = SLOTS.filter((s) => !st.fotos[s]).length;
  $('#falta').textContent = faltan ? `Te ${faltan === 1 ? 'falta 1 foto' : `faltan ${faltan} fotos`}.` : 'Tienes las 4 fotos. Revísalas y envía tu reto.';
  $('#btnEnviar').disabled = faltan > 0 || st.subiendo.size > 0 || !d.abierto;
  $('#cerrado').hidden = d.abierto;
  $('#enviar').hidden = !d.abierto;
}

function verHecho() {
  const d = st.datos;
  $('#reto').hidden = true;
  $('#hecho').hidden = false;
  $('#hechoNombre').textContent = `Gracias, ${String(d.nombre).split(' ')[0]}. Tu código es ${d.codigo}.`;
  $('#hechoAnuncio').textContent = d.anuncio || 'El ganador se anuncia al cierre del DevFest.';
  $('#miniFotos').innerHTML = SLOTS.map((s) => (urlFoto(s) ? `<img src="${esc(urlFoto(s))}" alt="">` : '')).join('');
}

/* ---------- Fotos ---------- */
function elegir(slot) {
  if (st.subiendo.has(slot)) return;
  st.slot = slot;
  const input = $('#archivo');
  input.value = '';
  input.click();
}

function cargarImagen(file) {
  if ('createImageBitmap' in window) {
    return createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => cargarConImg(file));
  }
  return cargarConImg(file);
}
function cargarConImg(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('No pudimos abrir esa imagen. Prueba con otra.'));
    im.src = u;
  });
}
const aBlob = (c, q) => new Promise((res) => c.toBlob(res, 'image/jpeg', q));

/**
 * Reduce la foto a 1600 px de lado mayor y menos de ~1 MB (límite del OCR gratuito y amigable con el wifi del evento).
 * Con 1600 px el texto de una captura de Instagram sigue legible para el OCR.
 */
const MAX_LADO = 1600;
const MAX_BYTES = 950 * 1024;
async function comprimir(file) {
  const img = await cargarImagen(file);
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
  let k = Math.min(1, MAX_LADO / Math.max(w, h));
  const c = document.createElement('canvas');
  let blob = null;
  for (let intento = 0; intento < 4; intento++) {
    c.width = Math.round(w * k);
    c.height = Math.round(h * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    for (const q of [0.86, 0.76, 0.66]) {
      blob = await aBlob(c, q);
      if (blob && blob.size <= MAX_BYTES) return blob;
    }
    k *= 0.8;
  }
  if (!blob) throw new Error('No pudimos preparar la imagen. Prueba con otra.');
  return blob;
}

$('#archivo').addEventListener('change', async (ev) => {
  const file = ev.target.files && ev.target.files[0];
  const slot = st.slot;
  if (!file || !slot) return;
  if (!file.type.startsWith('image/')) { toast('Elige una imagen.'); return; }
  st.subiendo.add(slot);
  render();
  try {
    const blob = await comprimir(file);
    const r = await api('/foto?slot=' + slot, { method: 'POST', body: blob, headers: { 'content-type': 'image/jpeg' } });
    if (st.previas[slot]) URL.revokeObjectURL(st.previas[slot]);
    st.previas[slot] = URL.createObjectURL(blob);
    st.fotos[slot] = { id: r.id, subido_en: Date.now() };
    toast('Foto guardada.');
  } catch (e) {
    toast(e.message, 3500);
  } finally {
    st.subiendo.delete(slot);
    render();
  }
});

/* ---------- Envío ---------- */
$('#btnEnviar').addEventListener('click', () => {
  $('#btnEnviar').hidden = true;
  $('#confirmar').hidden = false;
});
$('#btnNo').addEventListener('click', () => {
  $('#confirmar').hidden = true;
  $('#btnEnviar').hidden = false;
});
$('#btnSi').addEventListener('click', async () => {
  const btn = $('#btnSi');
  btn.disabled = true;
  $('#envErr').hidden = true;
  try {
    const r = await api('/completar', { method: 'POST', json: {} });
    st.datos.pasos.completado = true;
    if (r.anuncio) st.datos.anuncio = r.anuncio;
    verHecho();
    window.scrollTo({ top: 0, behavior: reduceMotion() ? 'auto' : 'smooth' });
  } catch (e) {
    $('#envErr').textContent = e.message;
    $('#envErr').hidden = false;
    $('#confirmar').hidden = true;
    $('#btnEnviar').hidden = false;
  } finally {
    btn.disabled = false;
  }
});

/* ---------- Mascota ---------- */
const FRASE = 'Me ordenaron decir que esto lo hizo un programador.';
function animarMascota() {
  const m = $('#mascota'), b = $('#burbuja');
  if (m.classList.contains('play')) return;
  m.classList.add('play');
  if (reduceMotion()) { m.classList.add('hablar'); b.textContent = FRASE; return; }
  setTimeout(() => {
    m.classList.add('hablar');
    let i = 0;
    const tipear = () => { b.textContent = FRASE.slice(0, ++i); if (i < FRASE.length) setTimeout(tipear, 38); };
    tipear();
  }, 2300);
}
function observarMascota() {
  if (!('IntersectionObserver' in window)) { animarMascota(); return; }
  const io = new IntersectionObserver((entradas) => {
    if (entradas.some((e) => e.isIntersecting)) { animarMascota(); io.disconnect(); }
  }, { threshold: 0.45 });
  io.observe($('#vacio'));
}

/* ---------- Inicio ---------- */
(async () => {
  try {
    const d = await api('/reto');
    st.datos = d;
    for (const f of d.fotos) st.fotos[f.slot] = f;
    $('#miCodigo').textContent = d.codigo;
    $('#cargando').hidden = true;
    if (d.pasos.completado) { verHecho(); return; }
    $('#reto').hidden = false;
    render();
    observarMascota();
  } catch (e) {
    if (e.status === 401) verSinAcceso('401', 'No autorizado', '¿Ya participas?');
    else if (e.status === 403) verSinAcceso('403', 'Todavía no', 'Hay algo en el mapa que no existe. Empieza por ahí.');
    else verSinAcceso('500', 'Algo falló', e.message);
  }
})();
})();
