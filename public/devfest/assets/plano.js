/*
  Geometría del edificio (window.PLANO)
  Edificio de Post Grado · Universidad Católica Boliviana "San Pablo"
  Hecho a partir del bosquejo: esquemático, no está a escala.
  Cada piso usa un plano de 400 × 420 unidades. (0,0) es la esquina de arriba a la izquierda.
*/
window.PLANO = (() => {
  'use strict';

  const PISOS = [
    { id: 'pb', nivel: 0, corto: 'PB',  nombre: 'Planta baja',  en: 'en la planta baja',  al: 'a la planta baja', sub: 'Auditorio 1',  iso: 'Auditorio 1', color: 'blue' },
    { id: 'p2', nivel: 1, corto: '2.º', nombre: 'Segundo piso', en: 'en el segundo piso', al: 'al segundo piso',  sub: 'Aulas Lab',    iso: 'Aulas Lab',   color: 'green' },
    { id: 'p3', nivel: 2, corto: '3.º', nombre: 'Tercer piso',  en: 'en el tercer piso',  al: 'al tercer piso',   sub: 'Sin actividades', iso: 'Sin actividades', vacio: true },
    { id: 'p4', nivel: 3, corto: '4.º', nombre: 'Cuarto piso',  en: 'en el cuarto piso',  al: 'al cuarto piso',   sub: 'Auditorio 2',  iso: 'Auditorio 2', color: 'yellow' },
  ];

  /* tipo: sala (tiene cronograma) | gradas | banos | bloque (sin uso) | 404 */
  const AMBIENTES = [
    // Planta baja
    { id: 'aud1', piso: 'pb', nombre: 'Auditorio 1', art: 'el Auditorio 1', tipo: 'sala', track: 'Track Fácil / Intro · 95 cupos',
      x: 12, y: 12, w: 376, h: 118, puerta: [70, 130], nodo: 'pb_aud1', asientos: [30, 30, 300, 86], escenario: { x: 348, y: 24, w: 28, h: 94, vertical: true } },
    { id: 'pb-gradas', piso: 'pb', nombre: 'Gradas', tipo: 'gradas', x: 262, y: 142, w: 126, h: 88, nodo: 'pb_gradas' },
    { id: 'pb-banos', piso: 'pb', nombre: 'Baños', art: 'los baños', tipo: 'banos', x: 180, y: 240, w: 66, h: 58, puerta: [213, 240], nodo: 'pb_banos' },
    { id: 'pb-x', piso: 'pb', tipo: 'bloque', x: 256, y: 240, w: 132, h: 168 },

    // Segundo piso
    { id: 'lab1', piso: 'p2', nombre: 'Aula Lab 1', art: 'el Aula Lab 1', tipo: 'sala', track: 'Talleres',
      x: 12, y: 12, w: 170, h: 196, puerta: [182, 90], nodo: 'p2_c_a1', asientos: [32, 34, 132, 158] },
    { id: 'lab2', piso: 'p2', nombre: 'Aula Lab 2', art: 'el Aula Lab 2', tipo: 'sala', track: 'Talleres',
      x: 12, y: 218, w: 170, h: 190, puerta: [182, 262], nodo: 'p2_c_a2', asientos: [32, 238, 132, 152] },
    { id: 'p2-banos1', piso: 'p2', nombre: 'Baños', art: 'los baños', tipo: 'banos', x: 288, y: 12, w: 100, h: 96, puerta: [288, 60], nodo: 'p2_c_b1' },
    { id: 'p2-gradas', piso: 'p2', nombre: 'Gradas', tipo: 'gradas', x: 288, y: 128, w: 100, h: 118, nodo: 'p2_gradas' },
    { id: 'p2-banos2', piso: 'p2', nombre: 'Baños', art: 'los baños', tipo: 'banos', x: 288, y: 290, w: 100, h: 118, puerta: [288, 340], nodo: 'p2_c_b2' },

    // Cuarto piso
    { id: 'aud2', piso: 'p4', nombre: 'Auditorio 2', art: 'el Auditorio 2', tipo: 'sala', track: 'Track Avanzado · 70 cupos',
      x: 12, y: 78, w: 236, h: 330, puerta: [248, 262], nodo: 'p4_aud2', asientos: [30, 122, 200, 274], escenario: { x: 50, y: 88, w: 160, h: 16 } },
    { id: 'p4-gradas', piso: 'p4', nombre: 'Gradas', tipo: 'gradas', x: 290, y: 118, w: 98, h: 160, nodo: 'p4_gradas' },
    { id: 'aula404', piso: 'p4', nombre: 'Aula 404', tipo: '404', x: 290, y: 300, w: 98, h: 108, puerta: [290, 354] },

    // Ubicación por confirmar: no aparece en el plano hasta tener su lugar
    { id: 'lab3', piso: null, nombre: 'Aula Lab 3', art: 'el Aula Lab 3', tipo: 'sala', track: 'Talleres' },
  ];

  /* Un QR por punto. En producción: llajtasoft.com/devfest/?q=<id> */
  const QRS = {
    'pb-entrada':    { piso: 'pb', nombre: 'Entrada principal',       nodo: 'pb_entrada', pos: [95, 384] },
    'pb-auditorio1': { piso: 'pb', nombre: 'Puerta del Auditorio 1',  nodo: 'pb_aud1',    pos: [70, 150],  sala: 'aud1' },
    'p2-gradas':     { piso: 'p2', nombre: 'Llegada de las gradas',   nodo: 'p2_c_g',     pos: [258, 187] },
    'p2-lab1':       { piso: 'p2', nombre: 'Puerta del Aula Lab 1',   nodo: 'p2_c_a1',    pos: [204, 90],  sala: 'lab1' },
    'p2-lab2':       { piso: 'p2', nombre: 'Puerta del Aula Lab 2',   nodo: 'p2_c_a2',    pos: [204, 262], sala: 'lab2' },
    'p4-auditorio2': { piso: 'p4', nombre: 'Entrada del Auditorio 2', nodo: 'p4_aud2',    pos: [268, 262], sala: 'aud2' },
  };

  /* Red de pasillos para trazar rutas: [piso, x, y] */
  const NODOS = {
    pb_entrada: ['pb', 95, 398], pb_hall: ['pb', 95, 290], pb_hall_n: ['pb', 95, 172], pb_aud1: ['pb', 70, 150],
    pb_cruce: ['pb', 212, 186], pb_gradas: ['pb', 325, 186], pb_banos: ['pb', 213, 226],
    p2_c_b1: ['p2', 232, 60], p2_c_a1: ['p2', 232, 90], p2_c_g: ['p2', 232, 187], p2_c_a2: ['p2', 232, 262], p2_c_b2: ['p2', 232, 340], p2_gradas: ['p2', 338, 187],
    p4_gradas: ['p4', 339, 198], p4_rellano: ['p4', 268, 198], p4_aud2: ['p4', 268, 262],
  };
  const ARISTAS = [
    ['pb_entrada', 'pb_hall'], ['pb_hall', 'pb_hall_n'], ['pb_hall_n', 'pb_aud1'], ['pb_hall_n', 'pb_cruce'], ['pb_cruce', 'pb_gradas'], ['pb_cruce', 'pb_banos'],
    ['p2_c_b1', 'p2_c_a1'], ['p2_c_a1', 'p2_c_g'], ['p2_c_g', 'p2_c_a2'], ['p2_c_a2', 'p2_c_b2'], ['p2_c_g', 'p2_gradas'],
    ['p4_gradas', 'p4_rellano'], ['p4_rellano', 'p4_aud2'],
    ['pb_gradas', 'p2_gradas', 90], ['p2_gradas', 'p4_gradas', 180],
  ];

  return { PISOS, AMBIENTES, QRS, NODOS, ARISTAS };
})();
