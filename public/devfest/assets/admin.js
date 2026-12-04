/* Panel del reto: participantes, OCR de etiquetas, posible ganador, cronograma, ajustes y QRs. */
(() => {
'use strict';
const { $, $$, esc, api, toast, horaDe, relojBolivia, aMin, hhmm, store, pausa } = window.DF;
const { PISOS, QRS } = window.PLANO;
const PISO = Object.fromEntries(PISOS.map((p) => [p.id, p]));

const SLOTS = ['expert1', 'expert2', 'expert3', 'selfie'];
const CORTO = { expert1: 'Expert 1', expert2: 'Expert 2', expert3: 'Expert 3', selfie: 'Selfie' };
const SALA_NOMBRE = { general: 'General · todo el edificio', aud1: 'Auditorio 1 · planta baja', aud2: 'Auditorio 2 · cuarto piso', lab1: 'Aula Lab 1 · segundo piso', lab2: 'Aula Lab 2 · segundo piso', lab3: 'Aula Lab 3 · ubicación por confirmar' };
const QR_BASE_DEF = 'https://llajtasoft.com/devfest/';

let clave = store.get('df_admin') || '';
let E = null;                 // último estado del servidor
let filtro = 'todos';
let busqueda = '';
let ultimoCand;               // undefined hasta la primera carga
let detalleId = null;
let ajustesCargados = false;
let audio = null;
const blobs = new Map();      // `${id}:${subido_en}` -> Blob
const urls = new Map();
const fallos = new Map();

const apiA = (ruta, o = {}) => api('/admin' + ruta, { ...o, headers: { 'x-admin-key': clave, ...(o.headers || {}) } });

/* ------------------------------------------------------------------ */
/* Entrada                                                             */
/* ------------------------------------------------------------------ */
function entrar() {
  $('#fLogin').hidden = true;
  $('#app').hidden = false;
  $('#btnSalir').hidden = false;
  $('#ocrPill').hidden = false;
}
$('#fLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  clave = $('#clave').value;
  const err = $('#loginErr');
  err.hidden = true;
  prepararSonido();
  try { if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission(); } catch { /* sin avisos */ }
  try {
    await refrescar();
    store.set('df_admin', clave);
    entrar();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});
$('#btnSalir').addEventListener('click', () => {
  store.del('df_admin');
  location.reload();
});

/* ------------------------------------------------------------------ */
/* Estado                                                              */
/* ------------------------------------------------------------------ */
/** Trae el estado, avisa si cambió el posible ganador y redibuja. */
async function cargarEstado() {
  const d = await apiA('/estado');
  const previo = ultimoCand;
  E = d;
  if (previo !== undefined && d.candidatoId && d.candidatoId !== previo && d.candidatoId !== d.ganadorId) avisarCandidato();
  ultimoCand = d.candidatoId;
  renderStats();
  renderCand();
  renderLista();
  if (!ajustesCargados) { llenarAjustes(); ajustesCargados = true; }
  $('#tgEstado').textContent = d.telegram
    ? 'Telegram está configurado: te llega un mensaje cuando aparece un posible ganador.'
    : 'Telegram no está configurado. Para activarlo, carga TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID en el Worker.';
  $('#ocrInfo').textContent = d.ocrServidor
    ? `Activa con ${d.ocrServidor}: cada foto se lee en el servidor apenas se sube, aunque este panel esté cerrado.`
    : 'No hay un servicio de OCR configurado en el servidor (GOOGLE_VISION_API_KEY u OCR_SPACE_API_KEY). Mientras tanto, este panel lee las fotos con Tesseract solo cuando está abierto: sirve para capturas con texto sobre fondo liso, pero falla con texto encima de fotos.';
  return d;
}
async function refrescar() {
  const d = await cargarEstado();
  procesarCola();
  return d;
}
setInterval(() => { if (E && !document.hidden) refrescar().catch(() => {}); }, 8000);

function renderStats() {
  const s = E.stats;
  const items = [
    ['Registrados', s.registrados, 'blue'],
    ['Encontraron el 404', s.p404, ''],
    ['Modo desarrollador', s.dev, ''],
    ['Subieron fotos', s.conFotos, ''],
    ['Enviaron el reto', s.completados, 'yellow'],
    ['Cumplen 4/4', s.cumplen, 'green'],
    ['404 sin registro', s.sinRegistro404, 'red'],
  ];
  $('#stats').innerHTML = items.map(([t, n, c]) => `<div class="stat ${c ? 'c-' + c : ''}"><b>${n}</b><span>${t}</span></div>`).join('');
}

const porId = (id) => E.participantes.find((p) => p.id === id);

function renderCand() {
  const box = $('#cand');
  const g = E.ganadorId != null ? porId(E.ganadorId) : null;
  const c = E.candidatoId != null ? porId(E.candidatoId) : null;
  box.className = 'cand';
  if (g) {
    box.classList.add('is-win');
    box.innerHTML = `<span class="eyebrow">Ganador confirmado</span>
      <h2>${esc(g.nombre)}</h2>
      <p>${esc(g.codigo)} · @${esc(g.instagram)} · ${esc(g.celular)} · envió a las ${horaDe(g.completado_en)}</p>
      <div class="acciones"><button class="btn small" type="button" data-ver="${g.id}">Ver fotos</button>
      <button class="btn small ghost" type="button" data-ganador="null">Quitar ganador</button></div>`;
  } else if (c) {
    const antes = E.participantes.filter((p) => p.completado_en && p.completado_en < c.completado_en && p.pendientes > 0).length;
    box.classList.add('is-cand');
    box.innerHTML = `<span class="eyebrow">Posible ganador · primero en cumplir</span>
      <h2>${esc(c.nombre)}</h2>
      <p>${esc(c.codigo)} · @${esc(c.instagram)} · ${esc(c.celular)} · envió a las ${horaDe(c.completado_en)}</p>
      ${antes ? `<p class="warn">Ojo: ${antes} ${antes === 1 ? 'persona envió' : 'personas enviaron'} antes y todavía ${antes === 1 ? 'tiene' : 'tienen'} fotos sin leer.</p>` : ''}
      <div class="acciones"><button class="btn small" type="button" data-ver="${c.id}">Revisar fotos</button>
      <button class="btn small primary" type="button" data-ganador="${c.id}">Confirmar ganador</button></div>`;
  } else {
    const env = E.stats.completados;
    box.innerHTML = `<span class="eyebrow">Ganador</span><h2>Todavía nadie cumple el reto</h2>
      <p class="hint">${env ? `${env} ${env === 1 ? 'persona envió' : 'personas enviaron'} el reto, pero sin las 4 fotos con etiquetas. Revisa “Por revisar” por si el OCR no leyó bien alguna.` : 'Cuando alguien envíe el reto con las etiquetas correctas, aparece aquí y suena un aviso.'}</p>`;
  }
  bindBotones(box);
}

function lista() {
  const enviados = E.participantes.filter((p) => p.completado_en).sort((a, b) => a.completado_en - b.completado_en);
  enviados.forEach((p, i) => { p.puesto = i + 1; });
  let ps = [...enviados, ...E.participantes.filter((p) => !p.completado_en)];
  if (filtro === 'completaron') ps = enviados;
  if (filtro === 'cumplen') ps = ps.filter((p) => p.cumple);
  if (filtro === 'pendientes') ps = ps.filter((p) => p.completado_en && !p.cumple);
  if (busqueda) ps = ps.filter((p) => [p.nombre, p.codigo, p.instagram, p.celular].join(' ').toLowerCase().includes(busqueda));
  return ps;
}

function fotoEstado(f) {
  if (!f) return { cls: '', icon: '—', txt: 'Falta' };
  if (f.valida === true) return { cls: 'ok', icon: '✓', txt: f.revision === 'ok' ? 'Válida (manual)' : 'Etiquetas OK' };
  if (f.valida === false) return { cls: 'mal', icon: '✗', txt: f.revision === 'rechazada' ? 'Rechazada' : 'Faltan etiquetas' };
  if (!f.ocr && f.error) return { cls: 'mal', icon: '!', txt: 'Error al leer' };
  return { cls: 'leyendo', icon: '…', txt: 'Leyendo' };
}

function renderLista() {
  const ps = lista();
  const cont = $('#plist');
  if (!ps.length) {
    cont.innerHTML = `<p class="vacio-lista">${E.participantes.length ? 'Nadie coincide con este filtro.' : 'Todavía no hay participantes. Cuando alguien se registre desde el cartel, aparece aquí.'}</p>`;
    return;
  }
  cont.innerHTML = ps.map((p) => {
    const nf = SLOTS.filter((s) => p.fotos[s]).length;
    const esG = p.id === E.ganadorId, esC = p.id === E.candidatoId;
    const chip = esG ? '<span class="chip ok">Ganador</span>' : esC ? '<span class="chip pronto">Posible ganador</span>'
      : p.cumple ? '<span class="chip ok">Cumple</span>' : p.completado_en ? '<span class="chip">Envió</span>' : '';
    const paso = (ok, t, ms) => `<li class="${ok ? 'ok' : ''}">${t}${ms ? `<time>${horaDe(ms)}</time>` : ''}</li>`;
    return `<article class="pcard ${esG ? 'is-win' : esC ? 'is-cand' : p.cumple ? 'is-ok' : ''}">
      <header class="pc-h">${p.puesto ? `<span class="puesto">#${p.puesto}</span>` : ''}
        <div class="pc-n"><b>${esc(p.nombre)}</b><span>${esc(p.codigo)} · @${esc(p.instagram)} · ${esc(p.celular)}</span></div>${chip}</header>
      <ol class="pasos">
        ${paso(true, 'Registro', p.creado_en)}${paso(p.p404_en, 'Aula 404', p.p404_en)}${paso(p.dev_en, 'Modo dev', p.dev_en)}
        ${paso(nf === 4, `Fotos ${nf}/4`)}${paso(p.completado_en, 'Envió', p.completado_en)}
      </ol>
      <div class="pc-fotos">${SLOTS.map((s) => { const e = fotoEstado(p.fotos[s]); return `<span class="fd ${e.cls}" title="${e.txt}"><i>${e.icon}</i>${CORTO[s]}</span>`; }).join('')}</div>
      <div class="pc-foot"><span class="score">Válidas ${p.ok}/4${p.pendientes ? ` · ${p.pendientes} por leer` : ''}</span>
        <button class="btn small" type="button" data-ver="${p.id}">Ver detalle</button></div>
    </article>`;
  }).join('');
  bindBotones(cont);
}

function bindBotones(raiz) {
  raiz.querySelectorAll('[data-ver]').forEach((b) => b.addEventListener('click', () => abrirDetalle(Number(b.dataset.ver))));
  raiz.querySelectorAll('[data-ganador]').forEach((b) => b.addEventListener('click', () => fijarGanador(b.dataset.ganador === 'null' ? null : Number(b.dataset.ganador))));
}

$$('.chips-f button').forEach((b) => b.addEventListener('click', () => {
  filtro = b.dataset.filtro;
  $$('.chips-f button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  renderLista();
}));
$('#buscar').addEventListener('input', (ev) => { busqueda = ev.target.value.trim().toLowerCase(); renderLista(); });

async function fijarGanador(id) {
  try {
    await apiA('/ganador', { method: 'POST', json: { id } });
    toast(id == null ? 'Ganador quitado.' : '¡Ganador confirmado!');
    await refrescar();
    if (detalleId != null) renderDetalle();
  } catch (e) { toast(e.message, 4000); }
}

/* ------------------------------------------------------------------ */
/* Aviso de posible ganador                                            */
/* ------------------------------------------------------------------ */
function prepararSonido() {
  try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
function sonar() {
  if (!audio) return;
  try {
    const t0 = audio.currentTime;
    [660, 880, 1320].forEach((f, i) => {
      const o = audio.createOscillator(), g = audio.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, t0 + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + i * 0.18 + 0.16);
      o.connect(g).connect(audio.destination);
      o.start(t0 + i * 0.18);
      o.stop(t0 + i * 0.18 + 0.17);
    });
  } catch { /* sin sonido */ }
}
function avisarCandidato() {
  const p = porId(E.candidatoId);
  if (!p) return;
  const msg = `Posible ganador: ${p.nombre} (${p.codigo}), envió a las ${horaDe(p.completado_en)}.`;
  const a = $('#aviso');
  a.hidden = false;
  a.innerHTML = `<b>🏆 ${esc(msg)}</b><button class="btn small" type="button" data-ver="${p.id}">Revisar</button>`;
  bindBotones(a);
  sonar();
  try { if ('Notification' in window && Notification.permission === 'granted') new Notification('DevFest · posible ganador', { body: msg, icon: '/devfest/assets/img/chispa.png' }); } catch { /* sin avisos */ }
}

/* ------------------------------------------------------------------ */
/* Fotos y detalle                                                     */
/* ------------------------------------------------------------------ */
async function fotoBlob(f) {
  const k = `${f.id}:${f.subido_en}`;
  if (blobs.has(k)) return blobs.get(k);
  const r = await fetch(`/devfest/api/foto/${f.id}`, { headers: { 'x-admin-key': clave } });
  if (!r.ok) throw new Error('No se pudo descargar la foto ' + f.id);
  const b = await r.blob();
  blobs.set(k, b);
  return b;
}
async function fotoURL(f) {
  const k = `${f.id}:${f.subido_en}`;
  if (!urls.has(k)) urls.set(k, URL.createObjectURL(await fotoBlob(f)));
  return urls.get(k);
}

function abrirDetalle(id) {
  detalleId = id;
  $('#detalle').hidden = false;
  renderDetalle();
  $('#dCerrar').focus();
}
function cerrarDetalle() {
  detalleId = null;
  $('#detalle').hidden = true;
}
$('#dCerrar').addEventListener('click', cerrarDetalle);
$('#detalle').addEventListener('click', (ev) => { if (ev.target.id === 'detalle') cerrarDetalle(); });
document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && detalleId != null) cerrarDetalle(); });

function renderDetalle() {
  const p = porId(detalleId);
  if (!p) { cerrarDetalle(); return; }
  const esG = p.id === E.ganadorId;
  $('#dCodigo').textContent = `${p.codigo}${p.puesto ? ` · envío #${p.puesto}` : ''}`;
  $('#dTitulo').textContent = p.nombre;
  $('#dMeta').innerHTML = `<a href="https://instagram.com/${encodeURIComponent(p.instagram)}" target="_blank" rel="noopener">@${esc(p.instagram)}</a> · ${esc(p.celular)} · registro ${horaDe(p.creado_en)}${p.completado_en ? ` · envió ${horaDe(p.completado_en)}` : ' · no envió todavía'}`;

  const ex = (E.ajustes.experts || []);
  const titulo = (s) => {
    if (s === 'selfie') return 'Selfie del psicólogo del espejo';
    const e = ex.find((x) => x.slot === s);
    return e ? `Foto con ${e.nombre}` : CORTO[s];
  };
  const fotos = SLOTS.map((s) => {
    const f = p.fotos[s];
    if (!f) return `<article class="fcard"><h3>${esc(titulo(s))}</h3><div class="fimg">Sin foto</div></article>`;
    const est = fotoEstado(f);
    const tags = f.etiquetas
      ? f.requeridas.map((h) => `<span class="chip ${f.etiquetas.includes(h) ? 'ok' : 'mal'}">@${esc(h)}</span>`).join('')
        + `<span class="chip ${f.etiquetas.includes(p.instagram) ? 'ok' : ''}" title="¿Aparece el usuario de quien publicó?">autor @${esc(p.instagram)}</span>`
      : (!f.ocr && f.error ? '' : '<span class="chip">Leyendo texto…</span>');
    const errorLectura = !f.ocr && f.error ? `<p class="error">No se pudo leer: ${esc(f.error)}</p>` : '';
    const releerBtn = E.ocrServidor ? `<button class="btn small" type="button" data-releer="${f.id}">Volver a leer</button>` : '';
    const seg = [['auto', 'Automático'], ['ok', 'Válida'], ['rechazada', 'No válida']]
      .map(([v, t]) => `<button type="button" data-rev="${v}" data-foto="${f.id}" aria-pressed="${f.revision === v}">${t}</button>`).join('');
    return `<article class="fcard">
      <h3>${esc(titulo(s))} <span class="chip ${est.cls === 'leyendo' ? '' : est.cls}">${est.txt}</span></h3>
      <div class="fimg"><img data-slot="${s}" alt="${esc(titulo(s))}"></div>
      <div class="tags">${tags}</div>${errorLectura}
      <div class="seg" role="group" aria-label="Revisión manual">${seg}</div>${releerBtn}
      <details data-texto="${f.id}"><summary>Texto que leyó el OCR</summary><pre>Cargando…</pre></details>
    </article>`;
  }).join('');

  const acciones = [];
  if (esG) acciones.push('<button class="btn" type="button" data-ganador="null">Quitar ganador</button>');
  else if (p.completado_en) acciones.push(`<button class="btn primary" type="button" data-ganador="${p.id}">Confirmar como ganador</button>`);
  acciones.push(`<button class="btn danger" type="button" id="btnBorrar">Borrar participante</button>`);

  $('#dBody').innerHTML = `<div class="fotos-det">${fotos}</div><div class="det-acciones">${acciones.join('')}</div>`;
  bindBotones($('#dBody'));

  $$('#dBody img[data-slot]').forEach(async (img) => {
    try {
      img.src = await fotoURL(p.fotos[img.dataset.slot]);
      img.addEventListener('click', () => window.open(img.src, '_blank'));
    } catch { img.replaceWith(Object.assign(document.createElement('span'), { textContent: 'No se pudo cargar' })); }
  });
  $$('#dBody [data-rev]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await apiA('/revision', { method: 'POST', json: { id: Number(b.dataset.foto), revision: b.dataset.rev } });
      await refrescar();
      renderDetalle();
    } catch (e) { toast(e.message, 4000); }
  }));
  $$('#dBody [data-releer]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    b.innerHTML = '<span class="spinner" aria-hidden="true"></span> Leyendo…';
    try {
      const r = await apiA('/releer', { method: 'POST', json: { id: Number(b.dataset.releer) } });
      toast(r.etiquetas.length ? `Leída. Encontré: @${r.etiquetas.join(', @')}` : 'Leída, pero no encontré ninguna etiqueta.', 4000);
      await refrescar();
      renderDetalle();
    } catch (e) {
      toast(e.message, 5000);
      b.disabled = false;
      b.textContent = 'Volver a leer';
    }
  }));
  $$('#dBody details[data-texto]').forEach((d) => d.addEventListener('toggle', async () => {
    if (!d.open || d.dataset.cargado) return;
    try {
      const r = await apiA('/texto/' + d.dataset.texto);
      d.querySelector('pre').textContent = r.texto || '(el OCR todavía no leyó esta foto)';
      d.dataset.cargado = '1';
    } catch (e) { d.querySelector('pre').textContent = e.message; }
  }));
  $('#btnBorrar').addEventListener('click', async () => {
    if (!window.confirm(`¿Borrar a ${p.nombre} (${p.codigo})? Se eliminan sus datos y sus fotos. No se puede deshacer.`)) return;
    try {
      await apiA('/borrar', { method: 'POST', json: { id: p.id } });
      cerrarDetalle();
      toast('Participante borrado.');
      await refrescar();
    } catch (e) { toast(e.message, 4000); }
  });
}

/* ------------------------------------------------------------------ */
/* OCR (Tesseract en este navegador) y búsqueda de etiquetas           */
/* ------------------------------------------------------------------ */
let worker = null;
let ocupado = false;

function setOcr(texto, clase = '') {
  const p = $('#ocrPill');
  p.textContent = 'OCR · ' + texto;
  p.className = 'ocr-pill' + (clase ? ' ' + clase : '');
}

/** Con OCR en el servidor: muestra cuántas fotos faltan leer y reintenta las trabadas una vez por minuto. */
let ultimoReintento = 0;
function estadoOcrServidor() {
  let leyendo = 0, errores = 0;
  for (const p of E.participantes) for (const s of SLOTS) {
    const f = p.fotos[s];
    if (f && !f.ocr) { if (f.error) errores++; else leyendo++; }
  }
  if (errores) setOcr(`${E.ocrServidor} · ${errores} con error`, 'error');
  else if (leyendo) setOcr(`${E.ocrServidor} · leyendo ${leyendo}`, 'trabajando');
  else setOcr(`${E.ocrServidor} · al día`);
  if ((errores || leyendo) && Date.now() - ultimoReintento > 60000) {
    ultimoReintento = Date.now();
    apiA('/releer-pendientes', { method: 'POST', json: {} }).catch(() => {});
  }
}

async function lectorOCR() {
  if (worker) return worker;
  if (!window.Tesseract) throw new Error('no se pudo cargar el lector de texto; revisa la conexión');
  setOcr('preparando el lector…', 'trabajando');
  worker = await window.Tesseract.createWorker('eng');
  return worker;
}

function lienzo(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

/** Lee el texto de la foto dos veces: normal e invertida (capturas en modo oscuro). */
async function leerTexto(f) {
  const blob = await fotoBlob(f);
  const bmp = await createImageBitmap(blob);
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  const w = Math.round(bmp.width * k), h = Math.round(bmp.height * k);
  const c1 = lienzo(w, h), x1 = c1.getContext('2d');
  x1.filter = 'grayscale(1) contrast(1.25)';
  x1.drawImage(bmp, 0, 0, w, h);
  const c2 = lienzo(w, h), x2 = c2.getContext('2d');
  x2.filter = 'grayscale(1) invert(1) contrast(1.25)';
  x2.drawImage(bmp, 0, 0, w, h);
  const ocr = await lectorOCR();
  const r1 = await ocr.recognize(c1);
  const r2 = await ocr.recognize(c2);
  return (r1.data.text + '\n---\n' + r2.data.text).slice(0, 12000);
}

/* Normaliza confusiones típicas del OCR para comparar @usuarios. */
const canon = (s) => String(s || '').toLowerCase()
  .replace(/[1i|!]/g, 'l').replace(/0/g, 'o').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w')
  .replace(/[^a-z0-9]/g, '');

/** ¿Aparece el @usuario en el texto? Tolera 1–2 letras mal leídas en usuarios largos. */
function contiene(texto, usuario) {
  const P = canon(usuario), T = canon(texto);
  if (!P) return false;
  if (T.includes(P)) return true;
  const tol = P.length <= 5 ? 0 : P.length <= 12 ? 1 : 2;
  if (!tol) return false;
  let prev = Array.from({ length: P.length + 1 }, (_, i) => i);
  for (let j = 1; j <= T.length; j++) {
    const cur = [0];
    for (let i = 1; i <= P.length; i++) cur[i] = Math.min(prev[i - 1] + (P[i - 1] === T[j - 1] ? 0 : 1), prev[i] + 1, cur[i - 1] + 1);
    if (cur[P.length] <= tol) return true;
    prev = cur;
  }
  return false;
}

function tareasOCR() {
  const tareas = [];
  for (const p of E.participantes) {
    for (const s of SLOTS) {
      const f = p.fotos[s];
      if (!f || (fallos.get(f.id) || 0) >= 3) continue;
      if (!f.ocr) { if (!E.ocrServidor) tareas.push({ p, f, leer: true }); }
      else if (!f.etiquetas && f.tieneTexto) tareas.push({ p, f, leer: false });
    }
  }
  const orden = (p) => p.completado_en || 9e15;
  return tareas.sort((a, b) => orden(a.p) - orden(b.p));
}

async function procesarCola() {
  if (ocupado || !E) return;
  const tareas = tareasOCR();
  if (!tareas.length) {
    if (E.ocrServidor) estadoOcrServidor();
    else setOcr('en este navegador · al día');
    return;
  }
  ocupado = true;
  const t = tareas[0];
  try {
    setOcr(`leyendo ${tareas.length} ${tareas.length === 1 ? 'foto' : 'fotos'}…`, 'trabajando');
    const texto = t.leer ? await leerTexto(t.f) : (await apiA('/texto/' + t.f.id)).texto;
    const etiquetas = [...new Set([...t.f.requeridas, t.p.instagram])].filter((h) => contiene(texto, h));
    await apiA('/ocr', { method: 'POST', json: t.leer ? { id: t.f.id, texto, etiquetas } : { id: t.f.id, etiquetas } });
    fallos.delete(t.f.id);
    await cargarEstado();
  } catch (e) {
    fallos.set(t.f.id, (fallos.get(t.f.id) || 0) + 1);
    console.error('OCR', e);
    setOcr('error: ' + e.message, 'error');
    await pausa(2500);
  } finally {
    ocupado = false;
    setTimeout(procesarCola, 200);
  }
}

/* ------------------------------------------------------------------ */
/* Cronograma                                                          */
/* ------------------------------------------------------------------ */
let cron = [];
let cronOrig = {};
const firma = (s) => JSON.stringify([s.ini, s.fin, s.titulo || '', s.ponente || '', s.gde ? 1 : 0]);

async function cargarCron() {
  const d = await apiA('/cronograma');
  cron = d.sesiones.map((s) => ({ ...s }));
  cronOrig = Object.fromEntries(cron.map((s) => [s.id, firma(s)]));
  const r = relojBolivia();
  if (r.fecha === window.DF.EVENTO.fecha) $('#retDesde').value = hhmm(r.min);
  renderCron();
}
function cambiadas() { return cron.filter((s) => firma(s) !== cronOrig[s.id]); }
function renderCron() {
  const orden = ['general', 'aud1', 'aud2', 'lab1', 'lab2', 'lab3'];
  const grupos = orden.map((sala) => [sala, cron.filter((s) => s.sala === sala).sort((a, b) => a.ini.localeCompare(b.ini))]).filter(([, l]) => l.length);
  $('#cronLista').innerHTML = grupos.map(([sala, l]) => `<section class="card cron-sala"><h3>${esc(SALA_NOMBRE[sala] || sala)}</h3>
    ${l.map((s) => `<div class="cron-row ${firma(s) !== cronOrig[s.id] ? 'is-mod' : ''}" data-id="${s.id}">
      <span class="etq">${esc([s.etiqueta, s.tipo].filter(Boolean).join(' · '))}</span>
      <input class="input" type="time" data-k="ini" value="${esc(s.ini)}" aria-label="Inicio">
      <input class="input" type="time" data-k="fin" value="${esc(s.fin)}" aria-label="Fin">
      <input class="input c-tit" data-k="titulo" value="${esc(s.titulo || '')}" placeholder="Título (por anunciar)" aria-label="Título">
      <input class="input c-pon" data-k="ponente" value="${esc(s.ponente || '')}" placeholder="Ponente" aria-label="Ponente">
      <label><input type="checkbox" data-k="gde" ${s.gde ? 'checked' : ''}> GDE</label>
    </div>`).join('')}</section>`).join('');
  $$('#cronLista .cron-row').forEach((row) => {
    const s = cron.find((x) => x.id === Number(row.dataset.id));
    row.querySelectorAll('[data-k]').forEach((inp) => inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      s[k] = k === 'gde' ? (inp.checked ? 1 : 0) : inp.value;
      row.classList.toggle('is-mod', firma(s) !== cronOrig[s.id]);
      actualizarBarra();
    }));
  });
  actualizarBarra();
}
function actualizarBarra() {
  const n = cambiadas().length;
  $('#cronCambios').textContent = n ? `${n} ${n === 1 ? 'sesión modificada' : 'sesiones modificadas'}` : 'Sin cambios';
  $('#btnGuardarCron').disabled = !n;
}
$('#btnRetrasar').addEventListener('click', () => {
  const desde = aMin($('#retDesde').value || '00:00');
  const m = Number($('#retMin').value) || 0;
  if (!m) return;
  const mover = (h) => hhmm(Math.max(0, Math.min(23 * 60 + 59, aMin(h) + m)));
  let n = 0;
  for (const s of cron) if (aMin(s.ini) >= desde) { s.ini = mover(s.ini); s.fin = mover(s.fin); n++; }
  renderCron();
  toast(n ? `${n} sesiones movidas ${m > 0 ? m + ' min más tarde' : Math.abs(m) + ' min más temprano'}. Revisa y guarda.` : 'No hay sesiones desde esa hora.');
});
$('#btnGuardarCron').addEventListener('click', async () => {
  const btn = $('#btnGuardarCron');
  btn.disabled = true;
  try {
    const r = await apiA('/cronograma', { method: 'POST', json: { sesiones: cambiadas() } });
    toast(`Cronograma guardado (${r.guardadas}). El mapa se actualiza solo.`);
    await cargarCron();
  } catch (e) {
    toast(e.message, 4500);
    actualizarBarra();
  }
});

/* ------------------------------------------------------------------ */
/* Ajustes                                                             */
/* ------------------------------------------------------------------ */
function llenarAjustes() {
  const a = E.ajustes;
  const ex = a.experts || [];
  $('#expertsCampos').innerHTML = [0, 1, 2].map((i) => {
    const e = ex[i] || {};
    return `<div class="expert-row">
      <div class="field"><label for="exN${i}">Expert ${i + 1} · nombre</label><input class="input" id="exN${i}" value="${esc(e.nombre || '')}"></div>
      <div class="field"><label for="exI${i}">Expert ${i + 1} · Instagram</label><input class="input" id="exI${i}" value="${esc(e.ig ? '@' + e.ig : '')}" autocapitalize="none" spellcheck="false"></div>
    </div>`;
  }).join('');
  $('#gdgIg').value = a.gdg_ig ? '@' + a.gdg_ig : '';
  $('#anuncio').value = a.anuncio || '';
  $('#retoAbierto').checked = a.reto_abierto !== false;
  $('#registroAbierto').checked = a.registro_abierto !== false;
}
$('#fAjustes').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#ajErr');
  err.hidden = true;
  const datos = {
    experts: [0, 1, 2].map((i) => ({ nombre: $('#exN' + i).value, ig: $('#exI' + i).value })),
    gdg_ig: $('#gdgIg').value,
    anuncio: $('#anuncio').value,
    reto_abierto: $('#retoAbierto').checked,
    registro_abierto: $('#registroAbierto').checked,
  };
  try {
    const r = await apiA('/ajustes', { method: 'POST', json: datos });
    toast(r.reanalizar ? 'Ajustes guardados. Se vuelven a revisar las etiquetas de todas las fotos.' : 'Ajustes guardados.', 4000);
    ajustesCargados = false;
    await refrescar();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  }
});
$('#btnProbarAviso').addEventListener('click', async () => {
  try {
    const r = await apiA('/probar-aviso', { method: 'POST', json: {} });
    toast(!r.configurado ? 'Telegram no está configurado todavía.' : r.ok ? 'Aviso enviado. Revisa Telegram.' : 'Telegram rechazó el mensaje. Revisa el token y el chat.', 4000);
  } catch (e) { toast(e.message, 4000); }
});

/* ------------------------------------------------------------------ */
/* QRs                                                                 */
/* ------------------------------------------------------------------ */
function renderQRs() {
  let base = $('#qrBase').value.trim() || QR_BASE_DEF;
  if (!base.endsWith('/')) base += '/';
  const items = [
    { titulo: 'Participa y gana', sub: 'Cartel de registro', url: base + 'participa' },
    ...Object.entries(QRS).map(([id, q]) => ({ titulo: q.nombre, sub: PISO[q.piso].nombre, url: base + '?q=' + id })),
  ];
  if (!window.qrcode) {
    $('#qrGrid').innerHTML = '<p class="vacio-lista">No se pudo cargar el generador de QR. Revisa la conexión y recarga.</p>';
    return;
  }
  $('#qrGrid').innerHTML = items.map((it) => {
    const qr = window.qrcode(0, 'Q');
    qr.addData(it.url);
    qr.make();
    return `<figure class="qr-card"><div class="qr-svg">${qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div>
      <figcaption><b>${esc(it.titulo)}</b><br><span>${esc(it.sub)}</span><br><code>${esc(it.url.replace(/^https?:\/\//, ''))}</code></figcaption></figure>`;
  }).join('');
}
$('#qrBase').value = store.get('df_qr_base') || QR_BASE_DEF;
$('#qrBase').addEventListener('input', () => { store.set('df_qr_base', $('#qrBase').value.trim()); renderQRs(); });
$('#btnImprimir').addEventListener('click', () => window.print());

/* ------------------------------------------------------------------ */
/* Pestañas                                                            */
/* ------------------------------------------------------------------ */
$$('.tabs [data-tab]').forEach((b) => b.addEventListener('click', () => {
  $$('.tabs [data-tab]').forEach((x) => x.setAttribute('aria-selected', String(x === b)));
  $$('.tabpanel').forEach((p) => { p.hidden = p.id !== 'tab-' + b.dataset.tab; });
  if (b.dataset.tab === 'cronograma') cargarCron().catch((e) => toast(e.message, 4000));
  if (b.dataset.tab === 'qrs') renderQRs();
  if (b.dataset.tab === 'ajustes') { ajustesCargados = false; if (E) { llenarAjustes(); ajustesCargados = true; } }
}));

/* ------------------------------------------------------------------ */
/* Inicio                                                              */
/* ------------------------------------------------------------------ */
if (clave) {
  refrescar().then(entrar).catch(() => { clave = ''; store.del('df_admin'); });
}
})();
