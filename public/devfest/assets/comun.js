/* DevFest Cochabamba 2026 · utilidades compartidas (window.DF) */
window.DF = (() => {
  'use strict';

  const EVENTO = { fecha: '2026-12-05', zona: 'America/La_Paz' };
  const API = '/devfest/api';

  const $ = (q, raiz = document) => raiz.querySelector(q);
  const $$ = (q, raiz = document) => Array.from(raiz.querySelectorAll(q));
  const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const aMin = (h) => { const [a, b] = String(h).split(':').map(Number); return a * 60 + b; };
  const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const dur = (m) => (m < 60 ? `${m} min` : m % 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min` : `${m / 60} h`);
  const reduceMotion = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));

  /** Llama a la API. Lanza un Error con .status y un mensaje legible si falla. */
  async function api(ruta, opciones = {}) {
    const { json, headers, ...resto } = opciones;
    let r;
    try {
      r = await fetch(API + ruta, {
        credentials: 'same-origin',
        ...resto,
        headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(headers || {}) },
        body: json !== undefined ? JSON.stringify(json) : resto.body,
      });
    } catch {
      const e = new Error('No hay conexión. Revisa tu internet e intenta de nuevo.');
      e.status = 0;
      throw e;
    }
    let data = null;
    try { data = await r.json(); } catch { data = null; }
    if (!r.ok) {
      const e = new Error((data && data.error) || 'Algo falló. Intenta de nuevo.');
      e.status = r.status;
      throw e;
    }
    return data;
  }

  /** Fecha y minuto del día en Bolivia, sin importar la zona del celular. */
  function relojBolivia(fecha = new Date()) {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: EVENTO.zona, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const p = Object.fromEntries(f.formatToParts(fecha).map((x) => [x.type, x.value]));
    return { fecha: `${p.year}-${p.month}-${p.day}`, min: (Number(p.hour) % 24) * 60 + Number(p.minute) };
  }
  const horaDe = (ms) => hhmm(relojBolivia(new Date(ms)).min);

  let toastT;
  function toast(m, ms = 2600) {
    let t = document.getElementById('toast');
    if (!t) {
      t = document.createElement('div');
      t.id = 'toast';
      t.className = 'toast';
      t.setAttribute('role', 'status');
      t.setAttribute('aria-live', 'polite');
      document.body.appendChild(t);
    }
    t.textContent = m;
    t.classList.add('show');
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.remove('show'), ms);
  }

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* sin almacenamiento */ } },
  };

  /** Presenta una sesión del cronograma: título, ponente y si es GDE. */
  function presentar(s) {
    if (!s) return { titulo: 'Sin actividades', ponente: '', gde: false, porConfirmar: false };
    if (s.titulo) return { titulo: s.titulo, ponente: s.ponente || '', gde: !!s.gde && !!s.ponente, porConfirmar: false };
    if (s.ponente) return { titulo: s.ponente, ponente: '', gde: !!s.gde, porConfirmar: true, tituloEsPonente: true };
    return { titulo: s.etiqueta || s.tipo, ponente: '', gde: false, porConfirmar: true };
  }

  return { EVENTO, $, $$, esc, aMin, hhmm, dur, reduceMotion, pausa, api, relojBolivia, horaDe, toast, store, presentar };
})();
