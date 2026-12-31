'use strict';

// Puente front -> dominio (contrato v7, §5 y §6): lo que el formulario da por válido
// (Interfaz.validarTodo) lo acepta Dominio.crearPedido con el payload de armarPayload.
// Carga <script id="logica"> de src/index.html en vm (igual que front.test.js) y
// src/Dominio.js con require. Cada caso corre sobre una copia nueva del estado, así
// la regla de un pedido activo por teléfono no mezcla casos entre sí.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { Dominio } = require('../src/Dominio.js');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
const bloqueLogica = /<script id="logica">([\s\S]*?)<\/script>/.exec(HTML);
if (!bloqueLogica) throw new Error('src/index.html no tiene <script id="logica">');
const I = vm.runInNewContext(bloqueLogica[1] + '\n;Interfaz;', {});

// Ramas dormidas encendidas para los casos con punto de encuentro u hora (§6.1 v9).
const FLAGS_ON = Object.freeze({ puntoEncuentro: true, hora: true });

const H = 3600000;
const AHORA = Date.parse('2026-12-30T20:00:00Z');

function estadoBase(puntos) {
  return {
    config: {
      acepta_pedidos: true,
      pasas_activas: true,
      max_vasos_por_pedido: 4,
      ttl_reserva_min: 30,
      puntos_encuentro: puntos === undefined ? 'Parque | Portería | Otro lugar' : puntos,
      inicio_sistema: AHORA - 30 * 24 * H,
    },
    productos: [
      { producto_id: 'MEDIANO', negocio_id: 'arroz-2026', nombre: 'Arroz con leche', capacidad_oz: 12, precio_cop: 5000, activo: true },
    ],
    lotes: [
      {
        lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H,
        volumen_neto_ml: 3000, vasos_a_envasar: 10, costo_total_lote_cop: 20000, nota: '', mensaje: '',
      },
    ],
    movimientos: [
      {
        mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: AHORA - H, tipo: 'ENVASADO', referencia_id: 'MEDIANO',
        lote_id: 'L-001', pedido_id: '', cantidad: 10, costo_cop: '', nota: '',
      },
    ],
    pedidos: [],
    items: [],
    pagos: [],
  };
}

// Las 9 claves de datos del formulario.
function datosCaso(cambios) {
  return Object.assign({
    cliente_nombre: 'Cliente de prueba',
    telefono: '',
    entrega_tipo: 'RECOGER',
    apto_torre: '',
    cantidad: 1,
    cantidad_con_pasas: 0,
    metodo_previsto: 'EFECTIVO',
    nota_cliente: '',
    campo_extra: '',
  }, cambios);
}

function extrasCaso(cambios) {
  return Object.assign({ lugar_otro: '', hora_opcion: '', hora_otra: '' }, cambios || {});
}

const LUGAR_40 = 'Salón comunal de la torre 3, primer piso';
const HORA_20 = 'hoy 6:30 p. m. o 7pm';
const NOTA_105 = 'n'.repeat(105);
const TARDE = 'Tarde (2 a 6 p. m.)';
const MANANA = 'Mañana (8 a. m. a 12 m.)';

// esperada: nota_cliente que debe quedar en la fila (con ' si empieza por fórmula).
const CASOS = [
  { nombre: 'RECOGER sin nota', datos: { telefono: '3000000011' }, esperada: '' },
  { nombre: 'APARTAMENTO', datos: { telefono: '3000000012', entrega_tipo: 'APARTAMENTO', apto_torre: ' Torre 2 apto 301 ' }, esperada: '' },
  { nombre: 'PUNTO_ENCUENTRO Parque', datos: { telefono: '3000000013', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Parque' }, esperada: '' },
  {
    nombre: 'PUNTO_ENCUENTRO Portería con nota',
    datos: { telefono: '3000000014', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería', nota_cliente: ' Llevo sombrilla roja ' },
    esperada: 'Llevo sombrilla roja',
  },
  {
    nombre: 'Otro lugar con lugar de 40',
    datos: { telefono: '3000000015', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar' },
    extras: { lugar_otro: LUGAR_40 },
    esperada: 'Otro lugar: ' + LUGAR_40,
  },
  {
    nombre: 'RECOGER con hora fija',
    datos: { telefono: '3000000016' },
    extras: { hora_opcion: TARDE },
    esperada: 'Hora de entrega: ' + TARDE,
  },
  {
    nombre: 'APARTAMENTO con hora OTRA de 20',
    datos: { telefono: '3000000017', entrega_tipo: 'APARTAMENTO', apto_torre: 'Torre 1 apto 102' },
    extras: { hora_opcion: '__OTRA__', hora_otra: HORA_20 },
    esperada: 'Hora de entrega: ' + HORA_20,
  },
  {
    nombre: 'Otro lugar 40 + hora OTRA 20 + nota justo en el presupuesto',
    datos: { telefono: '3000000018', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar', nota_cliente: NOTA_105 },
    extras: { lugar_otro: LUGAR_40, hora_opcion: '__OTRA__', hora_otra: HORA_20 },
    esperada: 'Otro lugar: ' + LUGAR_40 + ' | Hora de entrega: ' + HORA_20 + ' | ' + NOTA_105,
    largo: 200,
  },
  { nombre: "nota '=1+1' sola", datos: { telefono: '3000000019', nota_cliente: '=1+1' }, esperada: "'=1+1" },
  { nombre: 'teléfono +57 300 000 0001', datos: { telefono: '+57 300 000 0001' }, esperada: '', telefono: '3000000001' },
  { nombre: 'teléfono 300 000 0002', datos: { telefono: '300 000 0002' }, esperada: '', telefono: '3000000002' },
  {
    nombre: '3 vasos, 2 con pasas y hora de mañana',
    datos: { telefono: '3000000020', cantidad: 3, cantidad_con_pasas: 2 },
    extras: { hora_opcion: MANANA },
    esperada: 'Hora de entrega: ' + MANANA,
  },
  {
    nombre: 'lugar y hora con espacios, saltos y |',
    datos: { telefono: '3000000021', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: ' Otro lugar ', nota_cliente: ' gracias ' },
    extras: { lugar_otro: '  Cancha |  de\n fútbol ', hora_opcion: '__OTRA__', hora_otra: ' 5 | 6\np. m. ' },
    esperada: 'Otro lugar: Cancha / de fútbol | Hora de entrega: 5 / 6 p. m. | gracias',
  },
  {
    nombre: 'nota con espacios y salto de línea interno',
    datos: { telefono: '3000000022', nota_cliente: '  timbre\nsin canela  ' },
    esperada: 'timbre\nsin canela',
  },
  {
    nombre: "lugar con nota '=': la compuesta no empieza por fórmula",
    datos: { telefono: '3000000023', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar', nota_cliente: '=HIPERVINCULO("x")' },
    extras: { lugar_otro: '=1+1' },
    esperada: 'Otro lugar: =1+1 | =HIPERVINCULO("x")',
  },
  {
    nombre: "hora OTRA que empieza por '-'",
    datos: { telefono: '3000000024' },
    extras: { hora_opcion: '__OTRA__', hora_otra: '-5 min' },
    esperada: 'Hora de entrega: -5 min',
  },
];

// Casos con las banderas por defecto (producción: sin punto de encuentro ni hora). Lugar y
// hora escritos se ignoran y la nota va tal cual (recortada).
const CASOS_DEFECTO = [
  {
    nombre: 'RECOGER con banderas por defecto: ignora hora y lugar',
    datos: { telefono: '3000000031', nota_cliente: '  sin canela  ' },
    extras: { lugar_otro: 'Salón comunal', hora_opcion: TARDE },
    esperada: 'sin canela',
  },
  {
    nombre: 'APARTAMENTO con banderas por defecto y nota de 200',
    datos: { telefono: '3000000032', entrega_tipo: 'APARTAMENTO', apto_torre: ' Torre 2, apto 405 ', nota_cliente: 'n'.repeat(200) },
    extras: { hora_opcion: '__OTRA__', hora_otra: HORA_20 },
    esperada: 'n'.repeat(200),
    apto: 'Torre 2, apto 405',
  },
];

function blindar(texto) {
  return /^[=+\-@\t\r]/.test(texto) ? "'" + texto : texto;
}

test('puente: textos de prueba con el largo previsto', () => {
  assert.equal(LUGAR_40.length, 40);
  assert.equal(HORA_20.length, 20);
  assert.ok(CASOS.length >= 12);
  const claves = CASOS.map((c, i) => 'puente-caso-' + String(i + 1).padStart(4, '0'));
  assert.equal(new Set(claves).size, CASOS.length, 'claves distintas');
  assert.equal(new Set(CASOS.map((c) => I.normalizarTelefono(c.datos.telefono))).size, CASOS.length, 'teléfonos distintos ya normalizados');
  const todos = CASOS.concat(CASOS_DEFECTO).map((c) => I.normalizarTelefono(c.datos.telefono));
  assert.equal(new Set(todos).size, CASOS.length + CASOS_DEFECTO.length, 'teléfonos distintos también con los casos por defecto');
  assert.ok(CASOS_DEFECTO.length >= 2);
});

CASOS.forEach((caso, i) => {
  test('puente ' + (i + 1) + ': ' + caso.nombre, () => {
    const estado = estadoBase();
    const disp = Dominio.disponibilidad(estado, AHORA);
    assert.equal(disp.stock_disponible, 10);
    const d = datosCaso(caso.datos);
    const ex = extrasCaso(caso.extras);
    const clave = 'puente-caso-' + String(i + 1).padStart(4, '0');

    const v = I.validarTodo(d, ex, disp, FLAGS_ON);
    assert.equal(v.ok, true, JSON.stringify(v.errores));
    const payload = I.armarPayload(d, disp, clave, ex, FLAGS_ON);
    assert.equal(Object.keys(payload).length, 10);

    const r = Dominio.crearPedido(estado, payload, AHORA);
    assert.equal(r.ok, true, r.mensaje);
    assert.equal(r.estado_pedido, 'NUEVO');
    const fila = r.cambios.insertar.pedidos[0];
    assert.equal(fila.idempotency_key, clave);
    assert.equal(fila.entrega_tipo, d.entrega_tipo);
    if (d.entrega_tipo === 'PUNTO_ENCUENTRO' && d.apto_torre.trim() === 'Otro lugar') {
      assert.equal(fila.apto_torre, 'Otro lugar');
    }
    if (caso.telefono) assert.equal(fila.telefono, caso.telefono);

    const compuesta = I.componerNota(d, ex, disp, FLAGS_ON);
    assert.equal(payload.nota_cliente, compuesta);
    assert.equal(fila.nota_cliente, blindar(compuesta));
    assert.equal(fila.nota_cliente, caso.esperada);
    if (caso.largo) assert.equal(compuesta.length, caso.largo);
  });
});

CASOS_DEFECTO.forEach((caso, i) => {
  test('puente por defecto ' + (i + 1) + ': ' + caso.nombre, () => {
    const estado = estadoBase();
    const disp = Dominio.disponibilidad(estado, AHORA);
    const d = datosCaso(caso.datos);
    const ex = extrasCaso(caso.extras);
    const clave = 'puente-defecto-' + String(i + 1).padStart(4, '0');

    // Sin pasar flags: FLAGS_DEFECTO (punto de encuentro y hora apagados).
    assert.equal(I.horaVisible(d, disp), false);
    assert.equal(I.lugarActivo(d, disp), false);
    const v = I.validarTodo(d, ex, disp);
    assert.equal(v.ok, true, JSON.stringify(v.errores));
    const payload = I.armarPayload(d, disp, clave, ex);
    assert.equal(Object.keys(payload).length, 10);
    assert.equal(payload.nota_cliente, caso.esperada);
    assert.ok(!/Hora de entrega|Otro lugar/.test(payload.nota_cliente), 'sin hora ni lugar');

    const r = Dominio.crearPedido(estado, payload, AHORA);
    assert.equal(r.ok, true, r.mensaje);
    const fila = r.cambios.insertar.pedidos[0];
    assert.equal(fila.idempotency_key, clave);
    assert.equal(fila.entrega_tipo, d.entrega_tipo);
    assert.equal(fila.apto_torre, caso.apto || '');
    assert.equal(fila.nota_cliente, blindar(caso.esperada));
  });
});

test('puente por defecto: PUNTO_ENCUENTRO apagado no se envía', () => {
  const estado = estadoBase();
  const disp = Dominio.disponibilidad(estado, AHORA);
  const d = datosCaso({ telefono: '3000000033', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Parque' });
  const v = I.validarTodo(d, extrasCaso(), disp);
  assert.equal(v.ok, false);
  assert.ok(v.errores.entrega_tipo, 'error en la entrega');
  // El formulario lo pasa a RECOGER (con aviso) y entonces sí se puede enviar.
  const ajuste = I.ajustarFormulario(d, disp);
  assert.equal(ajuste.datos.entrega_tipo, 'RECOGER');
  assert.equal(ajuste.datos.apto_torre, '');
  assert.equal(ajuste.ajustes.length, 1);
  assert.equal(I.validarTodo(ajuste.datos, extrasCaso(), disp).ok, true);
});

test('puente: "Otro lugar" fuera de puntos_encuentro lo rechazan el formulario y el servidor', () => {
  const estado = estadoBase('Parque | Portería');
  const disp = Dominio.disponibilidad(estado, AHORA);
  const d = datosCaso({ telefono: '3000000099', entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar' });
  const ex = extrasCaso({ lugar_otro: 'Salón comunal' });
  const v = I.validarTodo(d, ex, disp, FLAGS_ON);
  assert.equal(v.ok, false);
  assert.ok(v.errores.apto_torre, 'error en el punto');
  assert.equal(I.vistaExtras(d, ex, disp, {}, FLAGS_ON).mostrarLugarOtro, false);
  const r = Dominio.crearPedido(estado, I.armarPayload(d, disp, 'puente-caso-9999', ex, FLAGS_ON), AHORA);
  assert.equal(r.ok, false);
});
