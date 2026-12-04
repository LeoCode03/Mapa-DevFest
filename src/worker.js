/**
 * DevFest Cochabamba 2026 · API del mapa, del reto y del panel
 *
 * Corre como Cloudflare Worker en llajtasoft.com/devfest/*
 *   - Archivos estáticos: public/devfest/  (los sirve Cloudflare directamente)
 *   - Base de datos D1:   env.DB
 *   - Fotos en R2:        env.FOTOS
 *   - Secretos:           ADMIN_PASSWORD, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID
 *                         GOOGLE_VISION_API_KEY u OCR_SPACE_API_KEY (lectura automática de etiquetas)
 */
import { Buffer } from 'node:buffer';

const BASE = '/devfest/api';
const SLOTS = ['expert1', 'expert2', 'expert3', 'selfie'];
const MAX_FOTO = 4 * 1024 * 1024;
const COOKIE = 'df_s';
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/;
const ZONA = 'America/La_Paz';

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(BASE + '/')) {
      return new Response('No encontrado', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    try {
      return await rutear(request, env, ctx, url);
    } catch (err) {
      if (err instanceof HttpError) return json({ error: err.message }, err.status);
      console.error(err);
      return json({ error: 'Algo falló en el servidor. Intenta de nuevo en unos segundos.' }, 500);
    }
  },
};

async function rutear(req, env, ctx, url) {
  const ruta = url.pathname.slice(BASE.length);
  const m = req.method;
  let mm;

  if (m === 'GET' && ruta === '/cronograma') return cronograma(env);
  if (m === 'GET' && ruta === '/yo') return yo(req, env);
  if (m === 'POST' && ruta === '/registro') return registro(req, env, url);
  if (m === 'POST' && ruta === '/recuperar') return recuperar(req, env, url);
  if (m === 'POST' && ruta === '/paso') return paso(req, env);
  if (m === 'GET' && ruta === '/reto') return reto(req, env);
  if (m === 'POST' && ruta === '/foto') return subirFoto(req, env, url, ctx);
  if (m === 'POST' && ruta === '/completar') return completar(req, env, ctx);
  if (m === 'GET' && (mm = ruta.match(/^\/foto\/(\d+)$/))) return verFoto(req, env, Number(mm[1]));

  if (ruta.startsWith('/admin/')) {
    exigirAdmin(req, env);
    return admin(req, env, ctx, ruta.slice('/admin'.length), m);
  }
  throw new HttpError(404, 'Ruta no encontrada.');
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

async function leerJSON(req, limite = 20000) {
  const t = await req.text();
  if (t.length > limite) throw new HttpError(413, 'Los datos enviados son demasiado grandes.');
  try {
    return JSON.parse(t || '{}');
  } catch {
    throw new HttpError(400, 'Los datos enviados no tienen un formato válido.');
  }
}

function leerCookie(req, nombre) {
  const c = req.headers.get('cookie') || '';
  for (const parte of c.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nombre) return decodeURIComponent(v.join('='));
  }
  return null;
}

function cookieSesion(url, token) {
  return `${COOKIE}=${token}; Path=/devfest; HttpOnly; SameSite=Lax; Max-Age=1209600` + (url.protocol === 'https:' ? '; Secure' : '');
}

const ahora = () => Date.now();

function aleatorio(n, alfabeto) {
  const b = crypto.getRandomValues(new Uint8Array(n));
  return Array.from(b, (x) => alfabeto[x % alfabeto.length]).join('');
}

function tokenNuevo() {
  const b = crypto.getRandomValues(new Uint8Array(24));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
}

const normIG = (s) => String(s || '').trim().replace(/^@+/, '').toLowerCase();

function horaBolivia(ms) {
  return new Intl.DateTimeFormat('es-BO', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));
}

async function participanteDe(req, env) {
  const t = leerCookie(req, COOKIE);
  if (!t || !/^[a-f0-9]{48}$/.test(t)) return null;
  return env.DB.prepare('SELECT * FROM participantes WHERE token = ?').bind(t).first();
}

async function exigirParticipante(req, env) {
  const p = await participanteDe(req, env);
  if (!p) throw new HttpError(401, 'No autorizado.');
  return p;
}

async function leerAjustes(env) {
  const { results } = await env.DB.prepare('SELECT clave, valor FROM ajustes').all();
  const o = {};
  for (const r of results) {
    try { o[r.clave] = JSON.parse(r.valor); } catch { o[r.clave] = r.valor; }
  }
  return o;
}

function guardarAjuste(env, clave, valor) {
  return env.DB.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT(clave) DO UPDATE SET valor = excluded.valor')
    .bind(clave, JSON.stringify(valor));
}

function registrarEvento(env, tipo, pid) {
  return env.DB.prepare('INSERT INTO eventos (tipo, participante_id, creado_en) VALUES (?, ?, ?)').bind(tipo, pid ?? null, ahora()).run();
}

const resumen = (p) => ({
  codigo: p.codigo,
  nombre: p.nombre,
  instagram: p.instagram,
  pasos: { p404: !!p.p404_en, dev: !!p.dev_en, completado: !!p.completado_en },
});

function esImagen(bytes) {
  const b = new Uint8Array(bytes.slice(0, 12));
  const jpg = b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
  const png = b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  const webp = b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50;
  return jpg || png || webp;
}

/* ------------------------------------------------------------------ */
/* Público: cronograma y registro                                     */
/* ------------------------------------------------------------------ */

async function cronograma(env) {
  const { results } = await env.DB.prepare(
    'SELECT id, sala, ini, fin, tipo, etiqueta, titulo, ponente, gde, nota FROM sesiones ORDER BY ini, sala'
  ).all();
  return json({ sesiones: results, generado: ahora() });
}

async function yo(req, env) {
  const p = await participanteDe(req, env);
  if (!p) return json({ registrado: false });
  return json({ registrado: true, ...resumen(p) });
}

async function registro(req, env, url) {
  const d = await leerJSON(req);
  const nombre = String(d.nombre || '').trim().replace(/\s+/g, ' ');
  const celular = String(d.celular || '').replace(/\D/g, '');
  const instagram = normIG(d.instagram);

  if (nombre.length < 3 || nombre.length > 60) throw new HttpError(400, 'Escribe tu nombre y apellido.');
  if (celular.length < 7 || celular.length > 12) throw new HttpError(400, 'Revisa tu celular: solo números, entre 7 y 12 dígitos.');
  if (!/^[a-z0-9._]{1,30}$/.test(instagram)) throw new HttpError(400, 'Revisa tu usuario de Instagram: solo letras, números, puntos y guiones bajos.');
  if (d.consentimiento !== true) throw new HttpError(400, 'Necesitamos tu permiso para guardar tus datos durante el evento.');

  const cfg = await leerAjustes(env);
  if (cfg.registro_abierto === false) throw new HttpError(403, 'El registro ya está cerrado.');

  const existe = await env.DB.prepare('SELECT id FROM participantes WHERE celular = ?').bind(celular).first();
  if (existe) throw new HttpError(409, 'Ese celular ya está registrado. Si eres tú, usa «Recuperar mi registro».');

  const token = tokenNuevo();
  for (let intento = 0; intento < 8; intento++) {
    const codigo = 'DEV-' + aleatorio(4, 'ABCDEFGHJKMNPQRSTUVWXYZ23456789');
    try {
      await env.DB.prepare('INSERT INTO participantes (codigo, token, nombre, celular, instagram, creado_en) VALUES (?, ?, ?, ?, ?, ?)')
        .bind(codigo, token, nombre, celular, instagram, ahora()).run();
      break;
    } catch (e) {
      const msg = String(e && e.message);
      if (msg.includes('participantes.celular')) throw new HttpError(409, 'Ese celular ya está registrado. Si eres tú, usa «Recuperar mi registro».');
      if (!msg.includes('UNIQUE') || intento === 7) throw e;
    }
  }
  const p = await env.DB.prepare('SELECT * FROM participantes WHERE token = ?').bind(token).first();
  await registrarEvento(env, 'registro', p.id);
  return json({ ok: true, ...resumen(p) }, 201, { 'set-cookie': cookieSesion(url, token) });
}

async function recuperar(req, env, url) {
  const d = await leerJSON(req);
  const celular = String(d.celular || '').replace(/\D/g, '');
  const codigo = String(d.codigo || '').trim().toUpperCase().replace(/\s/g, '').replace(/^(DEV-?)?/, 'DEV-');
  if (!celular || codigo.length !== 8) throw new HttpError(400, 'Escribe tu celular y tu código (por ejemplo DEV-7K2Q).');
  const p = await env.DB.prepare('SELECT * FROM participantes WHERE celular = ? AND codigo = ?').bind(celular, codigo).first();
  if (!p) throw new HttpError(404, 'No encontramos un registro con ese celular y ese código.');
  return json({ ok: true, ...resumen(p) }, 200, { 'set-cookie': cookieSesion(url, p.token) });
}

/* ------------------------------------------------------------------ */
/* Público: el reto                                                    */
/* ------------------------------------------------------------------ */

async function paso(req, env) {
  const d = await leerJSON(req);
  const p = await participanteDe(req, env);

  if (d.paso === '404') {
    if (!p) {
      await registrarEvento(env, '404_sin_registro', null);
      throw new HttpError(401, 'No autorizado.');
    }
    if (!p.p404_en) await env.DB.prepare('UPDATE participantes SET p404_en = ? WHERE id = ?').bind(ahora(), p.id).run();
    return json({ ok: true });
  }

  if (d.paso === 'dev') {
    if (!p) throw new HttpError(401, 'No autorizado.');
    if (!p.p404_en) throw new HttpError(403, 'Todavía te falta encontrar algo que no existe.');
    if (!p.dev_en) {
      await env.DB.prepare('UPDATE participantes SET dev_en = ? WHERE id = ?').bind(ahora(), p.id).run();
      await registrarEvento(env, 'dev', p.id);
    }
    return json({ ok: true });
  }

  throw new HttpError(400, 'Paso desconocido.');
}

async function exigirModoDev(req, env) {
  const p = await exigirParticipante(req, env);
  if (!p.dev_en) throw new HttpError(403, 'Primero activa el modo desarrollador.');
  return p;
}

async function reto(req, env) {
  const p = await exigirModoDev(req, env);
  const cfg = await leerAjustes(env);
  const { results } = await env.DB.prepare('SELECT id, slot, subido_en FROM fotos WHERE participante_id = ?').bind(p.id).all();
  return json({
    ...resumen(p),
    experts: (cfg.experts || []).map((e) => ({ slot: e.slot, nombre: e.nombre, ig: e.ig })),
    anuncio: cfg.anuncio || '',
    abierto: cfg.reto_abierto !== false,
    fotos: results,
  });
}

async function subirFoto(req, env, url, ctx) {
  const p = await exigirModoDev(req, env);
  if (p.completado_en) throw new HttpError(409, 'Ya enviaste tu reto; las fotos ya no se pueden cambiar.');
  const cfg = await leerAjustes(env);
  if (cfg.reto_abierto === false) throw new HttpError(403, 'El reto ya cerró.');

  const slot = url.searchParams.get('slot');
  if (!SLOTS.includes(slot)) throw new HttpError(400, 'Ese espacio de foto no existe.');
  const tipo = (req.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(tipo)) throw new HttpError(415, 'Sube una imagen JPG, PNG o WebP.');
  if (Number(req.headers.get('content-length') || 0) > MAX_FOTO) throw new HttpError(413, 'La imagen pesa demasiado (máximo 4 MB).');

  const datos = await req.arrayBuffer();
  if (!datos.byteLength) throw new HttpError(400, 'La imagen llegó vacía. Intenta de nuevo.');
  if (datos.byteLength > MAX_FOTO) throw new HttpError(413, 'La imagen pesa demasiado (máximo 4 MB).');
  if (!esImagen(datos)) throw new HttpError(415, 'El archivo no parece una imagen.');

  const ext = tipo === 'image/png' ? 'png' : tipo === 'image/webp' ? 'webp' : 'jpg';
  const clave = `fotos/${p.codigo}/${slot}-${ahora()}.${ext}`;
  await env.FOTOS.put(clave, datos, { httpMetadata: { contentType: tipo } });

  const previa = await env.DB.prepare('SELECT id, r2_key FROM fotos WHERE participante_id = ? AND slot = ?').bind(p.id, slot).first();
  let id;
  if (previa) {
    await env.DB.prepare(
      "UPDATE fotos SET r2_key = ?, tipo = ?, bytes = ?, subido_en = ?, ocr_texto = NULL, ocr_en = NULL, etiquetas = NULL, ocr_error = NULL, ocr_intentos = 0, revision = 'auto' WHERE id = ?"
    ).bind(clave, tipo, datos.byteLength, ahora(), previa.id).run();
    await env.FOTOS.delete(previa.r2_key);
    id = previa.id;
  } else {
    const r = await env.DB.prepare('INSERT INTO fotos (participante_id, slot, r2_key, tipo, bytes, subido_en) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(p.id, slot, clave, tipo, datos.byteLength, ahora()).run();
    id = r.meta.last_row_id;
  }
  // Lectura automática de etiquetas, sin hacer esperar a la persona.
  ctx.waitUntil(procesarFoto(env, id).catch((e) => console.error('OCR', e)));
  return json({ ok: true, id, slot });
}

async function completar(req, env, ctx) {
  const p = await exigirModoDev(req, env);
  if (p.completado_en) return json({ ok: true, ya: true });
  const cfg = await leerAjustes(env);
  if (cfg.reto_abierto === false) throw new HttpError(403, 'El reto ya cerró.');
  const { results } = await env.DB.prepare('SELECT slot FROM fotos WHERE participante_id = ?').bind(p.id).all();
  const faltan = SLOTS.filter((s) => !results.some((r) => r.slot === s));
  if (faltan.length) throw new HttpError(400, `Todavía ${faltan.length === 1 ? 'falta 1 foto' : `faltan ${faltan.length} fotos`}.`);
  await env.DB.prepare('UPDATE participantes SET completado_en = ? WHERE id = ? AND completado_en IS NULL').bind(ahora(), p.id).run();
  await registrarEvento(env, 'completado', p.id);
  // Lee las fotos que hayan quedado sin leer y revisa si ya hay posible ganador.
  ctx.waitUntil((async () => {
    const { results: sinLeer } = await env.DB.prepare('SELECT id FROM fotos WHERE participante_id = ? AND ocr_en IS NULL').bind(p.id).all();
    for (const f of sinLeer) await procesarFoto(env, f.id).catch((e) => console.error('OCR', e));
    await revisarCandidato(env);
  })().catch((e) => console.error('completar', e)));
  return json({ ok: true, anuncio: cfg.anuncio || '' });
}

async function verFoto(req, env, id) {
  const f = await env.DB.prepare('SELECT * FROM fotos WHERE id = ?').bind(id).first();
  if (!f) throw new HttpError(404, 'Foto no encontrada.');
  if (!esAdmin(req, env)) {
    const p = await participanteDe(req, env);
    if (!p || p.id !== f.participante_id) throw new HttpError(403, 'No puedes ver esta foto.');
  }
  const obj = await env.FOTOS.get(f.r2_key);
  if (!obj) throw new HttpError(404, 'Foto no encontrada.');
  return new Response(obj.body, {
    headers: {
      'content-type': f.tipo,
      'cache-control': 'private, max-age=600',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; sandbox",
    },
  });
}

/* ------------------------------------------------------------------ */
/* Lectura automática de etiquetas (OCR en el servidor)                */
/* Solo se extrae texto: no se analizan rostros.                       */
/* ------------------------------------------------------------------ */

function proveedorOCR(env) {
  if (env.GOOGLE_VISION_API_KEY) return 'google';
  if (env.OCR_SPACE_API_KEY) return 'ocrspace';
  return null;
}
const NOMBRE_OCR = { google: 'Google Cloud Vision', ocrspace: 'OCR.space' };

async function ocrGoogle(env, bytes) {
  const url = 'https://vision.googleapis.com/v1/images:annotate?fields=responses(fullTextAnnotation%2Ftext%2Cerror)&key='
    + encodeURIComponent(env.GOOGLE_VISION_API_KEY);
  const r = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      requests: [{
        image: { content: Buffer.from(bytes).toString('base64') },
        features: [{ type: 'TEXT_DETECTION' }],
        imageContext: { languageHints: ['es', 'en'] },
      }],
    }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error('Google Vision: ' + ((d.error && d.error.message) || 'HTTP ' + r.status));
  const res = (d.responses && d.responses[0]) || {};
  if (res.error) throw new Error('Google Vision: ' + res.error.message);
  return (res.fullTextAnnotation && res.fullTextAnnotation.text) || '';
}

async function ocrSpace(env, bytes, tipo, motor) {
  const fd = new FormData();
  fd.append('apikey', env.OCR_SPACE_API_KEY);
  fd.append('language', 'eng');
  fd.append('OCREngine', motor);
  fd.append('scale', 'true');
  fd.append('detectOrientation', 'true');
  fd.append('file', new Blob([bytes], { type: tipo }), tipo === 'image/png' ? 'foto.png' : tipo === 'image/webp' ? 'foto.webp' : 'foto.jpg');
  const r = await fetch('https://api.ocr.space/parse/image', { method: 'POST', body: fd });
  const d = await r.json().catch(() => null);
  if (!r.ok || !d) throw new Error('OCR.space: HTTP ' + r.status);
  if (d.IsErroredOnProcessing) throw new Error('OCR.space: ' + [].concat(d.ErrorMessage || 'error al procesar').join(' '));
  if (!Array.isArray(d.ParsedResults)) throw new Error('OCR.space: no devolvió texto (¿límite de uso?)');
  return d.ParsedResults.map((x) => x.ParsedText || '').join('\n').replace(/^\[Note:[^\]]*\]\s*/, '');
}

/* Comparación tolerante de @usuarios (el OCR confunde l/1/i, o/0, rn/m…). Igual que en el panel. */
const canon = (s) => String(s || '').toLowerCase()
  .replace(/[1i|!]/g, 'l').replace(/0/g, 'o').replace(/5/g, 's').replace(/rn/g, 'm').replace(/vv/g, 'w')
  .replace(/[^a-z0-9]/g, '');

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

/** Lee el texto de una foto, busca las etiquetas y revisa si hay posible ganador. */
async function procesarFoto(env, id) {
  const prov = proveedorOCR(env);
  if (!prov) return { ok: false, error: 'No hay un servicio de OCR configurado.' };
  const f = await env.DB.prepare(
    'SELECT f.id, f.slot, f.r2_key, f.tipo, p.instagram FROM fotos f JOIN participantes p ON p.id = f.participante_id WHERE f.id = ?'
  ).bind(id).first();
  if (!f) return { ok: false, error: 'Foto no encontrada.' };
  const obj = await env.FOTOS.get(f.r2_key);
  if (!obj) return { ok: false, error: 'El archivo de la foto no existe.' };
  const bytes = await obj.arrayBuffer();
  const req = requisitos(await leerAjustes(env))[f.slot] || [];

  // Google: un intento y un reintento si falla. OCR.space: motor 2 y, si faltan etiquetas, también el motor 1.
  const pasos = prov === 'google' ? ['g', 'g'] : ['2', '1'];
  let texto = '', leido = false, error = null;
  for (const paso of pasos) {
    try {
      const t = paso === 'g' ? await ocrGoogle(env, bytes) : await ocrSpace(env, bytes, f.tipo, paso);
      texto = texto ? texto + '\n---\n' + t : t;
      leido = true;
      error = null;
      if (prov === 'google' || req.every((h) => contiene(texto, h))) break;
    } catch (e) {
      error = String((e && e.message) || e).slice(0, 240);
      if (!leido) await new Promise((r) => setTimeout(r, 1200));
    }
  }
  if (!leido) {
    await env.DB.prepare('UPDATE fotos SET ocr_error = ?, ocr_intentos = ocr_intentos + 1 WHERE id = ? AND r2_key = ?').bind(error, id, f.r2_key).run();
    return { ok: false, error };
  }
  const buscar = [...new Set([...req, normIG(f.instagram)])];
  const etiquetas = buscar.filter((h) => contiene(texto, h));
  // "AND r2_key = ?" evita guardar la lectura de una foto que la persona ya reemplazó.
  await env.DB.prepare('UPDATE fotos SET ocr_texto = ?, ocr_en = ?, etiquetas = ?, ocr_error = NULL, ocr_intentos = ocr_intentos + 1 WHERE id = ? AND r2_key = ?')
    .bind(texto.slice(0, 12000), ahora(), JSON.stringify(etiquetas), id, f.r2_key).run();
  await revisarCandidato(env);
  return { ok: true, etiquetas };
}

/* ------------------------------------------------------------------ */
/* Panel de administración                                             */
/* ------------------------------------------------------------------ */

function esAdmin(req, env) {
  const k = req.headers.get('x-admin-key') || '';
  const clave = env.ADMIN_PASSWORD || '';
  if (!clave || k.length !== clave.length) return false;
  let r = 0;
  for (let i = 0; i < k.length; i++) r |= k.charCodeAt(i) ^ clave.charCodeAt(i);
  return r === 0;
}

function exigirAdmin(req, env) {
  if (!esAdmin(req, env)) throw new HttpError(401, 'Clave de administrador incorrecta.');
}

async function admin(req, env, ctx, ruta, m) {
  let mm;
  if (m === 'GET' && ruta === '/estado') return estadoAdmin(env);
  if (m === 'GET' && (mm = ruta.match(/^\/texto\/(\d+)$/))) return textoFoto(env, Number(mm[1]));
  if (m === 'POST' && ruta === '/ocr') return guardarOCR(req, env);
  if (m === 'POST' && ruta === '/releer') return releer(req, env);
  if (m === 'POST' && ruta === '/releer-pendientes') return releerPendientes(env, ctx);
  if (m === 'POST' && ruta === '/revision') return revisarFoto(req, env);
  if (m === 'POST' && ruta === '/ganador') return fijarGanador(req, env);
  if (m === 'POST' && ruta === '/ajustes') return cambiarAjustes(req, env);
  if (m === 'GET' && ruta === '/cronograma') return cronograma(env);
  if (m === 'POST' && ruta === '/cronograma') return guardarCronograma(req, env);
  if (m === 'POST' && ruta === '/borrar') return borrarParticipante(req, env);
  if (m === 'POST' && ruta === '/probar-aviso') return probarAviso(env);
  throw new HttpError(404, 'Ruta no encontrada.');
}

function requisitos(cfg) {
  const gdg = normIG(cfg.gdg_ig || 'gdgcochabamba');
  const r = { selfie: [gdg] };
  for (const slot of ['expert1', 'expert2', 'expert3']) {
    const e = (cfg.experts || []).find((x) => x.slot === slot);
    r[slot] = [e && normIG(e.ig), gdg].filter(Boolean);
  }
  return r;
}

async function cargarTodo(env) {
  const [ps, fs] = await env.DB.batch([
    env.DB.prepare('SELECT id, codigo, nombre, celular, instagram, creado_en, p404_en, dev_en, completado_en FROM participantes ORDER BY creado_en DESC'),
    env.DB.prepare('SELECT id, participante_id, slot, bytes, subido_en, ocr_en, etiquetas, revision, ocr_error, ocr_intentos, (ocr_texto IS NOT NULL) AS tiene_texto FROM fotos'),
  ]);
  return { ps: ps.results, fs: fs.results };
}

function evaluar(ps, fs, cfg) {
  const req = requisitos(cfg);
  return ps.map((p) => {
    const mias = fs.filter((f) => f.participante_id === p.id);
    const fotos = {};
    let ok = 0;
    let pendientes = 0;
    for (const slot of SLOTS) {
      const f = mias.find((x) => x.slot === slot);
      if (!f) { fotos[slot] = null; continue; }
      let etiquetas = null;
      try { etiquetas = f.etiquetas ? JSON.parse(f.etiquetas) : null; } catch { etiquetas = null; }
      let valida = null;
      if (f.revision === 'ok') valida = true;
      else if (f.revision === 'rechazada') valida = false;
      else if (etiquetas) valida = req[slot].every((h) => etiquetas.includes(h));
      if (valida === true) ok++;
      if (valida === null) pendientes++;
      fotos[slot] = {
        id: f.id, bytes: f.bytes, subido_en: f.subido_en, ocr: !!f.ocr_en, tieneTexto: !!f.tiene_texto,
        error: f.ocr_error || null, intentos: f.ocr_intentos || 0,
        etiquetas, requeridas: req[slot], revision: f.revision, valida,
      };
    }
    return { ...p, fotos, ok, pendientes, cumple: !!p.completado_en && ok === SLOTS.length };
  });
}

function candidato(participantes) {
  return participantes.filter((p) => p.cumple).sort((a, b) => a.completado_en - b.completado_en)[0] || null;
}

async function estadoAdmin(env) {
  const cfg = await leerAjustes(env);
  const { ps, fs } = await cargarTodo(env);
  const { results: ev } = await env.DB.prepare('SELECT tipo, COUNT(*) AS n FROM eventos GROUP BY tipo').all();
  const participantes = evaluar(ps, fs, cfg);
  const cand = candidato(participantes);
  const cuenta = (fn) => participantes.filter(fn).length;
  return json({
    ahora: ahora(),
    ajustes: cfg,
    telegram: !!(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID),
    ocrServidor: proveedorOCR(env) ? NOMBRE_OCR[proveedorOCR(env)] : null,
    stats: {
      registrados: participantes.length,
      p404: cuenta((p) => p.p404_en),
      dev: cuenta((p) => p.dev_en),
      conFotos: cuenta((p) => SLOTS.some((s) => p.fotos[s])),
      completados: cuenta((p) => p.completado_en),
      cumplen: cuenta((p) => p.cumple),
      sinRegistro404: (ev.find((e) => e.tipo === '404_sin_registro') || {}).n || 0,
    },
    participantes,
    candidatoId: cand ? cand.id : null,
    ganadorId: cfg.ganador_id ?? null,
  });
}

async function textoFoto(env, id) {
  const f = await env.DB.prepare('SELECT ocr_texto FROM fotos WHERE id = ?').bind(id).first();
  if (!f) throw new HttpError(404, 'Foto no encontrada.');
  return json({ texto: f.ocr_texto || '' });
}

/** Revisa si cambió el posible ganador y avisa por Telegram. */
async function revisarCandidato(env) {
  const cfg = await leerAjustes(env);
  const { ps, fs } = await cargarTodo(env);
  const cand = candidato(evaluar(ps, fs, cfg));
  if (!cand || cand.id === cfg.candidato_notificado) return null;
  await guardarAjuste(env, 'candidato_notificado', cand.id).run();
  await telegram(env,
    `🏆 Posible ganador del reto DevFest\n${cand.codigo} · ${cand.nombre}\n@${cand.instagram} · ${cand.celular}\n` +
    `Envió a las ${horaBolivia(cand.completado_en)}. Revisa sus fotos en el panel y confírmalo.`);
  return cand.id;
}

async function guardarOCR(req, env) {
  const d = await leerJSON(req, 80000);
  const id = Number(d.id);
  const f = await env.DB.prepare('SELECT id FROM fotos WHERE id = ?').bind(id).first();
  if (!f) throw new HttpError(404, 'Foto no encontrada.');
  const etiquetas = JSON.stringify([...new Set((Array.isArray(d.etiquetas) ? d.etiquetas : []).map(normIG).filter(Boolean))].slice(0, 20));
  if (typeof d.texto === 'string') {
    await env.DB.prepare('UPDATE fotos SET ocr_texto = ?, ocr_en = ?, etiquetas = ? WHERE id = ?')
      .bind(d.texto.slice(0, 12000), ahora(), etiquetas, id).run();
  } else {
    await env.DB.prepare('UPDATE fotos SET etiquetas = ? WHERE id = ?').bind(etiquetas, id).run();
  }
  const nuevo = await revisarCandidato(env);
  return json({ ok: true, nuevoCandidato: nuevo });
}

async function releer(req, env) {
  const d = await leerJSON(req);
  if (!proveedorOCR(env)) throw new HttpError(400, 'No hay un servicio de OCR configurado en el servidor.');
  const r = await procesarFoto(env, Number(d.id));
  if (!r.ok) throw new HttpError(502, r.error || 'No se pudo leer la foto.');
  return json({ ok: true, etiquetas: r.etiquetas });
}

/** Vuelve a intentar las fotos que quedaron sin leer (errores o lecturas que no llegaron a terminar). */
async function releerPendientes(env, ctx) {
  if (!proveedorOCR(env)) return json({ ok: false, encoladas: 0 });
  const { results } = await env.DB.prepare(
    'SELECT id FROM fotos WHERE ocr_en IS NULL AND ocr_intentos < 4 AND (ocr_error IS NOT NULL OR subido_en < ?) ORDER BY subido_en LIMIT 6'
  ).bind(ahora() - 60000).all();
  ctx.waitUntil((async () => {
    for (const f of results) await procesarFoto(env, f.id).catch((e) => console.error('OCR', e));
  })());
  return json({ ok: true, encoladas: results.length });
}

async function revisarFoto(req, env) {
  const d = await leerJSON(req);
  if (!['auto', 'ok', 'rechazada'].includes(d.revision)) throw new HttpError(400, 'Revisión inválida.');
  const r = await env.DB.prepare('UPDATE fotos SET revision = ? WHERE id = ?').bind(d.revision, Number(d.id)).run();
  if (!r.meta.changes) throw new HttpError(404, 'Foto no encontrada.');
  const nuevo = await revisarCandidato(env);
  return json({ ok: true, nuevoCandidato: nuevo });
}

async function fijarGanador(req, env) {
  const d = await leerJSON(req);
  const id = d.id == null ? null : Number(d.id);
  if (id != null) {
    const p = await env.DB.prepare('SELECT id, completado_en FROM participantes WHERE id = ?').bind(id).first();
    if (!p) throw new HttpError(404, 'Participante no encontrado.');
    if (!p.completado_en) throw new HttpError(400, 'Esa persona todavía no envió el reto.');
  }
  await guardarAjuste(env, 'ganador_id', id).run();
  return json({ ok: true, ganadorId: id });
}

async function cambiarAjustes(req, env) {
  const d = await leerJSON(req);
  const cfg = await leerAjustes(env);
  const lote = [];
  let tocaEtiquetas = false;

  if (Array.isArray(d.experts)) {
    const experts = ['expert1', 'expert2', 'expert3'].map((slot, i) => {
      const e = d.experts[i] || {};
      const nombre = String(e.nombre || '').trim().slice(0, 60);
      const ig = normIG(e.ig);
      if (!nombre) throw new HttpError(400, `Falta el nombre del expert ${i + 1}.`);
      if (!/^[a-z0-9._]{1,30}$/.test(ig)) throw new HttpError(400, `Revisa el Instagram del expert ${i + 1}.`);
      return { slot, nombre, ig };
    });
    if (JSON.stringify(experts) !== JSON.stringify(cfg.experts)) tocaEtiquetas = true;
    lote.push(guardarAjuste(env, 'experts', experts));
  }
  if (d.gdg_ig != null) {
    const g = normIG(d.gdg_ig);
    if (!/^[a-z0-9._]{1,30}$/.test(g)) throw new HttpError(400, 'Revisa el Instagram del GDG.');
    if (g !== cfg.gdg_ig) tocaEtiquetas = true;
    lote.push(guardarAjuste(env, 'gdg_ig', g));
  }
  if (d.anuncio != null) lote.push(guardarAjuste(env, 'anuncio', String(d.anuncio).trim().slice(0, 200)));
  if (typeof d.reto_abierto === 'boolean') lote.push(guardarAjuste(env, 'reto_abierto', d.reto_abierto));
  if (typeof d.registro_abierto === 'boolean') lote.push(guardarAjuste(env, 'registro_abierto', d.registro_abierto));

  // Si cambian los @, hay que volver a buscar etiquetas en los textos ya leídos.
  if (tocaEtiquetas) {
    lote.push(env.DB.prepare('UPDATE fotos SET etiquetas = NULL WHERE ocr_texto IS NOT NULL'));
    lote.push(guardarAjuste(env, 'candidato_notificado', null));
  }
  if (lote.length) await env.DB.batch(lote);
  return json({ ok: true, reanalizar: tocaEtiquetas });
}

async function guardarCronograma(req, env) {
  const d = await leerJSON(req, 60000);
  if (!Array.isArray(d.sesiones) || !d.sesiones.length) throw new HttpError(400, 'No hay cambios para guardar.');
  const lote = d.sesiones.map((s) => {
    if (!HORA.test(s.ini) || !HORA.test(s.fin)) throw new HttpError(400, 'Revisa las horas: usa el formato HH:MM.');
    if (s.fin <= s.ini) throw new HttpError(400, `La sesión de las ${s.ini} termina antes de empezar.`);
    const texto = (v) => (v == null || String(v).trim() === '' ? null : String(v).trim().slice(0, 120));
    return env.DB.prepare('UPDATE sesiones SET ini = ?, fin = ?, titulo = ?, ponente = ?, gde = ? WHERE id = ?')
      .bind(s.ini, s.fin, texto(s.titulo), texto(s.ponente), s.gde ? 1 : 0, Number(s.id));
  });
  await env.DB.batch(lote);
  return json({ ok: true, guardadas: lote.length });
}

async function borrarParticipante(req, env) {
  const d = await leerJSON(req);
  const id = Number(d.id);
  const { results } = await env.DB.prepare('SELECT r2_key FROM fotos WHERE participante_id = ?').bind(id).all();
  for (const f of results) await env.FOTOS.delete(f.r2_key);
  const cfg = await leerAjustes(env);
  const lote = [
    env.DB.prepare('DELETE FROM fotos WHERE participante_id = ?').bind(id),
    env.DB.prepare('DELETE FROM eventos WHERE participante_id = ?').bind(id),
    env.DB.prepare('DELETE FROM participantes WHERE id = ?').bind(id),
  ];
  if (cfg.ganador_id === id) lote.push(guardarAjuste(env, 'ganador_id', null));
  if (cfg.candidato_notificado === id) lote.push(guardarAjuste(env, 'candidato_notificado', null));
  await env.DB.batch(lote);
  return json({ ok: true });
}

async function telegram(env, texto) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return false;
  try {
    const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: texto }),
    });
    return r.ok;
  } catch (e) {
    console.error('Telegram', e);
    return false;
  }
}

async function probarAviso(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID) return json({ ok: false, configurado: false });
  const ok = await telegram(env, '✅ Prueba del panel DevFest: los avisos de Telegram funcionan.');
  return json({ ok, configurado: true });
}
