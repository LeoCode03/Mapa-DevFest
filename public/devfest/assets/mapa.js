/* Mapa del evento: estás aquí, estado de cada aula según la hora, rutas, vista 3D y el Aula 404. */
(() => {
'use strict';

const { EVENTO, $, $$, esc, aMin, hhmm, dur, reduceMotion, api, relojBolivia, toast, presentar } = window.DF;
const { PISOS, AMBIENTES, QRS, NODOS, ARISTAS } = window.PLANO;

const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const HORA_DEMO = 10 * 60 + 15;

const PISO = Object.fromEntries(PISOS.map((p) => [p.id, p]));
const AMB = Object.fromEntries(AMBIENTES.map((a) => [a.id, a]));
const SALAS = AMBIENTES.filter((a) => a.tipo === 'sala');
const NS = 'http://www.w3.org/2000/svg';

const state = {
  qr: QRS[params.get('q')] ? params.get('q') : null,
  piso: 'pb', sim: null, ruta: null, sheet: null, ultimoMin: null,
  cargado: false, errorCron: false, p404: false,
};
state.piso = state.qr ? QRS[state.qr].piso : 'pb';

let SES = [];
let PRIMERA = 0, ULTIMA = 0;

/* ---------- Cronograma ---------- */
async function cargarCronograma() {
  try {
    const d = await api('/cronograma');
    SES = d.sesiones.map((s) => ({ ...s, a: aMin(s.ini), b: aMin(s.fin) })).sort((x, y) => x.a - y.a);
    PRIMERA = Math.min(...SES.map((s) => s.a));
    ULTIMA = Math.max(...SES.map((s) => s.b));
    state.cargado = true;
    state.errorCron = false;
  } catch {
    state.errorCron = true;
  }
  render();
}

/* ---------- Hora (siempre Bolivia) ---------- */
function ahora() {
  const r = relojBolivia();
  if (state.sim != null) return { min: state.sim, real: r, simulada: true, fase: 'dia' };
  if (r.fecha === EVENTO.fecha) return { min: r.min, real: r, simulada: false, fase: 'dia' };
  if (r.fecha < EVENTO.fecha) return { min: -1, real: r, simulada: false, fase: 'antes' };
  return { min: 24 * 60, real: r, simulada: false, fase: 'despues' };
}

function estadoSala(id, t) {
  const lista = SES.filter((s) => s.sala === id);
  const actual = lista.find((s) => s.a <= t && t < s.b);
  const sig = lista.find((s) => s.a > t && s !== actual);
  if (actual) return { tipo: 'vivo', actual, sig, prog: (t - actual.a) / (actual.b - actual.a), resta: actual.b - t };
  if (sig && sig.a - t <= 15) return { tipo: 'pronto', sig, falta: sig.a - t };
  if (sig) return { tipo: 'libre', sig };
  return { tipo: 'fin' };
}

/* ---------- Rutas ---------- */
const ADJ = {};
for (const id in NODOS) ADJ[id] = [];
for (const [a, b, w] of ARISTAS) {
  const d = w != null ? w : Math.hypot(NODOS[a][1] - NODOS[b][1], NODOS[a][2] - NODOS[b][2]);
  ADJ[a].push([b, d]);
  ADJ[b].push([a, d]);
}
function camino(desde, hasta) {
  const dist = {}, prev = {}, hecho = new Set();
  for (const id in NODOS) dist[id] = Infinity;
  dist[desde] = 0;
  for (;;) {
    let u = null;
    for (const id in dist) if (!hecho.has(id) && (u === null || dist[id] < dist[u])) u = id;
    if (u === null || dist[u] === Infinity) return null;
    if (u === hasta) break;
    hecho.add(u);
    for (const [v, w] of ADJ[u]) if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = u; }
  }
  const ids = [hasta];
  while (ids[0] !== desde) ids.unshift(prev[ids[0]]);
  return { ids, dist: dist[hasta] };
}
const aqui = () => (state.qr ? QRS[state.qr] : null);
function origen() {
  const q = aqui();
  if (q) return { nodo: q.nodo, pos: q.pos, piso: q.piso, sinQR: false };
  const n = NODOS.pb_entrada;
  return { nodo: 'pb_entrada', pos: [n[1], n[2]], piso: 'pb', sinQR: true };
}
function iniciarRuta(destId) {
  const dest = AMB[destId];
  if (!dest.piso) { toast(`La ubicación de ${dest.art} todavía no está confirmada.`); return; }
  const o = origen();
  const q = aqui();
  if (q && q.sala === destId) { toast(`Ya estás aquí: ${dest.nombre}.`); return; }
  const c = camino(o.nodo, dest.nodo);
  if (!c) { toast('No encontré un camino hasta ahí.'); return; }
  const puntos = [{ piso: o.piso, x: o.pos[0], y: o.pos[1] }];
  for (const id of c.ids) puntos.push({ piso: NODOS[id][0], x: NODOS[id][1], y: NODOS[id][2] });
  const pu = dest.puerta || [NODOS[dest.nodo][1], NODOS[dest.nodo][2]];
  puntos.push({ piso: dest.piso, x: pu[0], y: pu[1] });
  state.ruta = { destino: destId, puntos, pisoOrigen: o.piso, pisoDestino: dest.piso, sinQR: o.sinQR, puerta: pu };
  state.piso = o.piso;
  cerrarSheet(false);
  render();
  $('#tabs').scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
}
function banoCercano() {
  const o = origen();
  let mejor = null;
  for (const a of AMBIENTES.filter((x) => x.tipo === 'banos')) {
    const c = camino(o.nodo, a.nodo);
    if (c && (!mejor || c.dist < mejor.dist)) mejor = { id: a.id, dist: c.dist };
  }
  if (mejor) iniciarRuta(mejor.id);
}

/* ---------- SVG ---------- */
function s(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
function txt(parent, x, y, t, cls, anchor) {
  const e = s('text', { x, y, class: cls }, parent);
  if (anchor) e.setAttribute('text-anchor', anchor);
  e.textContent = t;
  return e;
}
function asBoton(g, label, fn) {
  g.setAttribute('tabindex', '0');
  g.setAttribute('role', 'button');
  g.setAttribute('aria-label', label);
  g.addEventListener('click', fn);
  g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); fn(); } });
}
function subGradas(piso) {
  const conG = ['pb', 'p2', 'p4'].map((id) => PISO[id]);
  const n = PISO[piso].nivel;
  const arriba = conG.filter((x) => x.nivel > n).map((x) => x.corto).join(' · ');
  const abajo = conG.filter((x) => x.nivel < n).sort((a, b) => b.nivel - a.nivel).map((x) => x.corto).join(' · ');
  return [arriba && '↑ ' + arriba, abajo && '↓ ' + abajo].filter(Boolean).join('  ');
}
function badge(svg, x, y, texto) {
  const w = texto.length * 6.3 + 18;
  const g = s('g', { transform: `translate(${x} ${y - 24})` }, svg);
  s('rect', { x: -w / 2, y: -11, width: w, height: 21, rx: 10.5, class: 'badge-bg' }, g);
  txt(g, 0, 3.5, texto, 'badge-tx', 'middle');
}

/* ---------- Plano del piso ---------- */
function renderPlan(est) {
  const svg = $('#plan');
  svg.replaceChildren();
  svg.setAttribute('aria-label', 'Plano: ' + PISO[state.piso].nombre.toLowerCase());
  const defs = s('defs', {}, svg);
  const pat = s('pattern', { id: 'hatchP', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, defs);
  s('rect', { width: 7, height: 7, class: 'hatch-bg' }, pat);
  s('line', { x1: 0, y1: 0, x2: 0, y2: 7, class: 'hatch-ln' }, pat);
  s('rect', { x: 0, y: 0, width: 400, height: 420, rx: 10, class: 'pl-building' }, svg);
  const q = aqui();

  for (const a of AMBIENTES.filter((x) => x.piso === state.piso)) {
    const g = s('g', { class: 't-' + a.tipo }, svg);
    if (a.tipo === 'bloque') { s('rect', { x: a.x, y: a.y, width: a.w, height: a.h, rx: 3, class: 'pl-bloque' }, g); continue; }
    const e = a.tipo === 'sala' && state.cargado ? est[a.id] : null;
    const cls = ['pl-room'];
    if (e) cls.push('is-' + e.tipo);
    if (q && q.sala === a.id) cls.push('is-here');
    if (state.sheet === a.id || (state.ruta && state.ruta.destino === a.id)) cls.push('is-sel');
    s('rect', { x: a.x, y: a.y, width: a.w, height: a.h, rx: 5, class: cls.join(' ') }, g);

    if (a.asientos) {
      const [sx, sy, sw, sh] = a.asientos;
      for (let yy = sy; yy <= sy + sh; yy += 13) for (let xx = sx; xx <= sx + sw; xx += 13) s('circle', { cx: xx, cy: yy, r: 2.1, class: 'pl-seat' }, g);
    }
    if (a.escenario) {
      const k = a.escenario;
      s('rect', { x: k.x, y: k.y, width: k.w, height: k.h, rx: 2, class: 'pl-stage' }, g);
      const cx = k.x + k.w / 2, cy = k.y + k.h / 2;
      const t = txt(g, cx, cy + 3, 'ESCENARIO', 'pl-tiny', 'middle');
      if (k.vertical) t.setAttribute('transform', `rotate(-90 ${cx} ${cy})`);
    }
    if (a.tipo === 'gradas') {
      for (let xx = a.x + 9; xx < a.x + a.w - 4; xx += 9) s('line', { x1: xx, y1: a.y + 7, x2: xx, y2: a.y + a.h - 7, class: 'pl-tread' }, g);
    }
    if (a.puerta) {
      const [dx, dy] = a.puerta, L = 18;
      if (dy === a.y || dy === a.y + a.h) s('rect', { x: dx - L / 2, y: dy - 3, width: L, height: 6, class: 'pl-door' }, g);
      else s('rect', { x: dx - 3, y: dy - L / 2, width: 6, height: L, class: 'pl-door' }, g);
    }

    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    const nombre = txt(g, cx, cy, a.nombre.toUpperCase(), 'pl-name', 'middle');
    if (a.tipo === '404') nombre.classList.add('flicker');
    if (e) {
      if (e.tipo === 'vivo') {
        const sub = s('text', { x: cx, y: cy + 15, class: 'pl-sub vivo', 'text-anchor': 'middle' }, g);
        const dot = s('tspan', { class: 'blink' }, sub);
        dot.textContent = '● ';
        sub.appendChild(document.createTextNode('EN VIVO'));
      } else if (e.tipo === 'pronto') txt(g, cx, cy + 15, `EN ${e.falta} MIN`, 'pl-sub pronto', 'middle');
      else if (e.tipo === 'libre') txt(g, cx, cy + 15, `LIBRE · ${e.sig.ini}`, 'pl-sub', 'middle');
      else txt(g, cx, cy + 15, 'TERMINÓ', 'pl-sub', 'middle');
    } else if (a.tipo === 'gradas') txt(g, cx, cy + 15, subGradas(a.piso), 'pl-sub', 'middle');
    else if (a.tipo === 'banos') txt(g, cx, cy + 15, 'WC', 'pl-sub', 'middle');

    if (a.tipo === 'sala') { g.classList.add('is-click'); asBoton(g, `${a.nombre}: ver agenda`, () => abrirSheet(a.id)); }
    else if (a.tipo === 'banos') { g.classList.add('is-click'); asBoton(g, 'Cómo llegar a estos baños', () => iniciarRuta(a.id)); }
    else if (a.tipo === '404') { g.classList.add('is-click'); asBoton(g, 'Aula 404', tocar404); }
  }

  if (state.piso === 'pb') {
    txt(svg, 86, 296, 'HALL DE INGRESO', 'pl-floortx', 'middle');
    s('rect', { x: 75, y: 416, width: 40, height: 8, class: 'pl-door' }, svg);
    s('path', { d: 'M95 448 L95 428 M88 435 L95 428 L102 435', class: 'pl-arrow' }, svg);
    txt(svg, 108, 446, 'ENTRADA', 'pl-entr');
  } else if (state.piso === 'p2') {
    const t = txt(svg, 258, 140, 'PASILLO', 'pl-floortx', 'middle');
    t.setAttribute('transform', 'rotate(-90 258 140)');
  } else if (state.piso === 'p4') {
    txt(svg, 150, 48, 'PASILLO', 'pl-floortx', 'middle');
  }

  const R = state.ruta;
  if (R) {
    const enPiso = R.puntos.filter((p) => p.piso === state.piso);
    if (enPiso.length >= 2) {
      const pts = enPiso.map((p) => `${p.x},${p.y}`).join(' ');
      s('polyline', { points: pts, class: 'route-halo' }, svg);
      s('polyline', { points: pts, class: 'route-line' }, svg);
    }
    const pd = PISO[R.pisoDestino], pv = PISO[state.piso];
    if (R.pisoDestino === state.piso) {
      s('circle', { cx: R.puerta[0], cy: R.puerta[1], r: 9, class: 'route-end' }, svg);
      s('circle', { cx: R.puerta[0], cy: R.puerta[1], r: 3.6, class: 'route-end-c' }, svg);
      if (R.pisoOrigen !== state.piso && enPiso.length) badge(svg, enPiso[0].x, enPiso[0].y, 'LLEGAS AQUÍ');
    } else if (enPiso.length) {
      const ult = enPiso[enPiso.length - 1];
      const verbo = pd.nivel > pv.nivel ? 'SUBE' : 'BAJA';
      const t = R.pisoOrigen === state.piso ? `${verbo} ${pd.id === 'pb' ? 'A PB' : 'AL ' + pd.corto}` : (verbo === 'SUBE' ? 'SIGUE SUBIENDO' : 'SIGUE BAJANDO');
      badge(svg, ult.x, ult.y, t);
    }
  }

  if (q && q.piso === state.piso) {
    const [x, y] = q.pos;
    const g = s('g', { transform: `translate(${x} ${y})` }, svg);
    s('circle', { r: 9, class: 'pin-ring' }, g);
    s('circle', { r: 7, class: 'pin-dot' }, g);
    const tg = s('g', { transform: 'translate(0 -14)' }, g);
    s('rect', { x: -40, y: -19, width: 80, height: 19, rx: 9.5, class: 'pin-tag-bg' }, tg);
    s('path', { d: 'M-5 -1 L0 5 L5 -1 Z', class: 'pin-tag-bg' }, tg);
    txt(tg, 0, -6.2, 'ESTÁS AQUÍ', 'pin-tag-tx', 'middle');
  }
}

/* ---------- Edificio en 3D (proyección oblicua) ---------- */
const ISO = { k: 0.5, skew: 0.6, depth: 0.33, gap: 80, ox: 104, T: 6 };
const P = (x, y, n) => [ISO.ox + (x + (420 - y) * ISO.skew) * ISO.k, y * ISO.depth * ISO.k - n * ISO.gap];
const pts = (arr) => arr.map(([x, y]) => x.toFixed(1) + ',' + y.toFixed(1)).join(' ');
const rectPts = (a, n) => pts([[a.x, a.y], [a.x + a.w, a.y], [a.x + a.w, a.y + a.h], [a.x, a.y + a.h]].map(([x, y]) => P(x, y, n)));

function renderIso(est) {
  const svg = $('#iso');
  svg.replaceChildren();
  const eje = ['pb_gradas', 'p2_gradas', 'p4_gradas'].map((id) => P(NODOS[id][1], NODOS[id][2], PISO[NODOS[id][0]].nivel));
  s('polyline', { points: pts(eje), class: 'iso-shaft' }, svg);

  for (const p of [...PISOS].sort((a, b) => a.nivel - b.nivel)) {
    const n = p.nivel;
    const g = s('g', { class: 'iso-lvl' + (p.color ? ' c-' + p.color : '') + (p.id === state.piso ? ' is-sel' : '') + (p.vacio ? ' is-empty' : '') }, svg);
    const fl = P(0, 420, n), fr = P(400, 420, n), br = P(400, 0, n), bl = P(0, 0, n);
    if (!p.vacio) {
      s('polygon', { points: pts([fl, fr, [fr[0], fr[1] + ISO.T], [fl[0], fl[1] + ISO.T]]), class: 'iso-face-f' }, g);
      s('polygon', { points: pts([fr, br, [br[0], br[1] + ISO.T], [fr[0], fr[1] + ISO.T]]), class: 'iso-face-r' }, g);
    }
    s('polygon', { points: pts([bl, br, fr, fl]), class: 'iso-plate' }, g);
    if (!p.vacio) {
      for (const a of AMBIENTES.filter((x) => x.piso === p.id)) {
        const e = a.tipo === 'sala' && state.cargado ? est[a.id] : null;
        s('polygon', { points: rectPts(a, n), class: `iso-room t-${a.tipo}` + (e ? ' is-' + e.tipo : '') }, g);
      }
    }
    const mid = -n * ISO.gap + 34;
    txt(g, 6, mid + 2, p.corto, 'iso-num');
    txt(g, 6, mid + 19, p.iso, 'iso-sub');
    if (!p.vacio) {
      const salas = SALAS.filter((a) => a.piso === p.id);
      const v = state.cargado ? salas.filter((a) => est[a.id].tipo === 'vivo').length : 0;
      const pr = state.cargado ? salas.filter((a) => est[a.id].tipo === 'pronto').length : 0;
      if (v) txt(g, 6, mid + 34, `● ${v} en vivo`, 'iso-chip');
      else if (pr) txt(g, 6, mid + 34, 'Empieza pronto', 'iso-chip pronto');
      asBoton(g, `Ver ${p.nombre.toLowerCase()}`, () => { state.piso = p.id; render(); });
    }
  }

  const R = state.ruta;
  if (R) {
    const pp = R.puntos.map((q) => P(q.x, q.y, PISO[q.piso].nivel));
    s('polyline', { points: pts(pp), class: 'route-halo iso' }, svg);
    s('polyline', { points: pts(pp), class: 'route-line iso' }, svg);
    const fin = pp[pp.length - 1];
    s('circle', { cx: fin[0], cy: fin[1], r: 5, class: 'route-end' }, svg);
  }
  const q = aqui();
  if (q) {
    const [x, y] = P(q.pos[0], q.pos[1], PISO[q.piso].nivel);
    s('ellipse', { cx: x, cy: y, rx: 6, ry: 3, class: 'iso-pin-ring' }, svg);
    s('line', { x1: x, y1: y, x2: x, y2: y - 16, class: 'iso-pin-stem' }, svg);
    s('circle', { cx: x, cy: y - 19, r: 5.5, class: 'iso-pin-dot' }, svg);
  }
}

/* ---------- Tarjetas ---------- */
function sesionHTML(ses, conTiempo = true) {
  const p = presentar(ses);
  const gde = p.gde ? '<span class="gde">GDE</span>' : '';
  let h = `<p class="title">${esc(p.titulo)}${p.tituloEsPonente ? gde : ''}</p>`;
  if (p.ponente) h += `<p class="speaker">${esc(p.ponente)}${gde}</p>`;
  else if (p.porConfirmar && p.tituloEsPonente) h += '<p class="speaker">Tema por anunciar</p>';
  if (conTiempo) h += `<p class="time">${ses.ini} – ${ses.fin}</p>`;
  return h;
}
function estadoHTML(e) {
  if (!state.cargado) return { chip: '', body: '<p class="speaker">Cargando cronograma…</p>' };
  if (e.tipo === 'vivo') {
    const pct = Math.round(e.prog * 100);
    const p = presentar(e.actual);
    const gde = p.gde ? '<span class="gde">GDE</span>' : '';
    let body = `<p class="kind">${esc(e.actual.etiqueta || e.actual.tipo)}</p><p class="title">${esc(p.titulo)}${p.tituloEsPonente ? gde : ''}</p>`;
    if (p.ponente) body += `<p class="speaker">${esc(p.ponente)}${gde}</p>`;
    body += `<p class="time">${e.actual.ini} – ${e.actual.fin} · quedan ${dur(e.resta)}</p>`;
    body += `<div class="bar" role="progressbar" aria-label="Avance" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div>`;
    if (e.sig) body += `<p class="next">Después, <b>${e.sig.ini}</b> · ${esc(presentar(e.sig).titulo)}</p>`;
    return { chip: '<span class="chip vivo">En vivo</span>', body };
  }
  if (e.tipo === 'pronto') {
    return { chip: `<span class="chip pronto">En ${dur(e.falta)}</span>`, body: `<p class="kind">${esc(e.sig.etiqueta || e.sig.tipo)}</p>` + sesionHTML(e.sig) };
  }
  if (e.tipo === 'libre') {
    return { chip: '<span class="chip">Libre</span>', body: `<p class="kind">Próxima · ${esc(e.sig.etiqueta || e.sig.tipo)}</p>` + sesionHTML(e.sig) };
  }
  return { chip: '<span class="chip">Terminó</span>', body: '<p class="speaker">No hay más actividades hoy en esta aula.</p>' };
}
function renderCards(est) {
  $('#nowTitle').textContent = `Ahora ${PISO[state.piso].en}`;
  const q = aqui();
  const salas = SALAS.filter((a) => a.piso === state.piso).sort((a, b) => (q && q.sala === b.id) - (q && q.sala === a.id));
  const cont = $('#cards');
  if (!salas.length) { cont.innerHTML = '<p class="empty">No hay charlas ni talleres en este piso.</p>'; return; }
  cont.innerHTML = salas.map((a) => {
    const e = est[a.id];
    const yo = q && q.sala === a.id;
    const h = estadoHTML(e);
    return `<article class="card ${state.cargado ? 'is-' + e.tipo : ''}${yo ? ' is-here' : ''}">
      <div class="card-h"><h3>${esc(a.nombre)}</h3>${yo ? '<span class="chip aqui">Estás aquí</span>' : ''}${h.chip}</div>
      <p class="track">${esc(a.track || '')}</p>
      ${h.body}
      <div class="route-actions">${yo ? '' : `<button class="btn primary small" type="button" data-ruta="${a.id}">Cómo llegar</button>`}<button class="btn small" type="button" data-agenda="${a.id}">Agenda del aula</button></div>
    </article>`;
  }).join('');
  bindAcciones(cont);
}
function renderOthers(est) {
  const cont = $('#others');
  const salas = SALAS.filter((a) => a.piso !== state.piso).sort((a, b) => (a.piso ? PISO[a.piso].nivel : 9) - (b.piso ? PISO[b.piso].nivel : 9));
  cont.innerHTML = salas.map((a) => {
    const e = est[a.id];
    let chip = '', sub = 'Cargando…';
    if (state.cargado) {
      const ses = e.actual || e.sig;
      sub = ses ? presentar(ses).titulo : 'Sin más actividades hoy';
      chip = e.tipo === 'vivo' ? '<span class="chip vivo">En vivo</span>'
        : e.tipo === 'pronto' ? `<span class="chip pronto">En ${e.falta} min</span>`
        : e.tipo === 'libre' ? `<span class="chip">${e.sig.ini}</span>` : '<span class="chip">Terminó</span>';
    }
    return `<button class="row" type="button" data-agenda="${a.id}">
      <span class="row-floor">${a.piso ? PISO[a.piso].corto : '—'}</span>
      <span class="row-main"><b>${esc(a.nombre)}</b><small>${esc(a.piso ? sub : 'Ubicación por confirmar · ' + sub)}</small></span>
      ${chip}
    </button>`;
  }).join('');
  bindAcciones(cont);
}
function bindAcciones(root) {
  root.querySelectorAll('[data-ruta]').forEach((b) => b.addEventListener('click', () => iniciarRuta(b.dataset.ruta)));
  root.querySelectorAll('[data-agenda]').forEach((b) => b.addEventListener('click', () => abrirSheet(b.dataset.agenda)));
}
function renderTabs(est) {
  const cont = $('#tabs');
  cont.replaceChildren();
  const q = aqui();
  for (const p of PISOS.filter((x) => !x.vacio)) {
    const v = state.cargado ? SALAS.filter((a) => a.piso === p.id && est[a.id].tipo === 'vivo').length : 0;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tab c-' + p.color;
    b.setAttribute('aria-pressed', String(p.id === state.piso));
    b.innerHTML = `<b>${p.corto}</b><span>${esc(p.sub)}</span>`
      + (v ? `<i class="live" aria-label="${v} en vivo"></i>` : '')
      + (q && q.piso === p.id ? '<i class="you">TÚ</i>' : '');
    b.addEventListener('click', () => { state.piso = p.id; render(); });
    cont.appendChild(b);
  }
}
function renderRoute() {
  const R = state.ruta, box = $('#route');
  if (!R) { box.hidden = true; return; }
  box.hidden = false;
  const dest = AMB[R.destino];
  const po = PISO[R.pisoOrigen], pd = PISO[R.pisoDestino];
  $('#routeTo').textContent = dest.tipo === 'banos' ? `Baños · ${pd.nombre}` : dest.nombre;
  const pasos = [];
  if (po.id === pd.id) pasos.push(`Sigue la línea punteada hasta ${dest.art}.`);
  else {
    pasos.push('Camina hasta las gradas.');
    pasos.push(`${pd.nivel > po.nivel ? 'Sube' : 'Baja'} por las gradas ${pd.al}.`);
    pasos.push(`Al salir de las gradas, sigue la línea hasta ${dest.art}.`);
  }
  $('#routeSteps').innerHTML = pasos.map((p) => `<li>${esc(p)}</li>`).join('');
  const acts = $('#routeActions');
  acts.replaceChildren();
  if (po.id !== pd.id) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn primary small';
    const verDestino = state.piso !== pd.id;
    b.textContent = verDestino ? `Ver ${pd.id === 'pb' ? 'la planta baja' : 'el ' + pd.nombre.toLowerCase()}` : 'Volver a mi piso';
    b.addEventListener('click', () => { state.piso = verDestino ? pd.id : po.id; render(); });
    acts.appendChild(b);
  }
  $('#routeNote').textContent = R.sinQR ? 'No escaneaste ningún QR: la ruta parte de la entrada principal.' : '';
}
function renderHere() {
  const q = aqui();
  $('#here').classList.toggle('is-none', !q);
  $('#hereName').textContent = q ? q.nombre : 'Sin ubicación';
  $('#hereFloor').textContent = q ? `${PISO[q.piso].nombre} · ${PISO[q.piso].sub}` : 'Escanea el QR más cercano para ver dónde estás.';
}
function renderBanner(now) {
  const b = $('#banner');
  const t = now.min;
  let html = '';
  if (state.errorCron) html = 'No pudimos cargar el cronograma. Lo intentamos de nuevo en unos segundos.';
  else if (!state.cargado) html = '';
  else if (now.fase === 'antes') html = 'El DevFest es el <b>sábado 5 de diciembre</b>. Abrimos a las 09:00.';
  else if (now.fase === 'despues') html = 'El DevFest Cochabamba 2026 terminó. ¡Gracias por venir!';
  else {
    const g = SES.find((x) => x.sala === 'general' && x.a <= t && t < x.b);
    if (g) html = `<b>${esc(g.titulo)}</b> hasta las ${g.fin}.${g.nota ? ' ' + esc(g.nota) + '.' : ''}`;
    else if (t < PRIMERA) html = `Abrimos a las <b>${hhmm(PRIMERA)}</b> con el registro y la acreditación.`;
    else if (t >= ULTIMA) html = 'El DevFest terminó por hoy. ¡Gracias por venir!';
  }
  b.hidden = !html;
  b.innerHTML = html;
}
function renderHeader(now) {
  $('#clock').textContent = hhmm(now.simulada ? now.min : now.real.min);
  const sub = $('#clockSub');
  sub.textContent = now.simulada ? 'Simulación · 5 dic' : 'Hora Bolivia';
  sub.classList.toggle('sim', now.simulada);
}
function renderDemo(now) {
  if (!DEMO) return;
  $('#demo').hidden = false;
  const sel = $('#qrSel');
  if (!sel.options.length) {
    sel.add(new Option('Ninguno (abrió el enlace directo)', ''));
    for (const id in QRS) sel.add(new Option(`${PISO[QRS[id].piso].corto} · ${QRS[id].nombre}`, id));
  }
  sel.value = state.qr || '';
  $('#qrUrl').textContent = 'llajtasoft.com/devfest/' + (state.qr ? '?q=' + state.qr : '');
  const r = $('#timeSel');
  if (document.activeElement !== r) r.value = String(Math.max(510, Math.min(990, now.min)));
  $('#timeOut').textContent = hhmm(Math.max(0, Math.min(1439, now.min)));
  $('#btnReal').disabled = state.sim == null;
  $('#demoNote').textContent = now.simulada
    ? 'Estás viendo una hora simulada del sábado 5 de diciembre.'
    : (now.fase === 'dia' ? 'Usando la hora real de Bolivia.' : 'Usando la hora real: hoy no es el día del evento.');
}

/* ---------- Detalle de un aula ---------- */
let focoPrevio = null;
function abrirSheet(id) {
  focoPrevio = document.activeElement;
  state.sheet = id;
  render();
  $('#scrim').hidden = false;
  $('#sheet').hidden = false;
  $('#sheetClose').focus();
}
function cerrarSheet(devolverFoco = true) {
  if (!state.sheet) return;
  state.sheet = null;
  $('#scrim').hidden = true;
  $('#sheet').hidden = true;
  render();
  if (devolverFoco && focoPrevio && document.contains(focoPrevio)) focoPrevio.focus();
}
function renderSheet(est, t) {
  const a = AMB[state.sheet];
  const e = est[a.id];
  const q = aqui();
  $('#sheetFloor').textContent = a.piso ? `${PISO[a.piso].nombre} · ${PISO[a.piso].corto}` : 'Ubicación por confirmar';
  $('#sheetTitle').textContent = a.nombre;
  $('#sheetTrack').textContent = a.track || '';
  const h = estadoHTML(e);
  const items = SES.filter((x) => x.sala === a.id).map((x) => {
    const cls = x.b <= t ? 'is-past' : (x.a <= t && t < x.b ? 'is-now' : '');
    const p = presentar(x);
    const extra = [x.etiqueta || x.tipo, p.ponente, p.porConfirmar && p.tituloEsPonente ? 'Tema por anunciar' : '', `hasta las ${x.fin}`].filter(Boolean).join(' · ');
    return `<li class="${cls}"><time>${x.ini}</time><div><span class="ag-t">${esc(p.titulo)}${p.gde ? '<span class="gde">GDE</span>' : ''}</span><span class="ag-k">${esc(extra)}</span></div></li>`;
  }).join('');
  const yo = q && q.sala === a.id;
  $('#sheetBody').innerHTML = `<div class="card-h">${yo ? '<span class="chip aqui">Estás aquí</span>' : ''}${h.chip}</div>${h.body}
    <div class="route-actions">${yo || !a.piso ? '' : `<button class="btn primary" type="button" data-ruta="${a.id}">Cómo llegar</button>`}</div>
    <h3 class="sheet-sub">Agenda del día</h3><ol class="agenda">${items || '<li><span></span><span class="ag-k">Sin actividades.</span></li>'}</ol>`;
  bindAcciones($('#sheetBody'));
}

/* ---------- Render general ---------- */
function render() {
  const now = ahora();
  state.ultimoMin = now.simulada ? now.min : now.real.min;
  const est = {};
  for (const a of SALAS) est[a.id] = estadoSala(a.id, now.min);
  renderHeader(now);
  renderHere();
  renderBanner(now);
  renderTabs(est);
  renderPlan(est);
  renderRoute();
  renderCards(est);
  renderIso(est);
  renderOthers(est);
  renderDemo(now);
  if (state.sheet) renderSheet(est, now.min);
}

/* ---------- Aula 404 → modo desarrollador ---------- */
let ovlPrevio = null, devTimer = null;
function abrirOvl(sel) {
  ovlPrevio = document.activeElement;
  const el = $(sel);
  el.hidden = false;
  const b = el.querySelector('[data-close], a.btn, button');
  if (b) b.focus();
}
function cerrarOvl(el) {
  el.hidden = true;
  if (devTimer) { clearTimeout(devTimer); devTimer = null; }
  if (ovlPrevio && document.contains(ovlPrevio)) ovlPrevio.focus();
}
async function tocar404() {
  try {
    await api('/paso', { method: 'POST', json: { paso: '404' } });
    state.p404 = true;
    abrirOvl('#m404');
  } catch (e) {
    if (e.status === 401) abrir401();
    else toast(e.message);
  }
}
function abrir401() {
  $('#fRecuperar').hidden = true;
  $('#btnRecuperar').hidden = false;
  $('#rErr').hidden = true;
  abrirOvl('#m401');
}
function abrirDev() {
  const out = $('#termOut'), fin = $('#termFinal');
  out.replaceChildren();
  fin.hidden = true;
  abrirOvl('#mDev');
  const lineas = [
    ['$ devfest --modo desarrollador', ''],
    ['> buscando aula 404 ............ no encontrada', 'dim'],
    ['> toques en el logo ............ 7/7', 'dim'],
    ['> acceso concedido', 'ok'],
  ];
  let i = 0;
  const paso = () => {
    if (i >= lineas.length) { fin.hidden = false; fin.querySelector('a').focus(); return; }
    const [t, c] = lineas[i++];
    const span = document.createElement('span');
    if (c) span.className = c;
    span.textContent = t + '\n';
    out.appendChild(span);
    devTimer = setTimeout(paso, reduceMotion() ? 0 : 550);
  };
  paso();
}
const egg = { taps: 0, last: 0, enviando: false };
$('#logo').addEventListener('click', async () => {
  const logo = $('#logo');
  if (!state.p404) {
    logo.classList.remove('bump');
    void logo.offsetWidth;
    logo.classList.add('bump');
    return;
  }
  const t = Date.now();
  if (t - egg.last > 2000) egg.taps = 0;
  egg.last = t;
  egg.taps += 1;
  const faltan = 7 - egg.taps;
  if (faltan >= 1 && faltan <= 3) toast(`Estás a ${faltan} ${faltan === 1 ? 'paso' : 'pasos'} de ser developer.`, 1400);
  if (faltan <= 0 && !egg.enviando) {
    egg.taps = 0;
    egg.enviando = true;
    try {
      await api('/paso', { method: 'POST', json: { paso: 'dev' } });
      toast('¡Ahora eres developer!', 1600);
      abrirDev();
    } catch (e) {
      if (e.status === 401) abrir401(); else toast(e.message);
    } finally {
      egg.enviando = false;
    }
  }
});
$('#btnRecuperar').addEventListener('click', () => {
  $('#btnRecuperar').hidden = true;
  $('#fRecuperar').hidden = false;
  $('#rCel').focus();
});
$('#fRecuperar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#rErr');
  err.hidden = true;
  const btn = ev.submitter || $('#fRecuperar button[type=submit]');
  btn.disabled = true;
  try {
    await api('/recuperar', { method: 'POST', json: { celular: $('#rCel').value, codigo: $('#rCod').value } });
    cerrarOvl($('#m401'));
    toast('Registro recuperado.');
    tocar404();
  } catch (e) {
    err.textContent = e.message;
    err.hidden = false;
  } finally {
    btn.disabled = false;
  }
});
$$('.ovl [data-close]').forEach((b) => b.addEventListener('click', () => cerrarOvl(b.closest('.ovl'))));
$$('.ovl').forEach((o) => o.addEventListener('click', (ev) => { if (ev.target === o) cerrarOvl(o); }));

/* ---------- Eventos ---------- */
$('#btnBano').addEventListener('click', banoCercano);
$('#routeClose').addEventListener('click', () => { state.ruta = null; render(); });
$('#sheetClose').addEventListener('click', () => cerrarSheet());
$('#scrim').addEventListener('click', () => cerrarSheet());
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Escape') return;
  const abierto = $$('.ovl').find((o) => !o.hidden);
  if (abierto) cerrarOvl(abierto);
  else if (state.sheet) cerrarSheet();
});
if (DEMO) {
  $('#qrSel').addEventListener('change', (ev) => {
    const id = ev.target.value || null;
    state.qr = id;
    state.ruta = null;
    if (id) state.piso = QRS[id].piso;
    const u = new URL(location.href);
    if (id) u.searchParams.set('q', id); else u.searchParams.delete('q');
    history.replaceState(null, '', u);
    render();
  });
  $('#timeSel').addEventListener('input', (ev) => { state.sim = Number(ev.target.value); render(); });
  $('#btnReal').addEventListener('click', () => { state.sim = null; render(); });
}

/* ---------- Inicio ---------- */
if (DEMO && relojBolivia().fecha !== EVENTO.fecha) state.sim = HORA_DEMO;
render();
cargarCronograma();
api('/yo').then((yo) => { state.p404 = !!(yo && yo.registrado && yo.pasos.p404); }).catch(() => {});
setInterval(() => {
  const now = ahora();
  const m = now.simulada ? now.min : now.real.min;
  if (m !== state.ultimoMin) render();
}, 10000);
// Cronograma: cada 2 minutos y solo con la pantalla visible (cuida el límite gratis de Cloudflare).
setInterval(() => { if (!document.hidden) cargarCronograma(); }, 120000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) cargarCronograma(); });

try {
  console.log('%c¿Inspeccionando el mapa?%c\nAlgo en el cuarto piso no existe.', 'font:700 16px monospace;color:#4285F4', 'font:13px monospace');
} catch { /* sin consola */ }
})();
