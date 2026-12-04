/* Registro "Participa y gana" (QR del cartel). Después del registro el juego empieza sin avisar. */
(() => {
'use strict';
const { $, api } = window.DF;

function mostrarListo(d) {
  $('#registro').hidden = true;
  $('#listo').hidden = false;
  const primero = String(d.nombre || '').split(' ')[0];
  $('#listoTitulo').textContent = primero ? `¡Listo, ${primero}!` : '¡Listo!';
  $('#listoCodigo').textContent = d.codigo;
}

function error(el, msg) {
  el.textContent = msg;
  el.hidden = !msg;
}

$('#fRegistro').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#regErr');
  const datos = {
    nombre: $('#nombre').value.trim(),
    celular: $('#celular').value.trim(),
    instagram: $('#instagram').value.trim(),
    consentimiento: $('#consent').checked,
  };
  if (datos.nombre.length < 3) return error(err, 'Escribe tu nombre y apellido.');
  if (datos.celular.replace(/\D/g, '').length < 7) return error(err, 'Revisa tu número de celular.');
  if (!datos.instagram.replace(/^@+/, '')) return error(err, 'Escribe tu usuario de Instagram.');
  if (!datos.consentimiento) return error(err, 'Marca la casilla para aceptar que guardemos tus datos.');
  error(err, '');
  const btn = $('#btnReg');
  btn.disabled = true;
  btn.innerHTML = '<span class="spinner" aria-hidden="true"></span> Registrando…';
  try {
    mostrarListo(await api('/registro', { method: 'POST', json: datos }));
  } catch (e) {
    error(err, e.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Participar';
  }
});

$('#verRecuperar').addEventListener('click', () => {
  $('#fRegistro').hidden = true;
  $('#fRecuperar').hidden = false;
  $('#rCel').value = $('#celular').value;
  $('#rCel').focus();
});
$('#verRegistro').addEventListener('click', () => {
  $('#fRecuperar').hidden = true;
  $('#fRegistro').hidden = false;
});
$('#fRecuperar').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const err = $('#recErr');
  const btn = ev.submitter || $('#fRecuperar button[type=submit]');
  btn.disabled = true;
  try {
    mostrarListo(await api('/recuperar', { method: 'POST', json: { celular: $('#rCel').value, codigo: $('#rCod').value } }));
  } catch (e) {
    error(err, e.message);
  } finally {
    btn.disabled = false;
  }
});

api('/yo').then((yo) => { if (yo && yo.registrado) mostrarListo(yo); }).catch(() => {});
})();
