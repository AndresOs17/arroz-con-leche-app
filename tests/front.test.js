'use strict';

// Pruebas [F] — tests/front.test.js (contrato v7, §6.1 y §10.4).
// Extrae <script id="logica"> de src/index.html y lo ejecuta en un contexto
// vm vacío. Los valores esperados están escritos a mano. Los objetos vienen
// de otro contexto vm, así que se comparan campo por campo.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const HTML = fs.readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');

const SCRIPTS = [];
{
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(HTML)) !== null) SCRIPTS.push({ atributos: m[1].trim(), codigo: m[2] });
}
const bloqueLogica = /<script id="logica">([\s\S]*?)<\/script>/.exec(HTML);
if (!bloqueLogica) throw new Error('src/index.html no tiene <script id="logica">');
const LOGICA = bloqueLogica[1];
const DOM = SCRIPTS.length > 1 ? SCRIPTS[1].codigo : '';

function cargar(codigo) {
  return vm.runInNewContext(codigo + '\n;Interfaz;', {});
}

const I = cargar(LOGICA);

// --------------------------------------------------------------------------
// Ayudas
// --------------------------------------------------------------------------

function igual(real, esperado, ruta) {
  const donde = ruta || 'valor';
  if (esperado === null || typeof esperado !== 'object') {
    assert.strictEqual(real, esperado, donde);
    return;
  }
  if (Array.isArray(esperado)) {
    assert.ok(Array.isArray(real), donde + ' debe ser arreglo');
    assert.strictEqual(real.length, esperado.length, donde + '.length');
    esperado.forEach((v, i) => igual(real[i], v, donde + '[' + i + ']'));
    return;
  }
  assert.ok(real !== null && typeof real === 'object' && !Array.isArray(real), donde + ' debe ser objeto');
  assert.deepStrictEqual(Object.keys(real).sort(), Object.keys(esperado).sort(), donde + ' (campos)');
  for (const k of Object.keys(esperado)) igual(real[k], esperado[k], donde + '.' + k);
}

function congelar(o) {
  if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) congelar(o[k]);
  }
  return o;
}

function normal(texto) {
  return String(texto).replace(/[\u00A0\u202F]/g, ' ');
}

function claves(obj) {
  return Object.keys(obj).sort();
}

// Instantes fijos (UTC), calculados a mano. Bogotá = UTC-5 sin horario de verano.
const T_20_00 = 1798660800000; // 2026-12-30T20:00:00Z -> 3:00 p. m.
const T_20_10 = 1798661400000; // 2026-12-30T20:10:00Z
const T_20_30 = 1798662600000; // 2026-12-30T20:30:00Z
const T_20_40 = 1798663200000; // 2026-12-30T20:40:00Z -> 3:40 p. m.
const T_21_00 = 1798664400000; // 2026-12-30T21:00:00Z
const T_21_05 = 1798664700000; // 2026-12-30T21:05:00Z
const T_21_29 = 1798666140000; // 2026-12-30T21:29:00Z
const T_21_30 = 1798666200000; // 2026-12-30T21:30:00Z -> 4:30 p. m.
const SEIS_H_DESPUES = 1798686000000; // T_21_00 + 6 h
const CUARENTA_Y_OCHO_H_DESPUES = 1798837200000; // T_21_00 + 48 h

const DISP = congelar({
  acepta_pedidos: true,
  pasas_activas: true,
  stock_disponible: 5,
  precio_cop: 5000,
  max_vasos_por_pedido: 4,
  ttl_reserva_min: 30,
  proxima_tanda_texto: 'Sábado en la mañana',
  whatsapp_contacto: '300 123 4567',
  llave_pago: '@arrozana',
  titular_llave: 'Ana Pérez',
  msg_aviso_datos: 'Usamos tus datos solo para este pedido.',
  nombre_venta: 'Arroz con leche de Ana',
  puntos_encuentro: ['Portería', 'Parque'],
  producto_nombre: 'Vaso mediano',
  capacidad_oz: 12,
});

function disp(cambios) {
  return Object.assign({}, DISP, cambios || {});
}

const DATOS = congelar({
  cliente_nombre: 'Ana',
  telefono: '3001234567',
  entrega_tipo: 'RECOGER',
  apto_torre: '',
  cantidad: 2,
  cantidad_con_pasas: 1,
  metodo_previsto: 'EFECTIVO',
  nota_cliente: '',
  campo_extra: '',
});

function datos(cambios) {
  return Object.assign({}, DATOS, cambios || {});
}

const CLAVE = '0123456789abcdef0123456789abcdef';

const PAYLOAD = congelar({
  website_trap: '',
  idempotency_key: CLAVE,
  cliente_nombre: 'Ana Pérez',
  telefono: '3001234567',
  entrega_tipo: 'APARTAMENTO',
  apto_torre: 'Torre 2 apto 301',
  cantidad: 2,
  cantidad_con_pasas: 1,
  metodo_previsto: 'LLAVE',
  nota_cliente: '',
});

function payload(cambios) {
  return Object.assign({}, PAYLOAD, cambios || {});
}

const PENDIENTE = congelar({ payload: PAYLOAD, guardado_en: T_21_00 });

const RECIBO = congelar({
  pedido_id: 'P-0007',
  estado_pedido: 'NUEVO',
  total_calculado_cop: 10000,
  reservado_hasta: '2026-12-30T20:30:00.000Z',
  resumen: '2 MEDIANO (1 con pasas)',
  metodo_previsto: 'LLAVE',
  guardado_en: T_21_00,
  vence_local: T_21_30,
});

function recibo(cambios) {
  return Object.assign({}, RECIBO, cambios || {});
}

// Respuesta del servidor. Trae metodo_previsto a propósito: el recibo debe
// tomarlo del pendiente, nunca de la respuesta ni del formulario.
const RESPUESTA_OK = congelar({
  ok: true,
  mensaje: 'Pedido registrado.',
  pedido_id: 'P-0007',
  estado_pedido: 'NUEVO',
  total_calculado_cop: 10000,
  reservado_hasta: '2026-12-30T20:40:00.000Z',
  resumen: '2 MEDIANO (1 con pasas)',
  metodo_previsto: 'EFECTIVO',
});

const CAMPOS_RECIBO = ['guardado_en', 'metodo_previsto', 'pedido_id', 'reservado_hasta', 'resumen', 'estado_pedido', 'total_calculado_cop', 'vence_local'].sort();

// Ramas dormidas encendidas (punto de encuentro y hora), para probar su lógica (§6.1 v9).
const FLAGS_ON = congelar({ puntoEncuentro: true, hora: true });

// Las mismas funciones con FLAGS_ON en su parámetro opcional `flags` (F16–F19, roturas 8 y 9).
function conFlags(X) {
  return {
    horaVisible: (d, dispo) => X.horaVisible(d, dispo, FLAGS_ON),
    lugarActivo: (d, dispo) => X.lugarActivo(d, dispo, FLAGS_ON),
    componerNota: (d, ex, dispo) => X.componerNota(d, ex, dispo, FLAGS_ON),
    presupuestoNota: (d, ex, dispo) => X.presupuestoNota(d, ex, dispo, FLAGS_ON),
    validarExtras: (d, ex, dispo) => X.validarExtras(d, ex, dispo, FLAGS_ON),
    validarTodo: (d, ex, dispo) => X.validarTodo(d, ex, dispo, FLAGS_ON),
    vistaExtras: (d, ex, dispo, g) => X.vistaExtras(d, ex, dispo, g, FLAGS_ON),
    armarPayload: (d, dispo, clave, ex) => X.armarPayload(d, dispo, clave, ex, FLAGS_ON),
    vistaFormulario: (d, dispo, c, f, g) => X.vistaFormulario(d, dispo, c, f, g, FLAGS_ON),
  };
}
const E = conFlags(I);

// --------------------------------------------------------------------------
// Verificaciones compartidas con las roturas
// --------------------------------------------------------------------------

function verificarClave(X) {
  let llamadas = 0;
  const falso = {
    getRandomValues(arreglo) {
      llamadas += 1;
      for (let i = 0; i < arreglo.length; i++) arreglo[i] = i * 17;
      return arreglo;
    },
  };
  assert.equal(X.generarClave(falso), '00112233445566778899aabbccddeeff');
  assert.equal(llamadas, 1, 'usa getRandomValues una vez');
  for (const sin of [undefined, null, {}, { getRandomValues: 'no' }, 'crypto']) {
    assert.equal(X.generarClave(sin), null, 'sin crypto.getRandomValues no hay clave');
  }
  assert.equal(X.generarClave({ getRandomValues() { throw new Error('bloqueado'); } }), null);
}

function verificarCalcularVence(X) {
  const R = '2026-12-30T20:30:00.000Z';
  // ttlMin > 0: guardado_en + ttl (reloj del celular), no reservado_hasta.
  assert.equal(X.calcularVence(R, 30, T_20_10), T_20_40);
  // Reintento con el mismo guardado_en aunque el servidor reservara más tarde.
  assert.equal(X.calcularVence('2026-12-30T20:45:00.000Z', 30, T_20_10), T_20_40);
  // ttlMin no válido o referencia no numérica: los ms de reservado_hasta.
  for (const ttl of ['30', 0, -5, NaN, Infinity, null, undefined]) {
    assert.equal(X.calcularVence(R, ttl, T_20_10), T_20_30, 'ttlMin ' + String(ttl));
  }
  assert.equal(X.calcularVence(R, 30, NaN), T_20_30);
  assert.equal(X.calcularVence(R, 30, String(T_20_10)), T_20_30);
  // reservado_hasta nulo o no ISO válido: null (nunca pagable).
  const malos = [
    null, undefined, '', 'mañana', T_20_30,
    '2026-02-30T10:00:00.000Z', '2027-02-29T12:00:00.000Z', '2026-13-01T10:00:00Z',
    '2026-12-30T24:00:00Z', '2026-12-30T20:60:00Z', '2026-12-30T20:30:00',
    '2026-12-30', '2026-12-30T20:30:00.000+25:00',
  ];
  for (const malo of malos) {
    assert.equal(X.calcularVence(malo, 30, T_20_10), null, 'reservado ' + String(malo));
  }
  // Formas ISO válidas.
  assert.equal(X.calcularVence('2026-12-30T20:30:00Z', 0, 0), T_20_30);
  assert.equal(X.calcularVence('2026-12-30T15:30:00-05:00', 0, 0), T_20_30);
  assert.equal(X.calcularVence('2026-12-30T20:30Z', 0, 0), T_20_30);
  assert.equal(X.calcularVence('2028-02-29T12:00:00.000Z', 0, 0), 1835438400000);
}

function verificarVistaRecibo(X) {
  const V = T_20_40;
  // Fail-closed: un NUEVO necesita reservado_hasta ISO válido para ser pagable.
  const nuevo = { estado_pedido: 'NUEVO', reservado_hasta: '2026-12-30T20:40:00.000Z' };
  const casos = [
    [{ estado_pedido: 'CANCELADO' }, 'LLAVE', V - 1, V, 'CANCELADO', false],
    [{ estado_pedido: 'ENTREGADO' }, 'LLAVE', V - 1, V, 'ENTREGADO', false],
    [{ estado_pedido: 'CONFIRMADO' }, 'LLAVE', V - 1, V, 'CONFIRMADO', false],
    [{ estado_pedido: 'EN_ESPERA' }, 'LLAVE', V - 1, null, 'EN_ESPERA', false],
    [nuevo, 'LLAVE', V - 1, V, 'NUEVO_LLAVE', true],
    [nuevo, 'EFECTIVO', V - 1, V, 'NUEVO_EFECTIVO', false],
    [nuevo, 'LLAVE', V, V, 'NUEVO_VENCIDO', false],
    [nuevo, 'EFECTIVO', V, V, 'NUEVO_VENCIDO', false],
    [nuevo, 'LLAVE', V + 1, V, 'NUEVO_VENCIDO', false],
    [nuevo, 'LLAVE', V - 1, null, 'NUEVO_VENCIDO', false],
    [nuevo, 'LLAVE', V - 1, NaN, 'NUEVO_VENCIDO', false],
    [nuevo, 'LLAVE', V - 1, String(V), 'NUEVO_VENCIDO', false],
    // Sin hora actual válida, o con reservado_hasta ausente, nulo o inválido: vencido aunque el plazo siga.
    [nuevo, 'LLAVE', undefined, V, 'NUEVO_VENCIDO', false],
    [nuevo, 'LLAVE', NaN, V, 'NUEVO_VENCIDO', false],
    [{ estado_pedido: 'NUEVO' }, 'LLAVE', V - 1, V, 'NUEVO_VENCIDO', false],
    [{ estado_pedido: 'NUEVO', reservado_hasta: null }, 'LLAVE', V - 1, V, 'NUEVO_VENCIDO', false],
    [{ estado_pedido: 'NUEVO', reservado_hasta: 'mañana' }, 'EFECTIVO', V - 1, V, 'NUEVO_VENCIDO', false],
    [{ estado_pedido: 'NUEVO', reservado_hasta: '2026-02-30T10:00:00Z' }, 'LLAVE', V - 1, V, 'NUEVO_VENCIDO', false],
    [{ estado_pedido: 'NUEVO', reservado_hasta: T_20_40 }, 'LLAVE', V - 1, V, 'NUEVO_VENCIDO', false],
    [nuevo, 'OTRO', V - 1, V, 'DESCONOCIDO', false],
    [{ estado_pedido: 'LISTO' }, 'LLAVE', V - 1, V, 'DESCONOCIDO', false],
    [{ estado_pedido: null }, 'LLAVE', V - 1, V, 'DESCONOCIDO', false],
    [null, 'LLAVE', V - 1, V, 'DESCONOCIDO', false],
  ];
  for (const [respuesta, metodo, ahora, vence, tipo, mostrarLlave] of casos) {
    igual(
      X.vistaRecibo(respuesta, metodo, ahora, vence),
      { tipo, mostrarLlave },
      'vistaRecibo ' + JSON.stringify([respuesta, metodo, ahora, vence])
    );
  }
}

function verificarIntentos(X) {
  const g = { pendiente: PENDIENTE };
  const ev = (respuesta, intento, intentoVigente, clave) => ({
    respuesta, clave: clave === undefined ? CLAVE : clave, intento, intentoVigente, ttlMin: 30,
  });

  // FALLO (excepción o timeout llegan como null) del último intento: conserva pendiente y clave.
  let r = X.aplicarRespuesta(g, ev(null, 1, 1));
  assert.equal(r.efecto, 'REINTENTAR');
  igual(r.guardado, { pendiente: PENDIENTE });
  r = X.aplicarRespuesta(g, ev({ ok: 'true' }, 2, 2));
  assert.equal(r.efecto, 'REINTENTAR');
  assert.equal(r.guardado.pendiente.payload.idempotency_key, CLAVE);
  assert.equal(r.guardado.pendiente.guardado_en, T_21_00);

  // RECHAZO o FALLO de un intento viejo: se ignoran y la clave sigue.
  r = X.aplicarRespuesta(g, ev({ ok: false, mensaje: 'Sin cupo' }, 1, 2));
  assert.equal(r.efecto, 'IGNORAR');
  igual(r.guardado, { pendiente: PENDIENTE });
  r = X.aplicarRespuesta(g, ev(null, 1, 2));
  assert.equal(r.efecto, 'IGNORAR');

  // RECHAZO del último intento: borra pendiente y clave.
  r = X.aplicarRespuesta(g, ev({ ok: false, mensaje: 'Sin cupo' }, 2, 2));
  assert.equal(r.efecto, 'RECHAZO');
  igual(r.guardado, {});

  // OK de un intento viejo con la misma clave: se acepta. Recibo de 8 campos.
  r = X.aplicarRespuesta(g, ev(RESPUESTA_OK, 1, 3));
  assert.equal(r.efecto, 'RECIBO');
  igual(r.guardado, {
    recibo: {
      pedido_id: 'P-0007',
      estado_pedido: 'NUEVO',
      total_calculado_cop: 10000,
      reservado_hasta: '2026-12-30T20:40:00.000Z',
      resumen: '2 MEDIANO (1 con pasas)',
      metodo_previsto: 'LLAVE',
      guardado_en: T_21_00,
      vence_local: T_21_30,
    },
  });

  // Otra clave, sin pendiente o con recibo: se ignora.
  r = X.aplicarRespuesta(g, ev(RESPUESTA_OK, 3, 3, 'fedcba9876543210fedcba9876543210'));
  assert.equal(r.efecto, 'IGNORAR');
  igual(r.guardado, { pendiente: PENDIENTE });
  r = X.aplicarRespuesta({}, ev(RESPUESTA_OK, 1, 1));
  assert.equal(r.efecto, 'IGNORAR');
  igual(r.guardado, {});
  r = X.aplicarRespuesta({ recibo: RECIBO }, ev(RESPUESTA_OK, 1, 1));
  assert.equal(r.efecto, 'IGNORAR');
  igual(r.guardado, { recibo: RECIBO });
}

function verificarPrioridad(X) {
  const cerrado = disp({ acepta_pedidos: false });
  assert.equal(X.pantalla({ recibo: RECIBO }, cerrado, false, false), 'RECIBO');
  assert.equal(X.pantalla({ recibo: RECIBO }, null, false, true), 'RECIBO');
  assert.equal(X.pantalla({ pendiente: PENDIENTE }, cerrado, false, false), 'PENDIENTE');
  assert.equal(X.pantalla({ pendiente: PENDIENTE }, null, false, true), 'PENDIENTE');
  assert.equal(X.pantalla({}, cerrado, false, false), 'CERRADO');
  assert.equal(X.pantalla({}, null, false, true), 'FALLO');
  assert.equal(X.pantalla({}, null, true, false), 'CARGANDO');
  assert.equal(X.pantalla({}, DISP, false, false), 'CON_STOCK');
  assert.equal(X.vistaPrincipal({ recibo: RECIBO }), 'RECIBO');
  assert.equal(X.vistaPrincipal({ pendiente: PENDIENTE }), 'PENDIENTE');
  assert.equal(X.vistaPrincipal({}), 'DISPONIBILIDAD');
  assert.equal(X.vistaPrincipal(null), 'DISPONIBILIDAD');
}

// --------------------------------------------------------------------------
// F1 — clave
// --------------------------------------------------------------------------

test('F1 generarClave: 32 hex con getRandomValues; null sin crypto', () => {
  verificarClave(I);
  const real = I.generarClave(webcrypto);
  assert.match(real, /^[0-9a-f]{32}$/);
  assert.match(real, /^[A-Za-z0-9][A-Za-z0-9-]{15,63}$/, 'formato del servidor (§5)');
  assert.ok(!real.startsWith('-') && !real.startsWith('VR-'));
  assert.notEqual(I.generarClave(webcrypto), real, 'dos claves seguidas son distintas');
});

// --------------------------------------------------------------------------
// F2 — WhatsApp y teléfono
// --------------------------------------------------------------------------

test('F2 numeroWhatsapp: formatos válidos e inválidos', () => {
  const validos = [
    ['3001234567', '573001234567'],
    ['300 123 4567', '573001234567'],
    ['(300) 123-4567', '573001234567'],
    ['+57 300 123 4567', '573001234567'],
    ['57 300 123 4567', '573001234567'],
    ['573001234567', '573001234567'],
    ['571234567890', '571234567890'],
  ];
  for (const [entrada, salida] of validos) assert.equal(I.numeroWhatsapp(entrada), salida, entrada);
  const invalidos = [
    '', '   ', '6011234567', '30012345', '30012345678', '5730012345678', '583001234567',
    '300.123.4567', '300123456a', null, undefined, 3001234567, true,
  ];
  for (const entrada of invalidos) assert.equal(I.numeroWhatsapp(entrada), null, String(entrada));
});

test('F2 normalizarTelefono: misma limpieza que el servidor y 10 dígitos que empiezan por 3', () => {
  const validos = [
    ['3001234567', '3001234567'],
    [' 300 123 4567 ', '3001234567'],
    ['300-123-4567', '3001234567'],
    ['(300) 1234567', '3001234567'],
    ['+57 300 123 4567', '3001234567'],
    ['+573001234567', '3001234567'],
    ['57 3001234567', '3001234567'],
    ['573001234567', '3001234567'],
  ];
  for (const [entrada, salida] of validos) assert.equal(I.normalizarTelefono(entrada), salida, entrada);
  const invalidos = [
    '6011234567', '300123456', '30012345678', '+573', '+1 300 123 4567', '+58 300 123 4567',
    '300 123 456a', '', null, undefined, 3001234567,
  ];
  for (const entrada of invalidos) assert.equal(I.normalizarTelefono(entrada), null, String(entrada));
});

test('F2 enlaceWhatsapp y textoWhatsapp: solo wa.me, sin datos personales', () => {
  assert.equal(I.enlaceWhatsapp('573001234567', 'Hola P-0001'), 'https://wa.me/573001234567?text=Hola%20P-0001');
  assert.equal(I.enlaceWhatsapp('573001234567', 'mañana'), 'https://wa.me/573001234567?text=ma%C3%B1ana');
  for (const malo of [null, '', '3001234567', '57300123456a', 573001234567]) {
    assert.equal(I.enlaceWhatsapp(malo, 'x'), null, String(malo));
  }
  assert.equal(
    I.textoWhatsapp(RECIBO, '', T_21_05),
    'Hola \u{1F44B}\nAcabo de hacer el pedido P-0007 (2 vasos (1 con pasas) · $10.000).\nAquí te envío la foto del comprobante de pago \u{1F4F8}\u{1F64F}'
  );
  // Fail-closed: sin ahoraMs (o con NaN) un NUEVO no pide comprobante.
  const vencidoSinHora = 'Hola \u{1F44B}\nHice el pedido P-0007 (2 vasos (1 con pasas)), pero el plazo de reserva venció.\n¿Todavía hay vasos disponibles antes de pagar?';
  assert.equal(I.textoWhatsapp(RECIBO), vencidoSinHora);
  assert.equal(I.textoWhatsapp(RECIBO, '', NaN), vencidoSinHora);
  assert.equal(I.textoWhatsapp(null), 'Hola \u{1F44B}\nQuiero saber cuándo habrá arroz con leche.');
  const conPersonales = recibo({ cliente_nombre: 'Ana Pérez', telefono: '3009998877', apto_torre: 'Torre 2 apto 301' });
  const texto = I.textoWhatsapp(conPersonales, '', T_21_05);
  assert.ok(!texto.includes('Ana') && !texto.includes('3009998877') && !texto.includes('Torre'), texto);
  // Texto no vacío pero inválido: sin botón (numeroWhatsapp null) y el bloque sigue "visible"
  // para mostrar "Búscanos para confirmar".
  const d = disp({ whatsapp_contacto: 'llámanos' });
  assert.equal(I.bloquesVisibles(d).whatsapp_contacto, true);
  assert.equal(I.numeroWhatsapp(d.whatsapp_contacto), null);
  assert.equal(I.TEXTOS.buscanos, 'Búscanos para confirmar');
});

// --------------------------------------------------------------------------
// F3 — validar, aviso de stock y "Pedir solo N"
// --------------------------------------------------------------------------

test('F3 validar: trim antes de medir y un error por campo', () => {
  const errores = (d, dispo, flags) => claves(I.validar(d, dispo === undefined ? DISP : dispo, flags).errores);
  igual(I.validar(DATOS, DISP), { ok: true, errores: {}, excedeStock: false, pedirSolo: null });

  // Nombre: 2 a 60 tras trim.
  igual(errores(datos({ cliente_nombre: '  Ana  ' })), []);
  igual(errores(datos({ cliente_nombre: ' A ' })), ['cliente_nombre']);
  igual(errores(datos({ cliente_nombre: ' ' + 'a'.repeat(60) + ' ' })), []);
  igual(errores(datos({ cliente_nombre: 'a'.repeat(61) })), ['cliente_nombre']);
  igual(errores(datos({ cliente_nombre: '      ' })), ['cliente_nombre']);
  assert.equal(I.validar(datos({ cliente_nombre: 'A' }), DISP).errores.cliente_nombre, 'Escribe tu nombre (de 2 a 60 caracteres).');

  // Teléfono.
  igual(errores(datos({ telefono: '+57 300 123 4567' })), []);
  igual(errores(datos({ telefono: '6011234567' })), ['telefono']);

  // APARTAMENTO: 1 a 30 tras trim.
  igual(errores(datos({ entrega_tipo: 'APARTAMENTO', apto_torre: '   ' })), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'APARTAMENTO', apto_torre: ' Torre 2 apto 301 ' })), []);
  igual(errores(datos({ entrega_tipo: 'APARTAMENTO', apto_torre: 'x'.repeat(31) })), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'APARTAMENTO', apto_torre: ' ' + 'x'.repeat(30) + ' ' })), []);

  // PUNTO_ENCUENTRO: exactamente uno de la lista; lista vacía rechaza la entrega.
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: ' Portería ' }), DISP, FLAGS_ON), []);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha' }), DISP, FLAGS_ON), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '' }), DISP, FLAGS_ON), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería' }), disp({ puntos_encuentro: [] }), FLAGS_ON), ['entrega_tipo']);
  igual(errores(datos({ entrega_tipo: 'DOMICILIO' })), ['entrega_tipo']);

  // Pasas: inactivas se ignoran; activas, de 0 a cantidad.
  igual(errores(datos({ cantidad_con_pasas: 2 }), disp({ pasas_activas: false })), []);
  igual(errores(datos({ cantidad_con_pasas: 3 })), ['cantidad_con_pasas']);
  igual(errores(datos({ cantidad_con_pasas: -1 })), ['cantidad_con_pasas']);
  igual(errores(datos({ cantidad_con_pasas: 0.5 })), ['cantidad_con_pasas']);

  // Cantidad: entero de 1 a max_vasos_por_pedido (4 si no es válido).
  for (const c of [0, 5, 1.5, '2', NaN]) igual(errores(datos({ cantidad: c, cantidad_con_pasas: 0 })), ['cantidad'], 'cantidad ' + String(c));
  igual(errores(datos({ cantidad: 3, cantidad_con_pasas: 0 }), disp({ max_vasos_por_pedido: 2 })), ['cantidad']);
  igual(errores(datos({ cantidad: 4, cantidad_con_pasas: 0 }), disp({ max_vasos_por_pedido: '6' })), []);
  igual(errores(datos({ cantidad: 5, cantidad_con_pasas: 0 }), disp({ max_vasos_por_pedido: '6' })), ['cantidad']);

  // Pago: LLAVE solo con llave_pago no vacía.
  igual(errores(datos({ metodo_previsto: 'LLAVE' })), []);
  igual(errores(datos({ metodo_previsto: 'LLAVE' }), disp({ llave_pago: '   ' })), ['metodo_previsto']);
  igual(errores(datos({ metodo_previsto: 'BITCOIN' })), ['metodo_previsto']);

  // Nota: opcional, máximo 200 tras trim.
  igual(errores(datos({ nota_cliente: 'n'.repeat(201) })), ['nota_cliente']);
  igual(errores(datos({ nota_cliente: '  ' + 'n'.repeat(200) + '  ' })), []);
  igual(errores(datos({ nota_cliente: true })), ['nota_cliente']);
  igual(errores(datos({ nota_cliente: undefined })), []);

  // Cerrado o sin disponibilidad: no se puede enviar.
  igual(I.validar(DATOS, disp({ acepta_pedidos: false })), {
    ok: false, errores: { general: 'Por ahora no estamos recibiendo pedidos' }, excedeStock: false, pedirSolo: null,
  });
  igual(I.validar(DATOS, null), {
    ok: false, errores: { general: 'Espera a que cargue la información.' }, excedeStock: false, pedirSolo: null,
  });
});

test('F3 cantidad > stock_disponible > 0: avisa, ofrece "Pedir solo N" y no invalida', () => {
  igual(I.validar(datos({ cantidad: 3 }), disp({ stock_disponible: 2 })), {
    ok: true, errores: {}, excedeStock: true, pedirSolo: 2,
  });
  igual(I.validar(datos({ cantidad: 3 }), disp({ stock_disponible: 0 })), {
    ok: true, errores: {}, excedeStock: false, pedirSolo: null,
  });

  let vf = I.vistaFormulario(datos({ cantidad: 3 }), disp({ stock_disponible: 2 }), false, false, {});
  assert.equal(vf.textoBoton, 'Anotarme en lista de espera');
  assert.equal(vf.avisoStock, 'Quedan 2 vasos disponibles. Si pides 3, TODO el pedido quedaría en lista de espera.');
  assert.equal(vf.pedirSolo, 2);
  assert.equal(vf.habilitarEnvio, true);
  assert.equal(vf.total, '$15.000');

  vf = I.vistaFormulario(datos({ cantidad: 2 }), disp({ stock_disponible: 1 }), false, false, {});
  assert.equal(vf.avisoStock, 'Queda 1 vaso disponible. Si pides 2, TODO el pedido quedaría en lista de espera.');
  assert.equal(vf.pedirSolo, 1);

  vf = I.vistaFormulario(DATOS, disp({ stock_disponible: 0 }), false, false, {});
  assert.equal(vf.textoBoton, 'Anotarme en lista de espera');
  assert.equal(vf.avisoStock, 'No hay vasos disponibles ahora. No se aparta vaso ni se paga todavía.');
  assert.equal(vf.pedirSolo, null);
  assert.equal(vf.habilitarEnvio, true);
  assert.equal(vf.mostrar, true);

  vf = I.vistaFormulario(DATOS, DISP, false, false, {});
  assert.equal(vf.textoBoton, 'Enviar pedido');
  assert.equal(vf.avisoStock, '');
  assert.equal(vf.pedirSolo, null);
  assert.equal(vf.total, '$10.000');

  // "Pedir solo 2" ajusta la cantidad y limita las pasas.
  igual(I.fijarCantidad(datos({ cantidad: 3, cantidad_con_pasas: 3 }), 2), datos({ cantidad: 2, cantidad_con_pasas: 2 }));
  igual(I.fijarCantidad(datos({ cantidad: 3, cantidad_con_pasas: 1 }), 2), datos({ cantidad: 2, cantidad_con_pasas: 1 }));
});

test('F3 botones - y +: entre 1 y el máximo; pasas entre 0 y la cantidad', () => {
  const cant = (d, campo, paso, dispo) => {
    const r = I.cambiarCantidad(d, campo, paso, dispo || DISP);
    return [r.cantidad, r.cantidad_con_pasas];
  };
  igual(cant(datos({ cantidad: 4, cantidad_con_pasas: 0 }), 'cantidad', 1), [4, 0]);
  igual(cant(datos({ cantidad: 1, cantidad_con_pasas: 0 }), 'cantidad', -1), [1, 0]);
  igual(cant(datos({ cantidad: 2, cantidad_con_pasas: 2 }), 'cantidad', -1), [1, 1]);
  igual(cant(datos({ cantidad: 2, cantidad_con_pasas: 2 }), 'cantidad_con_pasas', 1), [2, 2]);
  igual(cant(datos({ cantidad: 2, cantidad_con_pasas: 0 }), 'cantidad_con_pasas', -1), [2, 0]);
  igual(cant(datos({ cantidad: 2, cantidad_con_pasas: 0 }), 'cantidad', 1, disp({ max_vasos_por_pedido: 2 })), [2, 0]);
  const vf = I.vistaFormulario(datos({ cantidad: 4, cantidad_con_pasas: 0 }), DISP, false, false, {});
  assert.equal(vf.puedeMasVasos, false);
  assert.equal(vf.puedeMenosVasos, true);
  assert.equal(vf.puedeMenosPasas, false);
  assert.equal(vf.puedeMasPasas, true);
});

// --------------------------------------------------------------------------
// F4 — payload
// --------------------------------------------------------------------------

test('F4 armarPayload: exactamente los 10 campos de §5, números y sin total', () => {
  const p = I.armarPayload(datos({
    cliente_nombre: '  Ana María ',
    telefono: '+57 300 123 4567',
    entrega_tipo: 'APARTAMENTO',
    apto_torre: ' Torre 2 apto 301 ',
    cantidad: 2,
    cantidad_con_pasas: 1,
    metodo_previsto: 'LLAVE',
    nota_cliente: '  sin canela  ',
    campo_extra: '',
  }), DISP, CLAVE);
  igual(p, {
    website_trap: '',
    idempotency_key: CLAVE,
    cliente_nombre: 'Ana María',
    telefono: '3001234567',
    entrega_tipo: 'APARTAMENTO',
    apto_torre: 'Torre 2 apto 301',
    cantidad: 2,
    cantidad_con_pasas: 1,
    metodo_previsto: 'LLAVE',
    nota_cliente: 'sin canela',
  });
  assert.equal(Object.keys(p).length, 10);
  assert.equal(typeof p.cantidad, 'number');
  assert.equal(typeof p.cantidad_con_pasas, 'number');
  assert.ok(!Object.keys(p).some((k) => /total|precio/i.test(k)), 'el cliente nunca envía total ni precio');

  // RECOGER manda apto_torre vacío; pasas inactivas mandan 0; la trampa va tal cual.
  const q = I.armarPayload(datos({ apto_torre: 'Torre 9', cantidad_con_pasas: 2, campo_extra: ' soy-un-bot ' }), disp({ pasas_activas: false }), CLAVE);
  assert.equal(q.apto_torre, '');
  assert.equal(q.cantidad_con_pasas, 0);
  assert.equal(q.website_trap, ' soy-un-bot ');
  assert.equal(I.armarPayload(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: ' Portería ' }), DISP, CLAVE).apto_torre, 'Portería');
});

// --------------------------------------------------------------------------
// F5 — calcularVence
// --------------------------------------------------------------------------

test('F5 calcularVence: null, ISO inválido, número, ttlMin raros y reintento', () => {
  verificarCalcularVence(I);
  // Reintento: el recibo usa el guardado_en del primer envío, no el del reintento.
  const g = { pendiente: { payload: PAYLOAD, guardado_en: T_20_10 } };
  const r = I.aplicarRespuesta(g, {
    respuesta: Object.assign({}, RESPUESTA_OK, { reservado_hasta: '2026-12-30T20:45:00.000Z' }),
    clave: CLAVE, intento: 2, intentoVigente: 2, ttlMin: 30,
  });
  assert.equal(r.guardado.recibo.guardado_en, T_20_10);
  assert.equal(r.guardado.recibo.vence_local, T_20_40);
  // EN_ESPERA sin reservado_hasta: vence_local null.
  const e = I.aplicarRespuesta(g, {
    respuesta: Object.assign({}, RESPUESTA_OK, { estado_pedido: 'EN_ESPERA', reservado_hasta: null }),
    clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30,
  });
  assert.equal(e.guardado.recibo.vence_local, null);
  assert.equal(e.guardado.recibo.reservado_hasta, null);
});

// --------------------------------------------------------------------------
// F6 — vistaRecibo y mensajes
// --------------------------------------------------------------------------

test('F6 vistaRecibo: cada fila; ahora == vence cuenta como vencido', () => {
  verificarVistaRecibo(I);
});

test('F6 mensajesRecibo: textos de cada fila', () => {
  const V = T_20_40;
  igual(I.mensajesRecibo('CANCELADO', 'LLAVE', V), ['Pedido cancelado. No pagues.']);
  igual(I.mensajesRecibo('ENTREGADO', 'LLAVE', V), ['Pedido ya entregado.']);
  igual(I.mensajesRecibo('CONFIRMADO', 'EFECTIVO', V), ['Pedido confirmado.']);
  igual(I.mensajesRecibo('EN_ESPERA', 'LLAVE', null), ['Estás en lista de espera. No pagues todavía.']);
  igual(I.mensajesRecibo('NUEVO_VENCIDO', 'LLAVE', null), [
    'La reserva venció o no tiene hora límite; escríbenos antes de pagar',
    'Si ya pagaste, no transfieras otra vez; envíanos el comprobante.',
  ]);
  igual(I.mensajesRecibo('NUEVO_VENCIDO', 'EFECTIVO', null), [
    'La reserva venció o no tiene hora límite; escríbenos antes de pagar',
  ]);
  igual(I.mensajesRecibo('NUEVO_VENCIDO', 'LLAVE', V), [
    'La reserva venció; escríbenos antes de pagar',
    'Si ya pagaste, no transfieras otra vez; envíanos el comprobante.',
  ]);
  igual(I.mensajesRecibo('NUEVO_VENCIDO', 'EFECTIVO', V), ['La reserva venció; escríbenos antes de pagar']);
  const llave = I.mensajesRecibo('NUEVO_LLAVE', 'LLAVE', V);
  assert.equal(llave.length, 2);
  assert.match(normal(llave[0]), /^Paga antes de las 3:40 p\. ?m\.$/);
  assert.equal(llave[1], 'Envía el comprobante por WhatsApp. Si ya pagaste, no transfieras otra vez');
  const efectivo = I.mensajesRecibo('NUEVO_EFECTIVO', 'EFECTIVO', V);
  assert.equal(efectivo.length, 1);
  assert.match(normal(efectivo[0]), /^Confirma por WhatsApp antes de las 3:40 p\. ?m\.$/);
  igual(I.mensajesRecibo('DESCONOCIDO', 'LLAVE', V), ['Escríbenos para confirmar tu pedido.']);

  igual(['CANCELADO', 'NUEVO_VENCIDO', 'CONFIRMADO', 'ENTREGADO', 'EN_ESPERA', 'NUEVO_LLAVE', 'NUEVO_EFECTIVO', 'DESCONOCIDO'].map(I.tonoRecibo),
    ['error', 'error', 'exito', 'exito', 'aviso', 'aviso', 'aviso', 'aviso']);
});

test('F6 NUEVO_LLAVE: llave, "Pídenos los datos", cargando o fallo', () => {
  assert.equal(I.bloqueLlave('NUEVO_LLAVE', DISP, false, false), 'LLAVE');
  assert.equal(I.bloqueLlave('NUEVO_LLAVE', disp({ llave_pago: '   ' }), false, false), 'PEDIR_DATOS');
  assert.equal(I.bloqueLlave('NUEVO_LLAVE', null, true, false), 'CARGANDO');
  assert.equal(I.bloqueLlave('NUEVO_LLAVE', null, false, true), 'FALLO');
  assert.equal(I.bloqueLlave('NUEVO_LLAVE', null, true, true), 'CARGANDO');
  for (const tipo of ['NUEVO_VENCIDO', 'NUEVO_EFECTIVO', 'EN_ESPERA', 'CANCELADO']) {
    assert.equal(I.bloqueLlave(tipo, DISP, false, false), 'OCULTO', tipo);
  }
  assert.equal(I.TEXTOS.pedirDatos, 'Pídenos los datos por WhatsApp');
  assert.equal(I.TEXTOS.cargandoPago, 'Cargando datos de pago');
});

test('F6 reloj adelantado: primer envío y reintento', () => {
  // Primer envío: el celular va 1 h adelantado. El servidor reservó hasta 20:30Z,
  // el celular guardó a las 21:00Z (su hora). vence_local = 21:30Z.
  const g = { pendiente: { payload: PAYLOAD, guardado_en: T_21_00 } };
  const primero = I.aplicarRespuesta(g, {
    respuesta: Object.assign({}, RESPUESTA_OK, { reservado_hasta: '2026-12-30T20:30:00.000Z' }),
    clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30,
  });
  const r1 = primero.guardado.recibo;
  assert.equal(r1.vence_local, T_21_30);
  igual(I.vistaRecibo(r1, r1.metodo_previsto, T_21_05, r1.vence_local), { tipo: 'NUEVO_LLAVE', mostrarLlave: true });
  igual(I.vistaRecibo(r1, r1.metodo_previsto, T_21_30, r1.vence_local), { tipo: 'NUEVO_VENCIDO', mostrarLlave: false });

  // Reintento: el primer intento venció por tiempo y el segundo entró más tarde
  // (servidor reservó hasta 20:40Z). Manda el guardado_en del primer envío.
  const segundo = I.aplicarRespuesta(g, {
    respuesta: RESPUESTA_OK, clave: CLAVE, intento: 2, intentoVigente: 2, ttlMin: 30,
  });
  const r2 = segundo.guardado.recibo;
  assert.equal(r2.guardado_en, T_21_00);
  assert.equal(r2.vence_local, T_21_30);
  igual(I.vistaRecibo(r2, r2.metodo_previsto, T_21_29, r2.vence_local), { tipo: 'NUEVO_LLAVE', mostrarLlave: true });
  igual(I.vistaRecibo(r2, r2.metodo_previsto, T_21_30, r2.vence_local), { tipo: 'NUEVO_VENCIDO', mostrarLlave: false });
});

// --------------------------------------------------------------------------
// F7 — bloques visibles, CERRADO, ajustes y revisión estática
// --------------------------------------------------------------------------

test('F7 bloquesVisibles: textos de solo espacios ocultan su bloque', () => {
  igual(I.bloquesVisibles(DISP), {
    llave_pago: true, titular_llave: true, whatsapp_contacto: true, proxima_tanda_texto: true,
    msg_aviso_datos: true, nombre_venta: true, producto_nombre: true,
  });
  const vacios = disp({
    llave_pago: '   ', titular_llave: '', whatsapp_contacto: ' ', proxima_tanda_texto: '\t',
    msg_aviso_datos: '  ', nombre_venta: '   ', producto_nombre: '   ',
  });
  igual(I.bloquesVisibles(vacios), {
    llave_pago: false, titular_llave: false, whatsapp_contacto: false, proxima_tanda_texto: false,
    msg_aviso_datos: false, nombre_venta: false, producto_nombre: false,
  });
  igual(I.bloquesVisibles(null), {
    llave_pago: false, titular_llave: false, whatsapp_contacto: false, proxima_tanda_texto: false,
    msg_aviso_datos: false, nombre_venta: false, producto_nombre: false,
  });
  igual(I.encabezado(DISP, false, false), {
    titulo: 'Arroz con leche de Ana', subtitulo: 'Vaso de 12 oz', precio: '$5.000 c/u', invitacion: 'Ordena aquí en menos de 1 minuto.',
  });
  igual(I.encabezado(disp({ nombre_venta: '   ', producto_nombre: '  Arroz  ', capacidad_oz: null }), false, false), {
    titulo: '', subtitulo: '', precio: '$5.000 c/u', invitacion: 'Ordena aquí en menos de 1 minuto.',
  });
  assert.equal(I.encabezado(disp({ capacidad_oz: '12' }), false, false).subtitulo, '');
  assert.equal(I.encabezado(disp({ producto_nombre: '   ' }), false, false).subtitulo, '', 'sin producto_nombre no hay subtítulo');
  igual(I.encabezado(null, true, false), { titulo: '', subtitulo: '', precio: '', invitacion: '' });
  assert.equal(I.vistaFormulario(DATOS, disp({ msg_aviso_datos: '   ' }), false, false, {}).avisoDatos, '');
  assert.equal(I.vistaFormulario(DATOS, DISP, false, false, {}).avisoDatos, 'Usamos tus datos solo para este pedido.');
  assert.equal(I.vistaFormulario(DATOS, disp({ llave_pago: '  ' }), false, false, {}).mostrarOpcionLlave, false);
  assert.equal(I.vistaFormulario(DATOS, disp({ puntos_encuentro: [] }), false, false, {}).mostrarOpcionPunto, false);
});

test('F7 CERRADO aunque haya stock; sin precio ni total; conserva lo escrito', () => {
  const cerradoConStock = disp({ acepta_pedidos: false, stock_disponible: 5 });
  assert.equal(I.estadoDisponibilidad(cerradoConStock, false, false), 'CERRADO');
  for (const precio of [0, -1, '5000', NaN, null]) {
    assert.equal(I.estadoDisponibilidad(disp({ precio_cop: precio }), false, false), 'CERRADO', 'precio ' + String(precio));
  }
  for (const stock of [0, -2, '3', null]) {
    assert.equal(I.estadoDisponibilidad(disp({ stock_disponible: stock }), false, false), 'SIN_STOCK', 'stock ' + String(stock));
  }
  assert.equal(I.estadoDisponibilidad(disp({ stock_disponible: 1 }), false, false), 'CON_STOCK');
  assert.equal(I.estadoDisponibilidad(null, true, false), 'CARGANDO');
  assert.equal(I.estadoDisponibilidad(null, false, true), 'FALLO');
  assert.equal(I.estadoDisponibilidad(null, true, true), 'CARGANDO');
  assert.equal(I.estadoDisponibilidad(null, false, false), 'CARGANDO');
  assert.equal(I.estadoDisponibilidad(DISP, true, true), 'CON_STOCK');
  assert.equal(I.estadoDisponibilidad(cerradoConStock, true, true), 'CERRADO');
  for (const malo of [{}, { acepta_pedidos: 'TRUE' }, [], 'x']) {
    assert.equal(I.estadoDisponibilidad(malo, false, false), 'FALLO', JSON.stringify(malo));
  }

  assert.equal(I.encabezado(cerradoConStock, false, false).precio, '');
  let vf = I.vistaFormulario(I.datosIniciales(), cerradoConStock, false, false, {});
  assert.equal(vf.mostrar, false, 'sin datos escritos se oculta el formulario');
  assert.equal(vf.habilitarEnvio, false);
  assert.equal(vf.total, '');
  vf = I.vistaFormulario(datos({ cliente_nombre: 'Ana' }), cerradoConStock, false, false, {});
  assert.equal(vf.mostrar, true, 'con datos escritos se conservan visibles');
  assert.equal(vf.mostrarEnviar, true);
  assert.equal(vf.habilitarEnvio, false, 'envío deshabilitado');
  assert.equal(vf.total, '');
  assert.equal(I.hayDatos(I.datosIniciales()), false);
  assert.equal(I.hayDatos(datos({ cliente_nombre: '', telefono: '', cantidad: 1, cantidad_con_pasas: 0 })), false);
  assert.equal(I.hayDatos(datos({ cliente_nombre: '', telefono: '3', cantidad: 1, cantidad_con_pasas: 0 })), true);
});

test('F7 ajustarFormulario: ajusta y avisa sin borrar lo escrito', () => {
  const base = { cliente_nombre: 'Ana', telefono: '3001234567', nota_cliente: 'sin canela', campo_extra: '' };
  const d = (cambios) => Object.assign({}, DATOS, base, cambios);

  let r = I.ajustarFormulario(d({ cantidad_con_pasas: 1 }), disp({ pasas_activas: false }));
  igual(r.datos, d({ cantidad_con_pasas: 0 }));
  igual(r.ajustes, ['Las pasas no están disponibles ahora: tu pedido queda sin pasas.']);

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería' }), disp({ puntos_encuentro: [] }), FLAGS_ON);
  igual(r.datos, d({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  igual(r.ajustes, ['El punto de encuentro ya no está disponible: cambiamos la entrega a recoger.']);

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha' }), DISP, FLAGS_ON);
  igual(r.datos, d({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  assert.equal(r.ajustes.length, 1);

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '' }), DISP, FLAGS_ON);
  igual(r.datos, d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '' }));
  igual(r.ajustes, []);

  r = I.ajustarFormulario(d({ metodo_previsto: 'LLAVE' }), disp({ llave_pago: '  ' }));
  igual(r.datos, d({ metodo_previsto: 'EFECTIVO' }));
  igual(r.ajustes, ['El pago con llave no está disponible ahora: cambiamos a efectivo.']);

  r = I.ajustarFormulario(d({ cantidad: 4, cantidad_con_pasas: 3 }), disp({ max_vasos_por_pedido: 2 }));
  igual(r.datos, d({ cantidad: 2, cantidad_con_pasas: 2 }));
  igual(r.ajustes, [
    'El máximo por pedido es 2 vasos: ajustamos la cantidad.',
    'Ajustamos los vasos con pasas a 2.',
  ]);

  r = I.ajustarFormulario(d({}), DISP);
  igual(r.datos, d({}));
  igual(r.ajustes, []);

  r = I.ajustarFormulario(d({ metodo_previsto: 'LLAVE' }), null);
  igual(r.datos, d({ metodo_previsto: 'LLAVE' }));
  igual(r.ajustes, []);
});

test('F7 estática: index.html sin construcciones prohibidas ni URLs externas', () => {
  const prohibidos = [
    [/innerHTML/, 'innerHTML'],
    [/outerHTML/, 'outerHTML'],
    [/insertAdjacentHTML/, 'insertAdjacentHTML'],
    [/document\s*\.\s*write/, 'document.write'],
    [/\beval\s*\(/, 'eval'],
    [/\bnew\s+Function\b/, 'new Function'],
    [/\bFunction\s*\(/, 'Function('],
    [/\bfetch\s*\(/, 'fetch'],
    [/XMLHttpRequest/, 'XMLHttpRequest'],
    [/Math\s*\.\s*random/, 'Math.random'],
    [/`/, 'comillas invertidas'],
    [/<\?/, 'scriptlet de plantilla'],
    [/<base\b/i, '<base'],
    [/<iframe\b/i, '<iframe'],
    [/<link\b/i, '<link'],
    [/@import/i, '@import'],
    [/url\s*\(/i, 'url('],
    [/<img\b/i, '<img'],
    [/<script\b[^>]*\bsrc\s*=/i, '<script src>'],
    [/http:\/\//i, 'http://'],
  ];
  for (const [re, nombre] of prohibidos) assert.ok(!re.test(HTML), 'index.html contiene ' + nombre);
  const urls = HTML.match(/https?:\/\/[^\s'"<>)]*/g) || [];
  assert.ok(urls.length >= 1, 'debe existir el enlace de WhatsApp');
  for (const u of urls) assert.equal(u, 'https://wa.me/', 'URL no permitida: ' + u);

  assert.equal(SCRIPTS.length, 2, 'dos scripts: logica y DOM');
  assert.equal(SCRIPTS[0].atributos, 'id="logica"');
  assert.equal(SCRIPTS[1].atributos, '');
  for (const palabra of ['window', 'document', 'google', 'localStorage', 'navigator', 'setTimeout', 'setInterval']) {
    assert.ok(!new RegExp('\\b' + palabra + '\\b').test(LOGICA), 'el script logica menciona ' + palabra);
  }
  assert.ok(!/Date\s*\.\s*now/.test(LOGICA), 'logica no usa Date.now()');
  assert.ok(!/new\s+Date\s*\(\s*\)/.test(LOGICA), 'logica no usa new Date() sin argumentos');
  assert.match(LOGICA, /const Interfaz\b/);

  const funciones = [
    'generarClave', 'numeroWhatsapp', 'validar', 'armarPayload', 'ajustarFormulario', 'estadoDisponibilidad',
    'vistaPrincipal', 'bloquesVisibles', 'clasificarRespuesta', 'aplicarRespuesta', 'depurar', 'calcularVence',
    'vistaRecibo', 'mensajesRecibo', 'formatearHora', 'formatearCOP', 'textoWhatsapp', 'enlaceWhatsapp',
  ];
  for (const f of funciones) assert.equal(typeof I[f], 'function', 'Interfaz.' + f);
});

test('F7 estática: formulario, trampa, campos y paleta', () => {
  assert.match(HTML, /<form\b[^>]*\bnovalidate\b/);
  assert.match(DOM, /ev\.preventDefault\(\)/);

  const trampa = /<input\b[^>]*name="campo_extra"[^>]*>/.exec(HTML);
  assert.ok(trampa, 'existe la trampa');
  for (const attr of ['autocomplete="off"', 'data-lpignore="true"', 'tabindex="-1"', 'aria-hidden="true"']) {
    assert.ok(trampa[0].includes(attr), 'trampa con ' + attr);
  }
  assert.ok(!/placeholder/i.test(trampa[0]), 'trampa sin placeholder');
  assert.ok(!/\bid=/.test(trampa[0]), 'trampa sin id (ninguna label la apunta)');
  assert.match(HTML, /\.trampa \{ position: absolute; left: -10000px;/);

  const nombre = /<input\b[^>]*id="nombre"[^>]*>/.exec(HTML)[0];
  assert.ok(nombre.includes('autocomplete="name"'));
  const telefono = /<input\b[^>]*id="telefono"[^>]*>/.exec(HTML)[0];
  for (const attr of ['type="tel"', 'inputmode="tel"', 'autocomplete="tel-national"']) assert.ok(telefono.includes(attr), attr);
  assert.match(HTML, /<label for="nombre">/);
  assert.match(HTML, /<label for="telefono">/);
  assert.match(HTML, /<option value="">Elige un punto<\/option>/);
  assert.match(HTML, /<!-- Foto del producto: va aquí solo cuando exista una foto real/);

  const estilo = /<style>([\s\S]*?)<\/style>/.exec(HTML)[1];
  const paleta = ['#FBF6EE', '#FFFFFF', '#2E1F17', '#6B5548', '#A4461F', '#83360F', '#D9C7B4',
    '#FFF0CC', '#5C3D00', '#FDECEC', '#9B1C1C', '#E8F1E9', '#2F5D3A'];
  const colores = estilo.match(/#[0-9A-Fa-f]{3,8}\b/g) || [];
  assert.ok(colores.length > 0);
  for (const c of colores) assert.ok(paleta.includes(c.toUpperCase()), 'color fuera de la paleta: ' + c);
  assert.ok(!/\b(rgba?|hsla?)\s*\(/i.test(estilo), 'sin rgb()/hsl()');
  assert.match(estilo, /color-scheme: light/);
  assert.match(estilo, /max-width: 480px/);
  assert.match(estilo, /Georgia/);
  assert.match(estilo, /font-size: 16px;/);
  assert.match(estilo, /min-height: 48px;/);
});

// --------------------------------------------------------------------------
// F8 — clave, intentos, caducidad y persistencia
// --------------------------------------------------------------------------

test('F8 clasificarRespuesta: OK, RECHAZO o FALLO', () => {
  for (const r of [null, undefined, 'x', 5, [], {}, { ok: 'true' }, { ok: 1 }]) {
    assert.equal(I.clasificarRespuesta(r), 'FALLO', JSON.stringify(r));
  }
  assert.equal(I.clasificarRespuesta({ ok: false }), 'RECHAZO');
  assert.equal(I.clasificarRespuesta({ ok: false, mensaje: 'x', pedido_id: null }), 'RECHAZO');
  assert.equal(I.clasificarRespuesta(RESPUESTA_OK), 'OK');
  assert.equal(I.clasificarRespuesta(Object.assign({}, RESPUESTA_OK, { resumen: '' })), 'OK');
  const rotas = [
    { pedido_id: null }, { pedido_id: '' }, { estado_pedido: '  ' }, { estado_pedido: null },
    { total_calculado_cop: 0 }, { total_calculado_cop: '10000' }, { total_calculado_cop: NaN },
    { resumen: null },
  ];
  for (const cambio of rotas) {
    assert.equal(I.clasificarRespuesta(Object.assign({}, RESPUESTA_OK, cambio)), 'FALLO', JSON.stringify(cambio));
  }
  assert.equal(I.mensajeRechazo({ ok: false, mensaje: ' Ya tienes un pedido activo con este teléfono. ' }),
    'Ya tienes un pedido activo con este teléfono.');
  assert.equal(I.mensajeRechazo({ ok: false, mensaje: null }), 'No pudimos registrar tu pedido');
  assert.equal(I.mensajeRechazo(null), 'No pudimos registrar tu pedido');
});

test('F8 aplicarRespuesta: la clave se conserva tras fallo y cambia solo tras ok:false; intentos numerados', () => {
  verificarIntentos(I);
});

test('F8 el recibo tiene 8 campos y ningún dato personal', () => {
  const r = I.aplicarRespuesta({ pendiente: PENDIENTE }, {
    respuesta: Object.assign({}, RESPUESTA_OK, { cliente_nombre: 'Ana Pérez', telefono: '3001234567', apto_torre: 'Torre 2 apto 301' }),
    clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30,
  });
  igual(claves(r.guardado), ['recibo']);
  igual(claves(r.guardado.recibo), CAMPOS_RECIBO);
  const texto = JSON.stringify(r.guardado);
  for (const personal of ['Ana', '3001234567', 'Torre']) assert.ok(!texto.includes(personal), personal);
});

test('F8 depurar: 6 h y 48 h exactas se conservan; 1 ms más se descarta; corruptos fuera', () => {
  igual(I.depurar({ pendiente: PENDIENTE }, SEIS_H_DESPUES), { pendiente: PENDIENTE });
  igual(I.depurar({ pendiente: PENDIENTE }, SEIS_H_DESPUES + 1), {});
  igual(I.depurar({ recibo: RECIBO }, CUARENTA_Y_OCHO_H_DESPUES), { recibo: RECIBO });
  igual(I.depurar({ recibo: RECIBO }, CUARENTA_Y_OCHO_H_DESPUES + 1), {});

  // Nunca ambos.
  igual(I.depurar({ recibo: RECIBO, pendiente: PENDIENTE }, T_21_05), {});

  // Recibo incompleto o con campos de más.
  const sinVence = Object.assign({}, RECIBO);
  delete sinVence.vence_local;
  igual(I.depurar({ recibo: sinVence }, T_21_05), {});
  igual(I.depurar({ recibo: recibo({ vence_local: '1' }) }, T_21_05), {});
  igual(I.depurar({ recibo: recibo({ metodo_previsto: 'OTRO' }) }, T_21_05), {});
  igual(I.depurar({ recibo: recibo({ total_calculado_cop: 0 }) }, T_21_05), {});
  igual(I.depurar({ recibo: recibo({ reservado_hasta: null, vence_local: null, estado_pedido: 'EN_ESPERA' }) }, T_21_05),
    { recibo: recibo({ reservado_hasta: null, vence_local: null, estado_pedido: 'EN_ESPERA' }) });
  igual(I.depurar({ recibo: recibo({ cliente_nombre: 'Ana Pérez' }) }, T_21_05), { recibo: RECIBO });

  // Pendiente incompleto o corrupto.
  const sinTelefono = Object.assign({}, PAYLOAD);
  delete sinTelefono.telefono;
  igual(I.depurar({ pendiente: { payload: sinTelefono, guardado_en: T_21_00 } }, T_21_05), {});
  const pend = (cambios) => ({ pendiente: { payload: payload(cambios), guardado_en: T_21_00 } });
  for (const cambio of [
    { cantidad: 0 }, { cantidad: 1.5 }, { cantidad_con_pasas: 3 }, { cantidad_con_pasas: -1 },
    { idempotency_key: 'VR-1234567890abcdef' }, { idempotency_key: '-123456789012345' }, { idempotency_key: 'abc' },
    { telefono: '300 123 4567' }, { entrega_tipo: 'RECOGER' }, { metodo_previsto: 'OTRO' }, { website_trap: null },
  ]) {
    igual(I.depurar(pend(cambio), T_21_05), {}, JSON.stringify(cambio));
  }
  // Sin tope de vasos: depurar no recibe Config.
  igual(I.depurar(pend({ cantidad: 9 }), T_21_05), pend({ cantidad: 9 }));
  igual(I.depurar({ pendiente: { payload: PAYLOAD, guardado_en: String(T_21_00) } }, T_21_05), {});
  for (const malo of [null, 'x', [], 5]) igual(I.depurar(malo, T_21_05), {});
  igual(I.depurar({ recibo: RECIBO }, NaN), {});
});

test('F8 una sola entrada guardada: pendiente o recibo; lectura tolerante', () => {
  assert.equal(I.serializarGuardado({}), null);
  assert.equal(I.serializarGuardado(null), null);
  const texto = I.serializarGuardado({ recibo: RECIBO, pendiente: PENDIENTE });
  igual(Object.keys(JSON.parse(texto)), ['recibo']);
  igual(I.leerGuardado(I.serializarGuardado({ recibo: RECIBO }), T_21_05), { recibo: RECIBO });
  igual(I.leerGuardado(I.serializarGuardado({ pendiente: PENDIENTE }), T_21_05), { pendiente: PENDIENTE });
  igual(I.leerGuardado('{malo', T_21_05), {});
  igual(I.leerGuardado('', T_21_05), {});
  igual(I.leerGuardado(null, T_21_05), {});
  // El pendiente recuperado vuelve al formulario bloqueado con sus datos.
  igual(I.datosDesdePayload(PAYLOAD), {
    cliente_nombre: 'Ana Pérez', telefono: '3001234567', entrega_tipo: 'APARTAMENTO', apto_torre: 'Torre 2 apto 301',
    cantidad: 2, cantidad_con_pasas: 1, metodo_previsto: 'LLAVE', nota_cliente: '', campo_extra: '',
  });
});

test('F8 estática: localStorage solo dentro de try/catch; la app trabaja con la copia en memoria', () => {
  const lineas = DOM.split('\n').filter((l) => l.includes('localStorage'));
  assert.ok(lineas.length >= 2);
  for (const l of lineas) assert.match(l.trim(), /^try \{.*\} catch \(e\) \{.*\}$/, l.trim());
  assert.match(DOM, /I\.generarClave\(window\.crypto\)/);
  assert.match(DOM, /\.crearPedido\(pendiente\.payload\)/);
  assert.match(DOM, /withFailureHandler/);
  assert.equal(I.LIMITE_ESPERA_MS, 25000);
});

test('F8 las funciones puras no mutan sus argumentos', () => {
  const d = congelar(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha', metodo_previsto: 'LLAVE', cantidad: 4, cantidad_con_pasas: 4 }));
  const dispo = congelar(disp({ pasas_activas: false, llave_pago: '', max_vasos_por_pedido: 2, stock_disponible: 1 }));
  const g = congelar({ pendiente: { payload: payload({}), guardado_en: T_21_00 } });
  const gr = congelar({ recibo: recibo({}) });
  const ev = congelar({ respuesta: Object.assign({}, RESPUESTA_OK), clave: CLAVE, intento: 1, intentoVigente: 2, ttlMin: 30 });
  const evFallo = congelar({ respuesta: null, clave: CLAVE, intento: 2, intentoVigente: 2, ttlMin: 30 });
  const antes = JSON.stringify([d, dispo, g, gr, ev, evFallo]);

  I.validar(d, dispo);
  I.armarPayload(d, dispo, CLAVE);
  I.ajustarFormulario(d, dispo);
  I.estadoDisponibilidad(dispo, false, false);
  I.vistaPrincipal(g);
  I.pantalla(gr, dispo, false, false);
  I.bloquesVisibles(dispo);
  I.encabezado(dispo, false, false);
  I.clasificarRespuesta(ev.respuesta);
  I.aplicarRespuesta(g, ev);
  I.aplicarRespuesta(g, evFallo);
  I.depurar(g, T_21_05);
  I.depurar(gr, T_21_05);
  I.serializarGuardado(gr);
  I.vistaRecibo(gr.recibo, 'LLAVE', T_21_05, gr.recibo.vence_local);
  I.textoWhatsapp(gr.recibo);
  I.vistaFormulario(d, dispo, false, false, g);
  I.vistaFormulario(d, dispo, false, false, {});
  I.cambiarCantidad(d, 'cantidad', 1, dispo);
  I.fijarCantidad(d, 1);
  I.conCampo(d, 'telefono', '300');
  I.datosDesdePayload(g.pendiente.payload);
  I.vistaEnvio(g, congelar({ tipo: 'FALLO' }));

  assert.equal(JSON.stringify([d, dispo, g, gr, ev, evFallo]), antes);
});

// --------------------------------------------------------------------------
// F9 — prioridad de vista
// --------------------------------------------------------------------------

test('F9 un recibo o un pendiente ganan sobre CERRADO y sobre el fallo de disponibilidad', () => {
  verificarPrioridad(I);
  // El formulario no se muestra con recibo; con pendiente se muestra bloqueado.
  const cerrado = disp({ acepta_pedidos: false });
  assert.equal(I.vistaFormulario(DATOS, cerrado, false, false, { recibo: RECIBO }).mostrar, false);
  const vf = I.vistaFormulario(I.datosDesdePayload(payload({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha' })),
    disp({ llave_pago: '', stock_disponible: 0 }), false, false, { pendiente: PENDIENTE });
  assert.equal(vf.mostrar, true);
  assert.equal(vf.bloqueado, true);
  assert.equal(vf.mostrarEnviar, false);
  assert.equal(vf.habilitarEnvio, false);
  assert.equal(vf.pedirSolo, null);
  assert.equal(vf.avisoStock, '');
  assert.equal(vf.puedeMasVasos, false);
  assert.equal(vf.mostrarOpcionLlave, true, 'el pendiente con LLAVE se sigue viendo');
  assert.ok(vf.opcionesPunto.includes('Cancha'), 'el punto del pendiente se sigue viendo');
});

test('F9 bloque de envío: pendiente con "Reintentar envío" y WhatsApp; rechazo con mensaje', () => {
  const fallo = {
    texto: 'Tu pedido puede haber quedado registrado. Reintentar no lo duplica.',
    tono: 'aviso', reintentar: true, whatsapp: true,
  };
  igual(I.vistaEnvio({ pendiente: PENDIENTE }, null), fallo);
  igual(I.vistaEnvio({ pendiente: PENDIENTE }, { tipo: 'FALLO' }), fallo);
  igual(I.vistaEnvio({ pendiente: PENDIENTE }, { tipo: 'ENVIANDO' }), {
    texto: 'Enviando tu pedido…', tono: 'aviso', reintentar: false, whatsapp: false,
  });
  igual(I.vistaEnvio({}, { tipo: 'RECHAZO', texto: 'Sin cupo' }), {
    texto: 'Sin cupo', tono: 'error', reintentar: false, whatsapp: true,
  });
  igual(I.vistaEnvio({}, { tipo: 'RECHAZO', texto: 5 }), {
    texto: 'No pudimos registrar tu pedido', tono: 'error', reintentar: false, whatsapp: true,
  });
  igual(I.vistaEnvio({}, { tipo: 'NAVEGADOR' }), {
    texto: 'Tu navegador no permite enviar el pedido. Escríbenos por WhatsApp', tono: 'error', reintentar: false, whatsapp: true,
  });
  assert.equal(I.vistaEnvio({}, null), null);
  assert.equal(I.vistaEnvio({ recibo: RECIBO }, { tipo: 'RECHAZO', texto: 'x' }), null);
  assert.equal(I.TEXTOS.avisoBorrar, 'Si borras este recibo no podrás volver a verlo. Solo puede haber un pedido web activo por teléfono.');
  assert.equal(I.TEXTOS.guardado, 'Guardado: el estado puede haber cambiado');
});

test('F9 estática: redibuja al llegar disponibilidad, al volver a la página y cada 30 s', () => {
  const inicio = DOM.indexOf('function recibirDisponibilidad');
  const fin = DOM.indexOf('function pedirDisponibilidad');
  assert.ok(inicio >= 0 && fin > inicio);
  assert.match(DOM.slice(inicio, fin), /pintar\(\);/);
  assert.match(DOM, /addEventListener\('visibilitychange'/);
  assert.match(DOM, /addEventListener\('pageshow'/);
  assert.match(DOM, /setInterval\(/);
  assert.equal(I.REFRESCO_RECIBO_MS, 30000);
});

// --------------------------------------------------------------------------
// F10 — hora de Bogotá, COP y copiar
// --------------------------------------------------------------------------

test('F10 formatearHora: America/Bogota, es-CO, 12 h', () => {
  assert.match(normal(I.formatearHora(T_20_00)), /^3:00 p\. ?m\.$/);
  assert.match(normal(I.formatearHora(T_20_40)), /^3:40 p\. ?m\.$/);
  assert.match(normal(I.formatearHora(1798635900000)), /^8:05 a\. ?m\.$/); // 2026-12-30T13:05Z
  assert.match(normal(I.formatearHora(1798691400000)), /^11:30 p\. ?m\.$/); // 2026-12-31T04:30Z
  for (const malo of [NaN, Infinity, String(T_20_00), null, undefined, 8.64e15 + 1]) {
    assert.equal(I.formatearHora(malo), '', String(malo));
  }
  assert.match(LOGICA, /new Intl\.DateTimeFormat\('es-CO'/);
  assert.match(LOGICA, /timeZone: 'America\/Bogota', hour: 'numeric', minute: '2-digit', hour12: true/);
});

test('F10 formatearCOP: pesos sin decimales', () => {
  const casos = [
    [10000, '$10.000'], [5000, '$5.000'], [0, '$0'], [999, '$999'], [1000, '$1.000'],
    [1234567, '$1.234.567'], [12500.6, '$12.501'], [15000, '$15.000'],
  ];
  for (const [n, texto] of casos) assert.equal(I.formatearCOP(n), texto, String(n));
  for (const malo of [NaN, Infinity, '5000', null, undefined]) assert.equal(I.formatearCOP(malo), '', String(malo));
});

test('F10 estática: Copiar usa clipboard, luego textarea con execCommand y luego aviso manual', () => {
  assert.match(DOM, /navigator\.clipboard\.writeText\(llave\)\.then\(/);
  assert.match(DOM, /document\.execCommand\('copy'\)/);
  assert.match(DOM, /I\.TEXTOS\.copiarManual/);
  assert.equal(I.TEXTOS.copiarManual, 'Mantén presionada la llave para copiarla');
});

// --------------------------------------------------------------------------
// F12–F15 — pasas, singular, celular y cerrado
// --------------------------------------------------------------------------

function verificarSingular(X) {
  let vf = X.vistaFormulario(datos({ cantidad: 2, cantidad_con_pasas: 0 }), disp({ stock_disponible: 1 }), false, false, {});
  assert.equal(vf.avisoStock, 'Queda 1 vaso disponible. Si pides 2, TODO el pedido quedaría en lista de espera.');
  vf = X.vistaFormulario(datos({ cantidad: 3, cantidad_con_pasas: 0 }), disp({ stock_disponible: 2 }), false, false, {});
  assert.equal(vf.avisoStock, 'Quedan 2 vasos disponibles. Si pides 3, TODO el pedido quedaría en lista de espera.');
  vf = X.vistaFormulario(datos({ cantidad: 6, cantidad_con_pasas: 0 }), disp({ stock_disponible: 5, max_vasos_por_pedido: 8 }), false, false, {});
  assert.equal(vf.avisoStock, 'Quedan 5 vasos disponibles. Si pides 6, TODO el pedido quedaría en lista de espera.');
}

// [entrada, estado, digitos]
const TABLA_TELEFONO = [
  ['300 000 0001', 'OK', 10],
  ['+57 300 000 0001', 'OK', 10],
  ['(300) 000-0001', 'OK', 10],
  ['573000000001', 'OK', 10],
  ['3000000', 'CORTO', 7],
  ['30000000011', 'LARGO', 11],
  ['6001234567', 'PREFIJO', 10],
  ['+1 300 000 0001', 'EXTRANJERO', 11],
  ['300abc', 'CARACTERES', 3],
  ['', 'VACIO', 0],
  ['5', 'CORTO', 1],
  ['57300123456', 'CORTO', 9],
  ['5712345678', 'PREFIJO', 10],
];

const MSG_TEL = {
  vacio: 'Escribe tu celular de 10 dígitos (empieza por 3).',
  corto7: 'Faltan dígitos: llevas 7 de 10.',
  largo11: 'Sobran dígitos: llevas 11 y deben ser 10.',
  prefijo: 'El celular debe empezar por 3 (ej.: 300 123 4567).',
  extranjero: 'Solo celulares de Colombia (+57).',
  caracteres: 'Usa solo números. Puedes usar espacios, guiones o +57.',
};

function verificarTelefono(X) {
  for (const [entrada, estado, digitos] of TABLA_TELEFONO) {
    igual(X.diagnosticarTelefono(entrada), { estado, digitos }, 'diagnosticarTelefono ' + JSON.stringify(entrada));
  }
  for (const noTexto of [null, undefined, 3001234567, true, {}]) {
    igual(X.diagnosticarTelefono(noTexto), { estado: 'VACIO', digitos: 0 }, String(noTexto));
  }

  // Invariante: OK si y solo si normalizarTelefono (igual que el servidor) lo acepta.
  const entradas = TABLA_TELEFONO.map((f) => f[0]).concat([
    '   ', '+57', '57', '+5', '+', '575', '+575', '300-123-4567', ' +57 (300) 123 4567 ',
    '+57 57 300 123 4567', '57 300 123 4567', '3001234567 ', '300.123.4567', '０３００１２３４５６７',
    '3001234567890', '+58 300 123 4567', null, undefined, 3001234567,
  ]);
  assert.ok(entradas.length >= 15);
  for (const x of entradas) {
    assert.equal(X.diagnosticarTelefono(x).estado === 'OK', X.normalizarTelefono(x) !== null, 'invariante ' + JSON.stringify(x));
  }

  // vistaTelefono: CORTO solo tras salir del campo; LARGO, PREFIJO, EXTRANJERO y CARACTERES siempre.
  assert.equal(X.vistaTelefono('3000000', false), '');
  assert.equal(X.vistaTelefono('3000000'), '');
  assert.equal(X.vistaTelefono('3000000', true), MSG_TEL.corto7);
  for (const tocado of [false, true]) {
    assert.equal(X.vistaTelefono('30000000011', tocado), MSG_TEL.largo11);
    assert.equal(X.vistaTelefono('6001234567', tocado), MSG_TEL.prefijo);
    assert.equal(X.vistaTelefono('+1 300 000 0001', tocado), MSG_TEL.extranjero);
    assert.equal(X.vistaTelefono('300abc', tocado), MSG_TEL.caracteres);
    assert.equal(X.vistaTelefono('', tocado), '');
    assert.equal(X.vistaTelefono('   ', tocado), '');
    assert.equal(X.vistaTelefono('300 000 0001', tocado), '');
  }

  // validar: un mensaje por diagnóstico, incluido VACIO.
  const errorTel = (t) => X.validar(datos({ telefono: t }), DISP).errores.telefono;
  assert.equal(errorTel(''), MSG_TEL.vacio);
  assert.equal(errorTel('   '), MSG_TEL.vacio);
  assert.equal(errorTel(undefined), MSG_TEL.vacio);
  assert.equal(errorTel('3000000'), MSG_TEL.corto7);
  assert.equal(errorTel('30000000011'), MSG_TEL.largo11);
  assert.equal(errorTel('6001234567'), MSG_TEL.prefijo);
  assert.equal(errorTel('+1 300 000 0001'), MSG_TEL.extranjero);
  assert.equal(errorTel('300abc'), MSG_TEL.caracteres);
  assert.equal(errorTel('+57 300 000 0001'), undefined);
}

test('F12 textoPasas: singular y plural, vía vistaFormulario.textoPasas', () => {
  const casos = [
    [1, 0, 'Tu vaso va sin pasas.'],
    [3, 0, 'Tus 3 vasos van sin pasas.'],
    [1, 1, 'Tu vaso lleva pasas.'],
    [4, 4, 'Tus 4 vasos llevan pasas.'],
    [2, 1, '1 vaso lleva pasas y 1 va sin pasas.'],
    [4, 2, '2 vasos llevan pasas y 2 van sin pasas.'],
    [3, 1, '1 vaso lleva pasas y 2 van sin pasas.'],
    [3, 2, '2 vasos llevan pasas y 1 va sin pasas.'],
  ];
  for (const [n, p, texto] of casos) {
    const vf = I.vistaFormulario(datos({ cantidad: n, cantidad_con_pasas: p }), DISP, false, false, {});
    assert.equal(vf.textoPasas, texto, n + ' vasos, ' + p + ' con pasas');
    assert.equal(I.textoPasas(n, p), texto);
  }
  // Pasas inactivas: no hay contador ni línea viva.
  assert.equal(I.vistaFormulario(DATOS, disp({ pasas_activas: false }), false, false, {}).textoPasas, '');
  for (const [n, p] of [[2, 3], [0, 0], [1.5, 0], ['2', 1], [2, -1], [2, null]]) {
    assert.equal(I.textoPasas(n, p), '', JSON.stringify([n, p]));
  }
  assert.equal(I.TEXTOS.pasasNoSuman, 'Las pasas son gratis y van dentro de los mismos vasos.');
  assert.match(HTML, /<span class="etiqueta" id="pasas-etiqueta">De esos, ¿con pasas\?<\/span>/);
  assert.match(HTML, /<p id="ayuda-pasas" class="ayuda"><\/p>/);
  assert.match(DOM, /el\.ayudaPasas\.textContent = \(vf\.textoPasas !== '' \? vf\.textoPasas \+ ' ' : ''\) \+ I\.TEXTOS\.pasasNoSuman;/);
});

test('F13 aviso de stock: "Queda 1 vaso" en singular; "Quedan N vasos" en plural', () => {
  verificarSingular(I);
});

test('F14 diagnosticarTelefono, vistaTelefono y mensajes de validar', () => {
  verificarTelefono(I);
});

test('F14 estática: ayuda del celular, aviso vivo y sin maxlength', () => {
  const telefono = /<input\b[^>]*id="telefono"[^>]*>/.exec(HTML)[0];
  assert.ok(!/maxlength/i.test(telefono), 'el celular no lleva maxlength');
  // v9: sin párrafo fijo de ayuda; la guía va en el placeholder y los errores en #error-telefono.
  assert.ok(!/id="ayuda-telefono"/.test(HTML), 'sin párrafo fijo de ayuda del celular');
  assert.ok(telefono.includes('placeholder="Ej.: 300 123 4567"'), 'placeholder del celular');
  assert.ok(telefono.includes('aria-describedby="error-telefono"'), 'el celular describe su error');
  assert.match(HTML, /<p id="error-telefono" class="error-campo" aria-live="polite" hidden><\/p>/);
  assert.match(DOM, /el\.telefono\.addEventListener\('blur'/);
  assert.match(DOM, /I\.vistaTelefono\(datos\.telefono, telefonoTocado\)/);
  const inicio = DOM.indexOf('function borrarRecibo');
  const fin = DOM.indexOf('function conectar');
  assert.ok(inicio >= 0 && fin > inicio);
  assert.match(DOM.slice(inicio, fin), /telefonoTocado = false;/);
});

test('F15 vistaCerrado: WhatsApp VALIDO, INVALIDO u OCULTO; tanda; sin precio ni envío', () => {
  const cerrado = (cambios) => disp(Object.assign({ acepta_pedidos: false }, cambios));
  const base = {
    titulo: 'Por ahora no estamos recibiendo pedidos',
    tanda: 'Próxima tanda: Sábado en la mañana',
    ayuda: 'Vuelve a abrir esta página o toca "Revisar de nuevo".',
    invitacion: '¿Dudas o quieres saber cuándo hay más? Escríbenos.',
    whatsapp: 'VALIDO',
  };
  const vistas = [];
  const ver = (dispo, esperado) => {
    const v = I.vistaCerrado(dispo);
    igual(v, esperado, JSON.stringify(dispo && dispo.whatsapp_contacto));
    vistas.push(v);
  };
  ver(cerrado({ whatsapp_contacto: '300 123 4567' }), base);
  ver(cerrado({ whatsapp_contacto: '' }), Object.assign({}, base, { invitacion: '', whatsapp: 'OCULTO' }));
  ver(cerrado({ whatsapp_contacto: '   ' }), Object.assign({}, base, { invitacion: '', whatsapp: 'OCULTO' }));
  ver(cerrado({ whatsapp_contacto: 'abc' }), Object.assign({}, base, { invitacion: '', whatsapp: 'INVALIDO' }));
  // Tanda vacía o de espacios: sin línea. Con texto: recortado.
  ver(cerrado({ proxima_tanda_texto: '' }), Object.assign({}, base, { tanda: '' }));
  ver(cerrado({ proxima_tanda_texto: '   ' }), Object.assign({}, base, { tanda: '' }));
  ver(cerrado({ proxima_tanda_texto: '  Viernes 5 p. m.  ' }), Object.assign({}, base, { tanda: 'Próxima tanda: Viernes 5 p. m.' }));
  ver(null, Object.assign({}, base, { tanda: '', invitacion: '', whatsapp: 'OCULTO' }));

  for (const v of vistas) {
    for (const k of Object.keys(v)) {
      for (const prohibido of ['$', 'Enviar', 'lista de espera']) {
        assert.ok(!String(v[k]).includes(prohibido), k + ' contiene ' + prohibido);
      }
    }
  }
  assert.equal(I.TEXTOS.waCerrado, 'Hola, quiero saber cuándo habrá arroz con leche.');
  assert.equal(I.textoWhatsapp(null), 'Hola \u{1F44B}\nQuiero saber cuándo habrá arroz con leche.');
  assert.equal(I.TEXTOS.revisar, 'Revisar de nuevo');
  assert.equal(I.TEXTOS.revisando, 'Revisando…');
  assert.equal(I.TEXTOS.ultimaRevision, 'Última revisión: ');

  // Bloque #cerrado: sin precio, sin botón de envío ni lista de espera; revisar sin sondeo nuevo.
  const seccion = /<section id="cerrado"[\s\S]*?<\/section>/.exec(HTML)[0];
  for (const id of ['cerrado-titulo', 'proxima-tanda', 'cerrado-ayuda', 'cerrado-revisar', 'cerrado-hora', 'cerrado-invitacion', 'cerrado-wa']) {
    assert.ok(seccion.includes('id="' + id + '"'), id);
  }
  for (const prohibido of ['$', 'Enviar', 'lista de espera', 'type="submit"', 'precio']) {
    assert.ok(!seccion.includes(prohibido), 'el bloque cerrado contiene ' + prohibido);
  }
  assert.match(seccion, /<button type="button" id="cerrado-revisar" class="boton boton-secundario">Revisar de nuevo<\/button>/);
  assert.match(DOM, /pintarWhatsapp\(el\.cerradoWa, I\.textoWhatsapp\(null, nombreSesion\), true\)/);
  assert.match(DOM, /el\.cerradoRevisar\.disabled = disp\.cargando;/);
  assert.match(DOM, /el\.cerradoRevisar\.addEventListener\('click'/);
  assert.match(DOM, /I\.TEXTOS\.ultimaRevision \+ hora/);
  const inicio = DOM.indexOf('function recibirDisponibilidad');
  const fin = DOM.indexOf('function pedirDisponibilidad');
  assert.match(DOM.slice(inicio, fin), /ultimaRevision = Date\.now\(\);/);
  assert.equal((DOM.match(/setInterval\(/g) || []).length, 1, 'sin setInterval nuevo');
});

test('F8 las funciones puras nuevas no mutan sus argumentos', () => {
  const d = congelar(datos({ telefono: ' +57 300 123 456 ', cantidad: 3, cantidad_con_pasas: 2 }));
  const dispo = congelar(disp({ acepta_pedidos: false, whatsapp_contacto: '300 123 4567', stock_disponible: 1 }));
  const dOtro = congelar(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar', cantidad: 1, nota_cliente: ' x ' }));
  const dispoOtro = congelar(disp({ puntos_encuentro: ['Parque', 'Otro lugar'], stock_disponible: 3 }));
  const ex = congelar({ lugar_otro: ' Salón | 3 ', hora_opcion: '__OTRA__', hora_otra: ' hoy ' });
  const g = congelar({ pendiente: { payload: payload({}), guardado_en: T_21_00 } });
  const antes = JSON.stringify([d, dispo, dOtro, dispoOtro, ex, g]);

  I.textoPasas(d.cantidad, d.cantidad_con_pasas);
  I.diagnosticarTelefono(d.telefono);
  I.vistaTelefono(d.telefono, true);
  I.vistaCerrado(dispo);
  I.validar(d, dispo);
  I.vistaFormulario(d, dispo, false, false, {});
  I.extrasIniciales();
  I.conExtra(ex, 'lugar_otro', 'otro');
  I.etiquetaPunto(dOtro.apto_torre);
  I.limpiarLibre(ex.lugar_otro);
  I.horaVisible(dOtro, dispoOtro);
  I.lugarActivo(dOtro, dispoOtro);
  I.componerNota(dOtro, ex, dispoOtro);
  I.presupuestoNota(dOtro, ex, dispoOtro);
  I.validarExtras(dOtro, ex, dispoOtro);
  I.validarTodo(dOtro, ex, dispoOtro);
  I.armarPayload(dOtro, dispoOtro, CLAVE, ex);
  I.vistaExtras(dOtro, ex, dispoOtro, {});
  I.vistaExtras(dOtro, ex, dispoOtro, g);
  I.avisoEntregaRecibo('NUEVO_LLAVE');

  assert.equal(JSON.stringify([d, dispo, dOtro, dispoOtro, ex, g]), antes);
});

// --------------------------------------------------------------------------
// F16–F19 — otro lugar, hora y nota compuesta
// --------------------------------------------------------------------------

const HORA_TARDE = 'Tarde (2 a 6 p. m.)';
const HORA_NOCHE = 'Noche (6 a 8 p. m.)';
const DISP_OTRO = congelar(disp({ puntos_encuentro: ['Portería', 'Parque', 'Otro lugar'] }));

function enOtroLugar(cambios) {
  return datos(Object.assign({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar', cantidad: 2, cantidad_con_pasas: 0 }, cambios));
}

function extrasDe(cambios) {
  return Object.assign({ lugar_otro: '', hora_opcion: '', hora_otra: '' }, cambios || {});
}

function verificarPresupuestoNota(X) {
  const Y = conFlags(X);
  const d = enOtroLugar({ cantidad: 1 });
  const ex = extrasDe({ lugar_otro: 'L'.repeat(40), hora_opcion: '__OTRA__', hora_otra: 'H'.repeat(20) });
  // 'Otro lugar: ' (12) + 40 = 52; ' | '; 'Hora de entrega: ' (17) + 20 = 37 -> base 92; 200 - (92 + 3) = 105.
  assert.equal(Y.presupuestoNota(d, ex, DISP_OTRO), 105);
  assert.equal(Y.vistaExtras(d, ex, DISP_OTRO, {}).ayudaNota, 'Puedes escribir hasta 105 caracteres.');

  const justa = Y.validarTodo(datos(Object.assign({}, d, { nota_cliente: 'n'.repeat(105) })), ex, DISP_OTRO);
  igual(justa, { ok: true, errores: {}, excedeStock: false, pedirSolo: null });
  assert.equal(Y.componerNota(Object.assign({}, d, { nota_cliente: 'n'.repeat(105) }), ex, DISP_OTRO).length, 200);

  const larga = Y.validarTodo(Object.assign({}, d, { nota_cliente: 'n'.repeat(106) }), ex, DISP_OTRO);
  assert.equal(larga.ok, false);
  igual(claves(larga.errores), ['nota_cliente']);
  assert.equal(larga.errores.nota_cliente, 'Con el lugar y la hora, tu nota puede tener hasta 105 caracteres.');

  // Solo lugar (52 + 3) o solo una hora fija (17 + 19 + 3).
  assert.equal(Y.presupuestoNota(d, extrasDe({ lugar_otro: 'L'.repeat(40) }), DISP_OTRO), 145);
  assert.equal(Y.presupuestoNota(datos({ cantidad: 1 }), extrasDe({ hora_opcion: HORA_TARDE }), DISP), 161);

  // Sin extras: 200 de siempre.
  const sin = X.extrasIniciales();
  assert.equal(Y.presupuestoNota(datos({}), sin, DISP), 200);
  assert.equal(Y.vistaExtras(datos({}), sin, DISP, {}).ayudaNota, 'Puedes escribir hasta 200 caracteres.');
  assert.equal(Y.validarTodo(datos({ nota_cliente: 'n'.repeat(200) }), sin, DISP).ok, true);
  const v201 = Y.validarTodo(datos({ nota_cliente: 'n'.repeat(201) }), sin, DISP);
  assert.equal(v201.ok, false);
  assert.equal(v201.errores.nota_cliente, 'La nota puede tener hasta 200 caracteres.');
  assert.equal(Y.validarTodo(datos({ nota_cliente: 'n'.repeat(201) }), undefined, DISP).ok, false);
}

function verificarHoraVisible(X) {
  const Y = conFlags(X);
  assert.equal(Y.horaVisible(datos({ cantidad: 1 }), disp({ stock_disponible: 0 })), false, 'sin stock');
  assert.equal(Y.horaVisible(datos({ cantidad: 3 }), disp({ stock_disponible: 2 })), false, 'cantidad > stock: lista de espera');
  assert.equal(Y.horaVisible(datos({ cantidad: 2 }), disp({ stock_disponible: 2 })), true, 'stock justo');
  assert.equal(Y.horaVisible(datos({ cantidad: 1 }), DISP), true);
  assert.equal(Y.horaVisible(datos({ cantidad: 1 }), disp({ acepta_pedidos: false })), false, 'cerrado');
  assert.equal(Y.horaVisible(datos({ cantidad: 1 }), null), false, 'sin disponibilidad');
  assert.equal(Y.horaVisible(datos({ cantidad: 1.5 }), DISP), false, 'cantidad no entera');
  const ex = extrasDe({ hora_opcion: HORA_TARDE });
  assert.equal(Y.vistaExtras(datos({ cantidad: 3 }), ex, disp({ stock_disponible: 2 }), {}).mostrarHora, false);
  assert.equal(Y.vistaExtras(datos({ cantidad: 1 }), ex, disp({ stock_disponible: 0 }), {}).avisoHora, '');
  assert.equal(Y.componerNota(datos({ cantidad: 3, nota_cliente: 'x' }), ex, disp({ stock_disponible: 2 })), 'x');
  assert.equal(Y.vistaExtras(datos({ cantidad: 2 }), ex, disp({ stock_disponible: 2 }), {}).mostrarHora, true);
}

test('F16 extras: datos conserva sus 9 claves; extras va aparte', () => {
  igual(claves(I.datosIniciales()), claves(DATOS));
  assert.equal(Object.keys(I.datosIniciales()).length, 9);
  assert.equal(Object.keys(I.conCampo(DATOS, 'lugar_otro', 'x')).length, 9, 'conCampo no agrega lugar_otro');
  igual(I.extrasIniciales(), { lugar_otro: '', hora_opcion: '', hora_otra: '' });
  igual(I.conExtra(I.extrasIniciales(), 'lugar_otro', 'Salón'), { lugar_otro: 'Salón', hora_opcion: '', hora_otra: '' });
  igual(I.conExtra(extrasDe({ hora_otra: 'hoy' }), 'cantidad', 3), extrasDe({ hora_otra: 'hoy' }), 'campo ajeno');
  igual(I.conExtra(null, 'hora_opcion', 5), extrasDe({}), 'valor no texto');
  assert.equal(I.PUNTO_OTRO, 'Otro lugar');
  igual(I.HORAS, ['Mañana (8 a. m. a 12 m.)', 'Mediodía (12 m. a 2 p. m.)', 'Tarde (2 a 6 p. m.)', 'Noche (6 a 8 p. m.)']);
  assert.equal(I.HORA_OTRA, '__OTRA__');
  for (const [entrada, salida] of [
    ['  Salón \n  comunal | torre 3  ', 'Salón comunal / torre 3'], ['a||b', 'a//b'], ['\t\n ', ''], [null, ''], [5, ''],
  ]) {
    assert.equal(I.limpiarLibre(entrada), salida, JSON.stringify(entrada));
  }
});

test('F16 componerNota: orden lugar | hora | nota; lo oculto no entra', () => {
  const nada = extrasDe({});
  // 1) nada
  assert.equal(E.componerNota(enOtroLugar({ nota_cliente: '' }), nada, DISP_OTRO), '');
  assert.equal(E.componerNota(datos({ nota_cliente: '   ' }), nada, DISP), '');
  // 2) solo nota: exactamente la nota recortada (saltos internos se conservan)
  assert.equal(E.componerNota(datos({ nota_cliente: '  sin canela \n ' }), nada, DISP), 'sin canela');
  assert.equal(E.componerNota(datos({ nota_cliente: ' sin\ncanela | por favor ' }), nada, DISP), 'sin\ncanela | por favor');
  // 3) solo lugar
  assert.equal(E.componerNota(enOtroLugar({}), extrasDe({ lugar_otro: '  Salón \n comunal | torre 3  ' }), DISP_OTRO),
    'Otro lugar: Salón comunal / torre 3');
  // 4) solo hora
  assert.equal(E.componerNota(datos({}), extrasDe({ hora_opcion: HORA_TARDE }), DISP), 'Hora de entrega: Tarde (2 a 6 p. m.)');
  // 5) las tres
  assert.equal(
    E.componerNota(enOtroLugar({ nota_cliente: ' sin canela ' }), extrasDe({ lugar_otro: 'Salón  comunal', hora_opcion: HORA_NOCHE }), DISP_OTRO),
    'Otro lugar: Salón comunal | Hora de entrega: Noche (6 a 8 p. m.) | sin canela'
  );
  // 6) hora OTRA (limpia espacios, saltos y '|')
  assert.equal(E.componerNota(datos({}), extrasDe({ hora_opcion: '__OTRA__', hora_otra: ' hoy \n 6:30 | 7 ' }), DISP),
    'Hora de entrega: hoy 6:30 / 7');
  // 7) hora oculta por EN_ESPERA (3 vasos, quedan 2)
  assert.equal(
    E.componerNota(enOtroLugar({ cantidad: 3, nota_cliente: 'x' }), extrasDe({ lugar_otro: 'Salón', hora_opcion: HORA_TARDE }),
      disp({ stock_disponible: 2, puntos_encuentro: ['Otro lugar'] })),
    'Otro lugar: Salón | x'
  );
  // 8) lugar inactivo: el punto no es "Otro lugar" (o no está en la lista)
  assert.equal(E.componerNota(enOtroLugar({ apto_torre: 'Parque', nota_cliente: 'x' }), extrasDe({ lugar_otro: 'Salón', hora_opcion: HORA_TARDE }), DISP_OTRO),
    'Hora de entrega: Tarde (2 a 6 p. m.) | x');
  assert.equal(E.componerNota(enOtroLugar({ nota_cliente: 'x' }), extrasDe({ lugar_otro: 'Salón' }), DISP), 'x');
  assert.equal(E.componerNota(enOtroLugar({ entrega_tipo: 'RECOGER' }), extrasDe({ lugar_otro: 'Salón' }), DISP_OTRO), '');
  // Hora OTRA vacía u opción desconocida: sin hora.
  assert.equal(E.componerNota(datos({}), extrasDe({ hora_opcion: '__OTRA__', hora_otra: '   ' }), DISP), '');
  assert.equal(E.componerNota(datos({}), extrasDe({ hora_opcion: 'Madrugada' }), DISP), '');
  // '=1+1' sola va tal cual (el servidor la blinda).
  assert.equal(E.componerNota(datos({ nota_cliente: '=1+1' }), nada, DISP), '=1+1');
  // Con lugar u hora, la compuesta empieza por una de las dos etiquetas.
  for (const [d, ex, dispo] of [
    [enOtroLugar({ nota_cliente: '=1+1' }), extrasDe({ lugar_otro: '=SUMA(1)' }), DISP_OTRO],
    [datos({ nota_cliente: '+57' }), extrasDe({ hora_opcion: '__OTRA__', hora_otra: '-5' }), DISP],
    [datos({ nota_cliente: '@x' }), extrasDe({ hora_opcion: HORA_TARDE }), DISP],
  ]) {
    assert.match(E.componerNota(d, ex, dispo), /^(Otro lugar: |Hora de entrega: )/);
  }

  // armarPayload: extras opcional, siempre 10 campos.
  const ex = extrasDe({ lugar_otro: 'Salón', hora_opcion: HORA_TARDE });
  const p = E.armarPayload(enOtroLugar({ nota_cliente: ' sin canela ' }), DISP_OTRO, CLAVE, ex);
  assert.equal(Object.keys(p).length, 10);
  assert.equal(p.apto_torre, 'Otro lugar');
  assert.equal(p.nota_cliente, 'Otro lugar: Salón | Hora de entrega: Tarde (2 a 6 p. m.) | sin canela');
  assert.ok(!('lugar_otro' in p) && !('hora_opcion' in p) && !('hora_otra' in p));
  const sinExtras = E.armarPayload(enOtroLugar({ nota_cliente: ' sin canela ' }), DISP_OTRO, CLAVE);
  assert.equal(Object.keys(sinExtras).length, 10);
  assert.equal(sinExtras.nota_cliente, 'sin canela');
});

test('F17 presupuesto de la nota: 200 en total con lugar y hora', () => {
  verificarPresupuestoNota(I);
});

test('F17 validarExtras: lugar y hora escritos, límites y campos ocultos', () => {
  const LUGAR_VACIO = 'Escribe cuál es el lugar (dentro del conjunto).';
  const LUGAR_LARGO = 'El lugar puede tener hasta 40 caracteres.';
  const HORA_VACIA = 'Escribe la hora o elige "Sin preferencia".';
  const HORA_LARGA = 'La hora puede tener hasta 20 caracteres.';
  const otra = (texto) => extrasDe({ hora_opcion: '__OTRA__', hora_otra: texto });

  igual(E.validarExtras(enOtroLugar({}), extrasDe({ lugar_otro: '   ' }), DISP_OTRO), { ok: false, errores: { lugar_otro: LUGAR_VACIO } });
  igual(E.validarExtras(enOtroLugar({}), extrasDe({ lugar_otro: 'L'.repeat(41) }), DISP_OTRO), { ok: false, errores: { lugar_otro: LUGAR_LARGO } });
  igual(E.validarExtras(enOtroLugar({}), extrasDe({ lugar_otro: '  ' + 'L'.repeat(40) + '  ' }), DISP_OTRO), { ok: true, errores: {} });
  igual(E.validarExtras(datos({}), otra(' \n '), DISP), { ok: false, errores: { hora_otra: HORA_VACIA } });
  igual(E.validarExtras(datos({}), otra('H'.repeat(21)), DISP), { ok: false, errores: { hora_otra: HORA_LARGA } });
  igual(E.validarExtras(datos({}), otra(' ' + 'H'.repeat(20) + ' '), DISP), { ok: true, errores: {} });

  // Ocultos: no se validan.
  igual(E.validarExtras(enOtroLugar({ apto_torre: 'Parque' }), extrasDe({ lugar_otro: 'L'.repeat(100) }), DISP_OTRO), { ok: true, errores: {} });
  igual(E.validarExtras(enOtroLugar({}), extrasDe({ lugar_otro: '' }), DISP), { ok: true, errores: {} }, '"Otro lugar" no está en la lista');
  igual(E.validarExtras(datos({ cantidad: 3 }), otra(''), disp({ stock_disponible: 2 })), { ok: true, errores: {} }, 'hora oculta');
  igual(E.validarExtras(datos({}), extrasDe({ hora_opcion: HORA_TARDE, hora_otra: 'H'.repeat(50) }), DISP), { ok: true, errores: {} });

  // validarTodo junta ambos; "Otro lugar" fuera de la lista lo rechaza validar.
  const todo = E.validarTodo(enOtroLugar({ telefono: '300' }), extrasDe({ lugar_otro: '' }), DISP_OTRO);
  igual(claves(todo.errores), ['lugar_otro', 'telefono']);
  assert.equal(E.validarTodo(enOtroLugar({}), extrasDe({ lugar_otro: 'Salón' }), DISP).errores.apto_torre, 'Elige un punto de encuentro.');
  igual(E.validarTodo(enOtroLugar({ cantidad: 3 }), extrasDe({ lugar_otro: 'Salón' }), disp({ stock_disponible: 2, puntos_encuentro: ['Otro lugar'] })),
    { ok: true, errores: {}, excedeStock: true, pedirSolo: 2 });
});

test('F18 visibilidad de hora y de "Otro lugar"', () => {
  verificarHoraVisible(I);
  const ex = extrasDe({ hora_opcion: '__OTRA__' });
  const nada = { mostrarLugarOtro: false, mostrarHora: false, mostrarHoraOtra: false, avisoHora: '', ayudaNota: '' };

  let vx = E.vistaExtras(enOtroLugar({}), ex, DISP_OTRO, {});
  assert.equal(vx.mostrarLugarOtro, true);
  assert.equal(vx.mostrarHora, true);
  assert.equal(vx.mostrarHoraOtra, true);
  assert.equal(vx.avisoHora, 'Es solo una hora aproximada para coordinar. Tu vaso se aparta 30 minutos: paga o confirma antes de que termine.');
  assert.equal(E.vistaExtras(datos({}), ex, disp({ ttl_reserva_min: 45 }), {}).avisoHora,
    'Es solo una hora aproximada para coordinar. Tu vaso se aparta 45 minutos: paga o confirma antes de que termine.');
  for (const ttl of ['45', 0, -1, null]) {
    assert.match(E.vistaExtras(datos({}), ex, disp({ ttl_reserva_min: ttl }), {}).avisoHora, /se aparta 30 minutos/, String(ttl));
  }
  assert.equal(E.vistaExtras(datos({}), extrasDe({ hora_opcion: HORA_TARDE }), DISP, {}).mostrarHoraOtra, false);

  // "Otro lugar" solo con PUNTO_ENCUENTRO + "Otro lugar" elegido + presente en puntos_encuentro.
  assert.equal(E.vistaExtras(enOtroLugar({ apto_torre: ' Otro lugar ' }), ex, DISP_OTRO, {}).mostrarLugarOtro, true);
  assert.equal(E.vistaExtras(enOtroLugar({}), ex, DISP, {}).mostrarLugarOtro, false);
  assert.equal(E.vistaExtras(enOtroLugar({ apto_torre: 'Parque' }), ex, DISP_OTRO, {}).mostrarLugarOtro, false);
  assert.equal(E.vistaExtras(enOtroLugar({ entrega_tipo: 'APARTAMENTO' }), ex, DISP_OTRO, {}).mostrarLugarOtro, false);
  assert.equal(E.lugarActivo(enOtroLugar({}), DISP_OTRO), true);
  assert.equal(E.lugarActivo(enOtroLugar({}), disp({ puntos_encuentro: [] })), false);

  // El cliente no inyecta "Otro lugar": solo si viene en puntos_encuentro.
  assert.ok(!E.vistaFormulario(enOtroLugar({}), DISP, false, false, {}).opcionesPunto.includes('Otro lugar'));
  assert.ok(E.vistaFormulario(enOtroLugar({}), DISP_OTRO, false, false, {}).opcionesPunto.includes('Otro lugar'));
  assert.equal(I.etiquetaPunto('Otro lugar'), 'Otro lugar (solo dentro del conjunto)');
  assert.equal(I.etiquetaPunto('Parque'), 'Parque');

  // puntos_encuentro vacío: sin grupo de punto ni caja de lugar.
  const sinPuntos = disp({ puntos_encuentro: [] });
  const vf = E.vistaFormulario(datos({}), sinPuntos, false, false, {});
  assert.equal(vf.mostrarOpcionPunto, false);
  igual(vf.opcionesPunto, []);
  assert.equal(E.vistaExtras(enOtroLugar({}), ex, sinPuntos, {}).mostrarLugarOtro, false);

  // Con pendiente o recibo: todo oculto.
  igual(E.vistaExtras(enOtroLugar({}), ex, DISP_OTRO, { pendiente: PENDIENTE }), nada);
  igual(E.vistaExtras(enOtroLugar({}), ex, DISP_OTRO, { recibo: RECIBO }), nada);
});

test('F18 estática: caja de otro lugar, select de hora y errores nuevos', () => {
  assert.match(HTML, /<div id="campo-lugar-otro" class="subcampo" hidden>\s*<label for="lugar-otro">¿Cuál lugar\?<\/label>/);
  assert.match(HTML, /<p id="ayuda-lugar-otro" class="ayuda">Solo dentro del conjunto\.<\/p>/);
  assert.match(HTML, /<p id="error-lugar_otro" class="error-campo" hidden><\/p>/);
  assert.match(HTML, /<label for="hora">Hora aproximada \(opcional\)<\/label>/);
  assert.match(HTML, /<label for="hora-otra">Escribe la hora<\/label>/);
  assert.match(HTML, /placeholder="Ej\.: hoy 6:30 p\. m\."/);
  assert.match(HTML, /<p id="error-hora_otra" class="error-campo" hidden><\/p>/);
  assert.match(HTML, /<p id="ayuda-nota" class="ayuda" hidden><\/p>/);
  assert.equal(I.TEXTOS.horaSinPreferencia, 'Sin preferencia (coordinamos contigo)');
  assert.equal(I.TEXTOS.horaOtra, 'Otra hora (escríbela)');
  // Opciones desde HORAS con textContent; el value del punto sigue siendo el punto.
  assert.match(DOM, /for \(var i = 0; i < I\.HORAS\.length; i\+\+\) agregarOpcion\(el\.hora, I\.HORAS\[i\], I\.HORAS\[i\]\);/);
  assert.match(DOM, /agregarOpcion\(el\.hora, I\.HORA_OTRA, I\.TEXTOS\.horaOtra\);/);
  assert.match(DOM, /o\.value = opciones\[i\];\s*o\.textContent = I\.etiquetaPunto\(opciones\[i\]\);/);
  assert.match(DOM, /var CAMPOS_ERROR = \[[^\]]*'apto_torre', 'lugar_otro', 'hora_otra', 'metodo_previsto'/);
  assert.match(DOM, /lugar_otro: el\.lugarOtro,\s*hora_otra: el\.horaOtra,/);
  // El DOM valida siempre con validarTodo y envía extras en armarPayload.
  assert.ok(!/I\.validar\(/.test(DOM), 'el DOM ya no llama a I.validar');
  assert.equal((DOM.match(/I\.validarTodo\(datos, extras, disp\.datos\)/g) || []).length, 2);
  assert.match(DOM, /I\.armarPayload\(datos, disp\.datos, clave, extras\)/);
});

test('F19 privacidad: recibo y WhatsApp sin lugar ni hora', () => {
  const LUGAR = 'Salón comunal torre 3';
  const HORA = 'hoy 6:30 p. m.';
  const ex = extrasDe({ lugar_otro: LUGAR, hora_opcion: '__OTRA__', hora_otra: HORA });
  const pago = E.armarPayload(enOtroLugar({ nota_cliente: 'timbre' }), DISP_OTRO, CLAVE, ex);
  assert.equal(pago.nota_cliente, 'Otro lugar: ' + LUGAR + ' | Hora de entrega: ' + HORA + ' | timbre');
  const r = I.aplicarRespuesta({ pendiente: { payload: pago, guardado_en: T_21_00 } }, {
    respuesta: RESPUESTA_OK, clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30,
  });
  assert.equal(r.efecto, 'RECIBO');
  igual(claves(r.guardado.recibo), CAMPOS_RECIBO);
  const textos = [
    JSON.stringify(r.guardado),
    I.serializarGuardado(r.guardado),
    I.textoWhatsapp(r.guardado.recibo, '', T_21_05),
    decodeURIComponent(I.enlaceWhatsapp('573109998877', I.textoWhatsapp(r.guardado.recibo, '', T_21_05))),
    I.TEXTOS.waCerrado,
    I.textoWhatsapp(null),
  ];
  for (const t of textos) {
    for (const privado of [LUGAR, HORA, 'Otro lugar', 'Hora de entrega', 'timbre', 'Ana', '3001234567']) {
      assert.ok(!t.includes(privado), privado + ' en ' + t);
    }
  }

  // Párrafo de entrega en el recibo: aparte de mensajesRecibo (textos v9). NUEVO_LLAVE va vacío:
  // su aviso vive una sola vez en la nota de resguardo.
  assert.equal(I.avisoEntregaRecibo('NUEVO_LLAVE'), '');
  assert.equal(I.avisoEntregaRecibo('NUEVO_EFECTIVO'), 'Ese plazo es solo para confirmar. La entrega la coordinamos por WhatsApp.');
  assert.equal(I.avisoEntregaRecibo('CONFIRMADO'), 'La entrega la coordinamos por WhatsApp.');
  assert.equal(I.avisoEntregaRecibo('EN_ESPERA'), 'Cuando haya vasos te contactamos por WhatsApp para acordar la entrega.');
  for (const tipo of ['CANCELADO', 'ENTREGADO', 'NUEVO_VENCIDO', 'DESCONOCIDO', '', null]) {
    assert.equal(I.avisoEntregaRecibo(tipo), '', String(tipo));
  }
  assert.match(HTML, /<div id="recibo-estado" class="caja caja-aviso" role="status"><\/div>\s*<p id="recibo-entrega" hidden><\/p>/);
  assert.match(DOM, /var entrega = I\.avisoEntregaRecibo\(vr\.tipo\);/);
});

// --------------------------------------------------------------------------
// v9 — reserva, pago en 2 pasos, resumen en vasos, WhatsApp, banderas y galería
// --------------------------------------------------------------------------

const MANO = '\u{1F44B}';
const FOTO_A = 'data:image/webp;base64,AAAA';
const FOTO_B = 'data:image/jpeg;base64,/9j/4AAQ';
const FOTO_C = 'data:image/jpeg;base64,AAA=';
const FOTO_D = 'data:image/webp;base64,AA==';

test('F3 reserva: microtexto solo con stock suficiente, en singular o plural', () => {
  assert.equal(I.vistaFormulario(datos({ cantidad: 1, cantidad_con_pasas: 0 }), DISP, false, false, {}).avisoReserva,
    'Tu vaso se aparta 30 min mientras confirmas o pagas.');
  assert.equal(I.vistaFormulario(datos({ cantidad: 3, cantidad_con_pasas: 0 }), DISP, false, false, {}).avisoReserva,
    'Tus vasos se apartan 30 min mientras confirmas o pagas.');
  assert.equal(I.vistaFormulario(datos({ cantidad: 2 }), disp({ ttl_reserva_min: 45 }), false, false, {}).avisoReserva,
    'Tus vasos se apartan 45 min mientras confirmas o pagas.');
  assert.equal(I.vistaFormulario(datos({ cantidad: 2 }), disp({ stock_disponible: 2 }), false, false, {}).avisoReserva,
    'Tus vasos se apartan 30 min mientras confirmas o pagas.', 'stock justo');
  // Sin stock suficiente (lista de espera), cerrado o con pendiente: sin microtexto.
  assert.equal(I.vistaFormulario(datos({ cantidad: 3 }), disp({ stock_disponible: 2 }), false, false, {}).avisoReserva, '');
  assert.equal(I.vistaFormulario(DATOS, disp({ stock_disponible: 0 }), false, false, {}).avisoReserva, '');
  assert.equal(I.vistaFormulario(DATOS, disp({ acepta_pedidos: false }), false, false, {}).avisoReserva, '');
  assert.equal(I.vistaFormulario(DATOS, DISP, false, false, { pendiente: PENDIENTE }).avisoReserva, '');
});

test('F6 vistaPago: NUEVO_LLAVE en 2 pasos; sin llave no hay "Paso 2" huérfano; efectivo', () => {
  const V = T_21_30; // 4:30 p. m. en Bogotá
  const llave = I.vistaPago('NUEVO_LLAVE', 'LLAVE', 10000, V);
  assert.equal(llave.mostrarEstado, false);
  assert.equal(llave.pasoLlave.titulo, 'Paso 1 — Transfiere $10.000');
  assert.match(normal(llave.pasoLlave.plazo), /^Antes de las 4:30 p\. ?m\.$/);
  igual(Object.assign({}, llave.comprobante), {
    titulo: 'Paso 2 — Envía la foto del comprobante',
    plazo: '',
    texto: 'Tómale pantallazo o foto a la transferencia y envíala por WhatsApp para confirmar tu pedido.',
  });
  assert.equal(llave.botonWhatsapp, 'Enviar comprobante por WhatsApp');
  assert.equal(llave.resguardo, '¿Ya pagaste? No transfieras otra vez. Este plazo es solo para pagar; la entrega la coordinamos por WhatsApp.');
  assert.equal(llave.efectivo, '');

  assert.equal(llave.waGenerico, false, 'con llave, WhatsApp con la plantilla del comprobante');

  // Sin llave a la vista no se pide comprobante ni foto y el WhatsApp va con el texto general:
  // CARGANDO oculta el bloque; PEDIR_DATOS y FALLO lo usan para pedir los datos de pago.
  verificarPagoSinLlave(I);
  for (const bloque of ['PEDIR_DATOS', 'FALLO']) {
    const sin = I.vistaPago('NUEVO_LLAVE', bloque, 10000, V);
    assert.match(normal(sin.comprobante.plazo), /^Antes de las 4:30 p\. ?m\.$/, 'el plazo sigue visible');
    assert.equal(sin.resguardo, llave.resguardo, 'resguardo una sola vez');
  }
  assert.equal(I.vistaPago('NUEVO_LLAVE', 'CARGANDO', 10000, V).resguardo, llave.resguardo);

  const efectivo = I.vistaPago('NUEVO_EFECTIVO', 'OCULTO', 10000, V);
  igual(efectivo, {
    mostrarEstado: true, pasoLlave: null, comprobante: null,
    efectivo: 'Paga en efectivo al recibir. Escríbenos por WhatsApp para confirmar tu entrega.',
    botonWhatsapp: 'Confirmar por WhatsApp', waGenerico: false, resguardo: '',
  });
  for (const tipo of ['CONFIRMADO', 'EN_ESPERA', 'NUEVO_VENCIDO', 'CANCELADO', 'ENTREGADO', 'DESCONOCIDO']) {
    igual(I.vistaPago(tipo, 'OCULTO', 10000, V), {
      mostrarEstado: true, pasoLlave: null, comprobante: null, efectivo: '', botonWhatsapp: 'Escribir por WhatsApp', waGenerico: false, resguardo: '',
    }, tipo);
  }
});

test('F19 recibo de 8 campos sin nombre y WhatsApp con nombre sin otros datos personales', () => {
  const pago = payload({ cliente_nombre: 'Ana Pérez', telefono: '3009998877', apto_torre: 'Torre 2 apto 301', nota_cliente: 'Otro lugar: Salón | Hora de entrega: hoy 6 | timbre' });
  const r = I.aplicarRespuesta({ pendiente: { payload: pago, guardado_en: T_21_00 } }, {
    respuesta: RESPUESTA_OK, clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30,
  });
  igual(claves(r.guardado.recibo), CAMPOS_RECIBO);
  assert.equal(Object.keys(r.guardado.recibo).length, 8);
  const guardadoTexto = I.serializarGuardado(r.guardado);
  for (const privado of ['Ana', 'cliente_nombre', '3009998877', 'Torre 2', 'Salón', 'Hora de entrega', 'timbre']) {
    assert.ok(!guardadoTexto.includes(privado), privado + ' en lo guardado');
  }
  const rec = Object.assign({}, r.guardado.recibo, {
    cliente_nombre: 'Otra Persona', telefono: '3001112233', apto_torre: 'Torre 9', nota_cliente: 'nota secreta',
    lugar_otro: 'Salón', hora_otra: 'hoy 6',
  });
  for (const ahora of [T_21_05, T_21_30, undefined]) {
    const texto = I.textoWhatsapp(rec, 'Ana Pérez', ahora);
    assert.ok(texto.startsWith('Hola, soy Ana Pérez ' + MANO + '\n'), texto);
    for (const privado of ['Otra Persona', '3001112233', '3009998877', 'Torre', 'nota secreta', 'Salón', 'hoy 6', 'MEDIANO']) {
      assert.ok(!texto.includes(privado), privado + ' en ' + texto);
    }
  }
});

test('F20 formatearResumenCliente: "vasos" en lugar de MEDIANO, sin tocar el resto', () => {
  const casos = [
    ['1 MEDIANO (sin pasas)', '1 vaso (sin pasas)'],
    ['1 MEDIANO (1 con pasas)', '1 vaso (1 con pasas)'],
    ['2 MEDIANO (1 con pasas)', '2 vasos (1 con pasas)'],
    ['3 MEDIANO (3 con pasas)', '3 vasos (3 con pasas)'],
    ['  2 mediano (sin pasas)  ', '2 vasos (sin pasas)'],
    ['4   MEDIANO (2 con pasas)', '4 vasos (2 con pasas)'],
    ['Combo especial', 'Combo especial'],
    ['  Combo  ', 'Combo'],
    ['2 MEDIANOS (x)', '2 MEDIANOS (x)'],
    ['MEDIANO 2', 'MEDIANO 2'],
  ];
  for (const [entrada, salida] of casos) assert.equal(I.formatearResumenCliente(entrada), salida, JSON.stringify(entrada));
  for (const malo of [null, undefined, '', '   ', 5, {}]) assert.equal(I.formatearResumenCliente(malo), '', String(malo));
  // Solo para mostrar: el recibo guardado conserva el resumen del servidor.
  const r = I.aplicarRespuesta({ pendiente: PENDIENTE }, { respuesta: RESPUESTA_OK, clave: CLAVE, intento: 1, intentoVigente: 1, ttlMin: 30 });
  assert.equal(r.guardado.recibo.resumen, '2 MEDIANO (1 con pasas)');
  assert.match(DOM, /el\.reciboResumen\.textContent = I\.formatearResumenCliente\(r\.resumen\);/);
});

test('F21 textoWhatsapp: 6 plantillas con y sin nombre, vencido y privacidad', () => {
  const S = 'Hola, soy Ana ' + MANO;
  const N = 'Hola ' + MANO;
  const efectivo = recibo({ metodo_previsto: 'EFECTIVO' });
  const confirmado = recibo({ estado_pedido: 'CONFIRMADO' });
  const espera = recibo({ estado_pedido: 'EN_ESPERA', reservado_hasta: null, vence_local: null });
  const plantillas = (saludo) => [
    [RECIBO, T_21_05, saludo + '\nAcabo de hacer el pedido P-0007 (2 vasos (1 con pasas) · $10.000).\nAquí te envío la foto del comprobante de pago \u{1F4F8}\u{1F64F}'],
    [efectivo, T_21_05, saludo + '\nHice el pedido P-0007 (2 vasos (1 con pasas) · $10.000 · pago en efectivo).\nQuedo atento para coordinar la entrega \u{1F64C}'],
    [confirmado, T_21_05, saludo + '\nMi pedido P-0007 (2 vasos (1 con pasas) · $10.000) ya está confirmado \u2705\nQuedo atento para coordinar la entrega \u{1F64C}'],
    [espera, T_21_05, saludo + '\nQuedé en lista de espera con el pedido P-0007 (2 vasos (1 con pasas)).\nQuedo atento por si se libera stock \u{1F64C}'],
    [RECIBO, T_21_30, saludo + '\nHice el pedido P-0007 (2 vasos (1 con pasas)), pero el plazo de reserva venció.\n¿Todavía hay vasos disponibles antes de pagar?'],
    [null, T_21_05, saludo + '\nQuiero saber cuándo habrá arroz con leche.'],
  ];
  for (const [rec, ahora, esperado] of plantillas(S)) assert.equal(I.textoWhatsapp(rec, 'Ana', ahora), esperado);
  for (const [rec, ahora, esperado] of plantillas(N)) assert.equal(I.textoWhatsapp(rec, '', ahora), esperado);
  assert.equal(I.textoWhatsapp(undefined), N + '\nQuiero saber cuándo habrá arroz con leche.');

  // NUEVO con reservado_hasta nulo o inválido (o sin vence_local): nunca pide comprobante.
  const vencido = N + '\nHice el pedido P-0007 (2 vasos (1 con pasas)), pero el plazo de reserva venció.\n¿Todavía hay vasos disponibles antes de pagar?';
  for (const cambio of [{ reservado_hasta: null }, { reservado_hasta: 'mañana' }, { reservado_hasta: '2026-02-30T10:00:00Z' }, { vence_local: null }]) {
    const t = I.textoWhatsapp(recibo(cambio), '', T_21_05);
    assert.equal(t, vencido, JSON.stringify(cambio));
    assert.ok(!/comprobante/.test(t));
    assert.equal(I.tipoWhatsapp(recibo(cambio), T_21_05), 'NUEVO_VENCIDO');
  }
  assert.equal(I.tipoWhatsapp(RECIBO, T_21_29), 'NUEVO_LLAVE');
  assert.equal(I.tipoWhatsapp(RECIBO, T_21_30), 'NUEVO_VENCIDO', 'ahora == vence cuenta como vencido');
  assert.equal(I.tipoWhatsapp(null), 'CERRADO');
  // Otros estados (cancelado, entregado, desconocido): consulta general con el pedido.
  for (const estado of ['CANCELADO', 'ENTREGADO', 'LISTO']) {
    assert.equal(I.tipoWhatsapp(recibo({ estado_pedido: estado })), 'OTRO');
    assert.equal(I.textoWhatsapp(recibo({ estado_pedido: estado }), 'Ana'), S + '\nTe escribo por mi pedido P-0007 (2 vasos (1 con pasas) · $10.000).');
  }

  // Nombre: recortado, un espacio entre palabras, máximo 60; vacío o no texto -> sin "soy".
  assert.equal(I.textoWhatsapp(null, '  Ana \n\t María  '), 'Hola, soy Ana María ' + MANO + '\nQuiero saber cuándo habrá arroz con leche.');
  for (const vacio of ['', '   ', '\n\t', null, undefined, 5, {}]) {
    const t = I.textoWhatsapp(null, vacio);
    assert.ok(t.startsWith('Hola ' + MANO + '\n'), JSON.stringify(vacio));
    assert.ok(!t.includes('soy'), JSON.stringify(vacio));
  }
  assert.equal(I.limpiarNombre('x'.repeat(70)).length, 60);
  assert.equal(I.limpiarNombre('a'.repeat(59) + ' b'), 'a'.repeat(59));
  assert.equal(I.limpiarNombre('  Ana   María  '), 'Ana María');

  const todos = plantillas(S).concat(plantillas(N)).map(([rec, ahora]) => I.textoWhatsapp(rec, ' Ana ', ahora))
    .concat(plantillas(N).map(([rec, ahora]) => I.textoWhatsapp(rec, undefined, ahora)));
  for (const t of todos) {
    assert.ok(!t.includes('MEDIANO'), t);
    assert.ok(!t.includes('soy  ') && !t.includes('soy ' + MANO), t);
    assert.ok(!/[\u200D\uFE0F]/.test(t), 'sin ZWJ ni selectores de variante');
  }
  // Privacidad: aunque el objeto traiga datos de más, el texto no los usa.
  const conDatos = recibo({ telefono: '3001234567', apto_torre: 'Torre 2 apto 301', lugar_otro: 'Salón', hora_otra: 'hoy 6', nota_cliente: 'timbre' });
  for (const ahora of [T_21_05, T_21_30]) {
    const t = I.textoWhatsapp(conDatos, 'Ana', ahora);
    for (const privado of ['3001234567', 'Torre', 'Salón', 'hoy 6', 'timbre']) assert.ok(!t.includes(privado), privado);
  }
  assert.equal(I.entreParentesis(['a', '', '  ', 'b']), ' (a · b)');
  assert.equal(I.entreParentesis(['', null]), '');
  assert.equal(I.entreParentesis(null), '');
  // DOM: el recibo usa nombreSesion y la hora; el envío pendiente usa la consulta general.
  assert.match(DOM, /I\.textoWhatsapp\(r, nombreSesion, ahora\)/);
  assert.match(DOM, /pintarWhatsapp\(el\.envioWa, I\.TEXTOS\.waGenerico, false\)/);
});

test('F21 estática: nombreSesion solo en memoria', () => {
  assert.match(DOM, /var nombreIntento = '';/);
  assert.match(DOM, /var nombreSesion = '';/);
  assert.match(DOM, /nombreIntento = I\.limpiarNombre\(datos\.cliente_nombre\);/);
  const inicioRecibo = DOM.indexOf("if (res.efecto === 'RECIBO') {");
  const finRecibo = DOM.indexOf("} else if (res.efecto === 'RECHAZO')");
  assert.ok(inicioRecibo >= 0 && finRecibo > inicioRecibo);
  assert.match(DOM.slice(inicioRecibo, finRecibo), /nombreSesion = nombreIntento;/);
  const inicio = DOM.indexOf('function borrarRecibo');
  const fin = DOM.indexOf('function conectar');
  assert.match(DOM.slice(inicio, fin), /nombreSesion = '';/);
  // Nunca se persiste: persistir() solo serializa guardado (recibo o pendiente).
  for (const l of DOM.split('\n').filter((x) => x.includes('nombreSesion') || x.includes('nombreIntento'))) {
    assert.ok(!/setItem|serializar|JSON\.stringify/.test(l), l.trim());
  }
});

test('F22 banderas: por defecto apagadas; parciales completan desde FLAGS_DEFECTO; ramas dormidas vivas', () => {
  igual(Object.assign({}, I.FLAGS_DEFECTO), { puntoEncuentro: false, hora: false });
  assert.equal(I.RECOGER_DIRECCION, 'Torre 8, apto 105');
  assert.ok(Array.isArray(I.FOTOS_PRODUCTO));
  assert.equal(I.FOTOS_PRODUCTO.length, 0);
  for (const malo of [undefined, null, {}, 'x', [], { puntoEncuentro: 'true', hora: 1 }]) {
    igual(I.resolverFlags(malo), { puntoEncuentro: false, hora: false }, JSON.stringify(malo));
  }
  igual(I.resolverFlags({ hora: true }), { puntoEncuentro: false, hora: true });
  igual(I.resolverFlags({ puntoEncuentro: true }), { puntoEncuentro: true, hora: false });
  igual(I.resolverFlags(FLAGS_ON), { puntoEncuentro: true, hora: true });

  const SOLO_PUNTO = { puntoEncuentro: true, hora: false };
  const SOLO_HORA = { puntoEncuentro: false, hora: true };
  const ex = extrasDe({ lugar_otro: 'Salón comunal', hora_opcion: HORA_TARDE });
  const enOtro = enOtroLugar({ cantidad: 1, nota_cliente: '  timbre  ' });
  const recoger = datos({ cantidad: 1, nota_cliente: '  timbre  ' });

  // Ambas apagadas (defecto): la nota recortada, sin truncar; 201 caracteres se rechazan.
  assert.equal(I.componerNota(enOtro, ex, DISP_OTRO), 'timbre');
  assert.equal(I.componerNota(datos({ nota_cliente: '  ' + 'n'.repeat(201) + ' ' }), ex, DISP), 'n'.repeat(201));
  assert.equal(I.presupuestoNota(enOtro, ex, DISP_OTRO), 200);
  assert.equal(I.validarTodo(datos({ nota_cliente: 'n'.repeat(200) }), ex, DISP).ok, true);
  const v201 = I.validarTodo(datos({ nota_cliente: 'n'.repeat(201) }), ex, DISP);
  assert.equal(v201.ok, false);
  assert.equal(v201.errores.nota_cliente, 'La nota puede tener hasta 200 caracteres.');
  assert.equal(I.horaVisible(recoger, DISP), false);
  assert.equal(I.lugarActivo(enOtro, DISP_OTRO), false);
  const vx = I.vistaExtras(enOtro, extrasDe({ hora_opcion: '__OTRA__' }), DISP_OTRO, {});
  igual(vx, { mostrarLugarOtro: false, mostrarHora: false, mostrarHoraOtra: false, avisoHora: '', ayudaNota: '' });
  igual(I.validarExtras(enOtro, extrasDe({ lugar_otro: '', hora_opcion: '__OTRA__', hora_otra: '' }), DISP_OTRO), { ok: true, errores: {} },
    'campos ocultos no se validan');
  // Contador de la nota: solo con 160+ caracteres mientras ambas están apagadas.
  assert.equal(I.vistaExtras(datos({ nota_cliente: 'n'.repeat(159) }), ex, DISP, {}).ayudaNota, '');
  assert.equal(I.vistaExtras(datos({ nota_cliente: 'n'.repeat(160) }), ex, DISP, {}).ayudaNota, 'Puedes escribir hasta 200 caracteres.');
  assert.equal(I.vistaExtras(datos({}), ex, DISP, {}, SOLO_HORA).ayudaNota, 'Puedes escribir hasta 161 caracteres.');

  // Solo punto encendido: conserva "Otro lugar" y no agrega la hora.
  assert.equal(I.componerNota(enOtro, ex, DISP_OTRO, SOLO_PUNTO), 'Otro lugar: Salón comunal | timbre');
  assert.equal(I.lugarActivo(enOtro, DISP_OTRO, SOLO_PUNTO), true);
  assert.equal(I.horaVisible(recoger, DISP, SOLO_PUNTO), false);
  assert.equal(I.vistaExtras(enOtro, ex, DISP_OTRO, {}, SOLO_PUNTO).mostrarLugarOtro, true);
  assert.equal(I.vistaExtras(enOtro, ex, DISP_OTRO, {}, SOLO_PUNTO).mostrarHora, false);
  // Solo hora encendida: conserva "Hora de entrega" y no agrega el lugar.
  assert.equal(I.componerNota(recoger, ex, DISP, SOLO_HORA), 'Hora de entrega: Tarde (2 a 6 p. m.) | timbre');
  assert.equal(I.componerNota(enOtro, ex, DISP_OTRO, SOLO_HORA), 'Hora de entrega: Tarde (2 a 6 p. m.) | timbre');
  assert.equal(I.lugarActivo(enOtro, DISP_OTRO, SOLO_HORA), false);
  assert.equal(I.horaVisible(recoger, DISP, SOLO_HORA), true);
  assert.equal(I.componerNota(recoger, ex, DISP, { hora: true }), 'Hora de entrega: Tarde (2 a 6 p. m.) | timbre', 'parcial { hora: true }');
  // Ambas encendidas: las dos partes.
  assert.equal(I.componerNota(enOtro, ex, DISP_OTRO, FLAGS_ON), 'Otro lugar: Salón comunal | Hora de entrega: Tarde (2 a 6 p. m.) | timbre');
  assert.equal(I.armarPayload(enOtro, DISP_OTRO, CLAVE, ex).nota_cliente, 'timbre');
  assert.equal(I.armarPayload(enOtro, DISP_OTRO, CLAVE, ex, FLAGS_ON).nota_cliente,
    'Otro lugar: Salón comunal | Hora de entrega: Tarde (2 a 6 p. m.) | timbre');
  assert.equal(Object.keys(I.armarPayload(enOtro, DISP_OTRO, CLAVE, ex, FLAGS_ON)).length, 10);

  // PUNTO_ENCUENTRO apagado: validar no lo deja enviar y se normaliza a RECOGER.
  const punto = datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería' });
  igual(claves(I.validar(punto, DISP).errores), ['entrega_tipo']);
  igual(claves(I.validar(punto, DISP, FLAGS_ON).errores), []);
  igual(I.normalizarEntrega(punto), datos({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  igual(I.normalizarEntrega(punto, FLAGS_ON), punto);
  igual(I.normalizarEntrega(datos({ entrega_tipo: 'APARTAMENTO', apto_torre: 'T1' })), datos({ entrega_tipo: 'APARTAMENTO', apto_torre: 'T1' }));
  const ajuste = I.ajustarFormulario(punto, DISP);
  igual(ajuste.datos, datos({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  igual(ajuste.ajustes, ['El punto de encuentro ya no está disponible: cambiamos la entrega a recoger.']);
  assert.equal(I.vistaFormulario(DATOS, DISP, false, false, {}).mostrarOpcionPunto, false, 'tarjeta de punto oculta');
  igual(I.vistaFormulario(DATOS, DISP, false, false, {}).opcionesPunto, []);
  assert.equal(I.vistaFormulario(DATOS, DISP, false, false, {}, FLAGS_ON).mostrarOpcionPunto, true);
  igual(I.vistaFormulario(DATOS, DISP, false, false, {}, FLAGS_ON).opcionesPunto, ['Portería', 'Parque']);

  // DOM: los nodos dormidos siguen en la página (ocultos) y el DOM usa las banderas por defecto.
  for (const id of ['opcion-punto', 'puntos', 'punto', 'campo-lugar-otro', 'lugar-otro', 'campo-hora', 'hora', 'campo-hora-otra']) {
    assert.ok(HTML.includes('id="' + id + '"'), id);
  }
  assert.match(HTML, /<label id="opcion-punto" class="opcion" hidden>/);
  assert.match(HTML, /<div id="puntos" class="subcampo" hidden>/);
  assert.match(DOM, /I\.vistaFormulario\(datos, disp\.datos, disp\.cargando, disp\.fallo, guardado\)/);
  assert.match(DOM, /I\.ajustarFormulario\(datos, respuesta\)/);
});

test('F23 galería: solo data: WebP/JPEG en Base64; 0 OCULTA, 1 HERO, 2-3 CARRUSEL', () => {
  for (const ok of [FOTO_A, FOTO_B, FOTO_C, FOTO_D]) assert.equal(I.esFotoDataValida(ok), true, ok);
  const malas = [
    'https://ejemplo.co/foto.jpg', 'http://ejemplo.co/foto.jpg', 'javascript:alert(1)',
    'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,abc', 'data:image/jpeg;base64,===',
    'data:image/jpeg;base64,a=b=', 'data:image/png;base64,AAAA', 'data:image/jpeg;base64,AA AA',
    'data:image/jpeg;base64,AAAA\n', ' data:image/jpeg;base64,AAAA', 'data:image/jpeg;base64,', 'data:image/jpeg,AAAA',
    'data:image/jpeg;base64,AAAAA', '', null, undefined, 5, {},
  ];
  for (const mala of malas) assert.equal(I.esFotoDataValida(mala), false, JSON.stringify(mala));

  igual(I.filtrarFotosProducto(null), []);
  igual(I.filtrarFotosProducto('x'), []);
  igual(I.filtrarFotosProducto([]), []);
  const lista = congelar([
    { src: 'https://ejemplo.co/a.jpg', alt: 'externa' },
    { src: FOTO_A, alt: '  Vaso servido  ' },
    null,
    { src: FOTO_B },
    { src: FOTO_C, alt: '   ' },
    { src: 'data:image/jpeg;base64,abc', alt: 'rota' },
    { src: FOTO_D, alt: 'cuarta válida' },
  ]);
  const fotos = I.filtrarFotosProducto(lista);
  igual(fotos, [
    { src: FOTO_A, alt: 'Vaso servido' },
    { src: FOTO_B, alt: 'Foto del arroz con leche' },
    { src: FOTO_C, alt: 'Foto del arroz con leche' },
  ]);
  assert.notEqual(fotos, lista);

  igual(I.vistaFotos([]), { modo: 'OCULTA', fotos: [], total: 0 });
  igual(I.vistaFotos(undefined), { modo: 'OCULTA', fotos: [], total: 0 });
  igual(I.vistaFotos([{ src: 'https://ejemplo.co/a.jpg' }]), { modo: 'OCULTA', fotos: [], total: 0 });
  igual(I.vistaFotos([{ src: FOTO_A, alt: 'a' }]), { modo: 'HERO', fotos: [{ src: FOTO_A, alt: 'a' }], total: 1 });
  assert.equal(I.vistaFotos([{ src: FOTO_A }, { src: FOTO_B }]).modo, 'CARRUSEL');
  const tres = I.vistaFotos([{ src: FOTO_A }, { src: FOTO_B }, { src: FOTO_C }, { src: FOTO_D }, { src: FOTO_A }]);
  assert.equal(tres.modo, 'CARRUSEL');
  assert.equal(tres.total, 3);
  assert.equal(tres.fotos.length, 3);
  igual(I.vistaFotos(I.FOTOS_PRODUCTO), { modo: 'OCULTA', fotos: [], total: 0 });

  // Estática: cero <img> fijas, cero <link>, cero url( en CSS; el DOM valida antes de asignar src.
  assert.ok(!/<img\b/i.test(HTML), 'sin <img> fijas');
  assert.ok(!/<link\b/i.test(HTML), 'sin <link>');
  const estilo = /<style>([\s\S]*?)<\/style>/.exec(HTML)[1];
  assert.ok(!/url\s*\(/i.test(estilo), 'sin url( en CSS');
  assert.match(HTML, /<div id="galeria-producto" class="galeria" hidden><\/div>/);
  assert.match(DOM, /document\.createElement\('img'\)/);
  assert.match(DOM, /if \(I\.esFotoDataValida\(foto\.src\)\) img\.src = foto\.src;/);
  assert.equal((DOM.match(/\.src = /g) || []).length, 1, 'un solo sitio asigna src');
  assert.match(DOM, /img\.loading = indice === 0 \? 'eager' : 'lazy';/);
  assert.match(DOM, /I\.vistaFotos\(I\.FOTOS_PRODUCTO\)/);
  assert.match(DOM, /pista\.scrollTo\(/);
  assert.match(DOM, /botonGaleria\('‹', 'Foto anterior'\)/);
  assert.match(DOM, /botonGaleria\('›', 'Foto siguiente'\)/);
  assert.match(DOM, /b\.type = 'button';/);
  assert.match(DOM, /contador\.textContent = \(k \+ 1\) \+ ' \/ ' \+ vfot\.total;/);
  for (const css of ['scroll-snap-type: x mandatory', 'scrollbar-width: none', 'scroll-snap-align: start', 'flex: 0 0 100%',
    'aspect-ratio: 16 / 10', 'max-height: 200px', 'object-fit: cover', 'border-radius: 16px 16px 0 0']) {
    assert.ok(estilo.includes(css), css);
  }
  assert.match(estilo, /\.galeria-boton \{\s*width: 44px;\s*height: 44px;/);
  // Sin autoplay: los temporizadores del DOM siguen siendo los de antes.
  assert.equal((DOM.match(/setInterval\(/g) || []).length, 1);
  assert.equal((DOM.match(/setTimeout\(/g) || []).length, 2);
});

test('F7 estática v9: encabezado compacto, 4 pasos, tarjetas de entrega y recibo en 2 pasos', () => {
  for (const texto of [
    '1. ¿Cuántos vasos quieres?', '2. ¿Dónde te lo entregamos?', '3. Tus datos', '4. ¿Cómo vas a pagar?',
    'Recoger en mi apartamento', 'En tu apartamento', 'Te lo llevamos a tu puerta.', 'Torre y número de apartamento',
    'placeholder="Ej.: Torre 2, apto 405"', 'placeholder="Ej.: Carmen López"', 'placeholder="Ej.: sin canela o dejar en portería"',
    'Transferencia con llave', 'Total a pagar', 'Copiar llave', '<label for="telefono">Tu celular</label>',
  ]) {
    assert.ok(HTML.includes(texto), texto);
  }
  assert.match(HTML, /<button type="button" id="otro-pedido" class="boton-enlace"/);
  // msg_aviso_datos va debajo del botón de envío.
  assert.ok(HTML.indexOf('id="aviso-datos"') > HTML.indexOf('id="enviar"'));
  // Sin la línea "producto · capacidad": el subtítulo viene de encabezado().
  assert.ok(!/id="producto"/.test(HTML));
  assert.match(DOM, /el\.subtitulo\.textContent = e\.subtitulo;/);
  assert.match(DOM, /el\.recogerDireccion\.textContent = direccion;/);
  const estilo = /<style>([\s\S]*?)<\/style>/.exec(HTML)[1];
  assert.match(estilo, /--fuente-titulo: Georgia, 'Palatino Linotype', Cambria, serif;/);
  assert.match(estilo, /--fuente-cuerpo: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;/);
  assert.ok((estilo.match(/font-variant-numeric: tabular-nums/g) || []).length >= 4, 'tabular-nums en contadores, total, precio y reloj');
  assert.match(estilo, /\.boton-contador:disabled \{ color: var\(--texto-suave\); background: var\(--crema\); border-color: var\(--borde\);/);
  assert.match(estilo, /\.opcion:has\(input:checked\) \{ border-color: var\(--terracota\); background: var\(--crema\);/);
});

test('F8 las funciones puras de v9 no mutan sus argumentos', () => {
  const d = congelar(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lugar', cantidad: 1, nota_cliente: ' x ' }));
  const dispo = congelar(disp({ puntos_encuentro: ['Parque', 'Otro lugar'] }));
  const ex = congelar({ lugar_otro: ' Salón ', hora_opcion: '__OTRA__', hora_otra: ' hoy ' });
  const rec = congelar(recibo({ cliente_nombre: 'Ana', telefono: '3001234567' }));
  const fotos = congelar([{ src: FOTO_A, alt: ' a ' }, { src: 'https://ejemplo.co/x.jpg' }, { src: FOTO_B }]);
  const flags = congelar({ hora: true });
  const partes = congelar(['a', '', 'b']);
  const g = congelar({ pendiente: { payload: payload({}), guardado_en: T_21_00 } });
  const antes = JSON.stringify([d, dispo, ex, rec, fotos, flags, partes, g]);

  I.resolverFlags(flags);
  I.normalizarEntrega(d, flags);
  I.esFotoDataValida(fotos[0].src);
  I.filtrarFotosProducto(fotos);
  I.vistaFotos(fotos);
  I.formatearResumenCliente(rec.resumen);
  I.vistaPago('NUEVO_LLAVE', 'LLAVE', rec.total_calculado_cop, rec.vence_local);
  I.limpiarNombre(' Ana  María ');
  I.tipoWhatsapp(rec, T_21_05);
  I.textoWhatsapp(rec, ' Ana ', T_21_05);
  I.textoWhatsapp(null, 'Ana');
  I.entreParentesis(partes);
  I.encabezado(dispo, false, false);
  I.validar(d, dispo, flags);
  I.componerNota(d, ex, dispo, flags);
  I.presupuestoNota(d, ex, dispo, flags);
  I.validarExtras(d, ex, dispo, flags);
  I.validarTodo(d, ex, dispo, flags);
  I.armarPayload(d, dispo, CLAVE, ex, flags);
  I.ajustarFormulario(d, dispo, flags);
  I.vistaFormulario(d, dispo, false, false, g, flags);
  I.vistaExtras(d, ex, dispo, {}, flags);
  I.horaVisible(d, dispo, flags);
  I.lugarActivo(d, dispo, flags);

  assert.equal(JSON.stringify([d, dispo, ex, rec, fotos, flags, partes, g]), antes);
  igual(Object.assign({}, I.FLAGS_DEFECTO), { puntoEncuentro: false, hora: false }, 'FLAGS_DEFECTO intacto');
});

// --------------------------------------------------------------------------
// Guardas contra regresiones de v9 (casos directos; también las usan las roturas 10–15)
// --------------------------------------------------------------------------

// Todos los textos (valores string) de un objeto, en profundidad.
function textosDe(v) {
  if (typeof v === 'string') return [v];
  if (v !== null && typeof v === 'object') return Object.keys(v).reduce((a, k) => a.concat(textosDe(v[k])), []);
  return [];
}

// tipoWhatsapp y vistaRecibo: el mismo criterio fail-closed.
function verificarFailClosed(X) {
  const vence = RECIBO.vence_local;
  for (const ahora of [undefined, null, NaN, Infinity, String(T_21_05)]) {
    assert.equal(X.tipoWhatsapp(RECIBO, ahora), 'NUEVO_VENCIDO', 'tipoWhatsapp sin hora ' + String(ahora));
    assert.equal(X.vistaRecibo(RECIBO, 'LLAVE', ahora, vence).tipo, 'NUEVO_VENCIDO', 'vistaRecibo sin hora ' + String(ahora));
    assert.ok(!X.textoWhatsapp(RECIBO, 'Ana', ahora).includes('comprobante'), 'sin hora no pide comprobante');
  }
  for (const reservado of [null, undefined, '', 'mañana', '2026-02-30T10:00:00Z', T_20_30]) {
    const r = recibo({ reservado_hasta: reservado });
    assert.equal(X.tipoWhatsapp(r, T_21_05), 'NUEVO_VENCIDO', 'tipoWhatsapp reservado ' + String(reservado));
    igual(X.vistaRecibo(r, 'LLAVE', T_21_05, vence), { tipo: 'NUEVO_VENCIDO', mostrarLlave: false }, 'vistaRecibo reservado ' + String(reservado));
  }
  assert.equal(X.tipoWhatsapp(RECIBO, T_21_05), 'NUEVO_LLAVE');
  igual(X.vistaRecibo(RECIBO, 'LLAVE', T_21_05, vence), { tipo: 'NUEVO_LLAVE', mostrarLlave: true });
  // Simetría: para un NUEVO, las dos funciones vencen en los mismos casos.
  const variantes = [RECIBO, recibo({ metodo_previsto: 'EFECTIVO' }), recibo({ reservado_hasta: null }),
    recibo({ vence_local: null }), recibo({ reservado_hasta: 'x' })];
  for (const r of variantes) {
    for (const ahora of [T_21_05, T_21_29, T_21_30, undefined, NaN]) {
      const enWhatsapp = X.tipoWhatsapp(r, ahora) === 'NUEVO_VENCIDO';
      const enRecibo = X.vistaRecibo(r, r.metodo_previsto, ahora, r.vence_local).tipo === 'NUEVO_VENCIDO';
      assert.equal(enWhatsapp, enRecibo, JSON.stringify([r.reservado_hasta, r.vence_local, ahora]));
    }
  }
}

// vistaPago sin llave a la vista: nada de comprobante, foto ni pantallazo.
function verificarPagoSinLlave(X) {
  const V = T_21_30;
  assert.equal(X.vistaPago('NUEVO_LLAVE', 'CARGANDO', 10000, V).comprobante, null, 'CARGANDO oculta #paso-comprobante');
  for (const bloque of ['PEDIR_DATOS', 'FALLO']) {
    const p = X.vistaPago('NUEVO_LLAVE', bloque, 10000, V);
    assert.ok(p.comprobante !== null, bloque + ' pide los datos de pago');
    assert.equal(p.comprobante.titulo, 'Pídenos los datos por WhatsApp', bloque);
    assert.equal(p.comprobante.texto, '', bloque);
  }
  for (const bloque of ['PEDIR_DATOS', 'CARGANDO', 'FALLO']) {
    const p = X.vistaPago('NUEVO_LLAVE', bloque, 10000, V);
    assert.equal(p.pasoLlave, null, bloque);
    assert.equal(p.waGenerico, true, bloque + ': WhatsApp con el texto general');
    assert.equal(p.botonWhatsapp, 'Escribir por WhatsApp', bloque);
    for (const t of textosDe(p)) assert.ok(!/comprobante|foto|pantallazo/i.test(t), bloque + ': ' + t);
  }
  const llave = X.vistaPago('NUEVO_LLAVE', 'LLAVE', 10000, V);
  assert.equal(llave.waGenerico, false);
  assert.match(llave.comprobante.texto, /pantallazo o foto/);
  assert.equal(X.TEXTOS.waGenerico, 'Hola, tengo una consulta sobre mi pedido de arroz con leche');
  assert.ok(!/comprobante|foto/i.test(X.TEXTOS.waGenerico));
}

// Guarda de bandera: con hora apagada (defecto o parcial) no hay hora.
function verificarGuardaHora(X) {
  const d = datos({ cantidad: 1 });
  assert.equal(X.horaVisible(d, DISP), false, 'hora apagada por defecto');
  assert.equal(X.horaVisible(d, DISP, { puntoEncuentro: true }), false, 'parcial sin hora');
  assert.equal(X.horaVisible(d, DISP, { hora: true }), true, 'hora encendida');
  assert.equal(X.vistaExtras(d, extrasDe({ hora_opcion: HORA_TARDE }), DISP, {}).mostrarHora, false);
  assert.equal(X.componerNota(datos({ cantidad: 1, nota_cliente: 'x' }), extrasDe({ hora_opcion: HORA_TARDE }), DISP, { puntoEncuentro: true }), 'x');
}

// Fotos: solo data: WebP/JPEG en Base64; nunca SVG ni URLs.
function verificarFotos(X) {
  for (const mala of ['data:image/svg+xml;base64,AAAA', 'https://ejemplo.co/foto.jpg', 'http://ejemplo.co/foto.jpg', 'data:image/png;base64,AAAA']) {
    assert.equal(X.esFotoDataValida(mala), false, mala);
  }
  assert.equal(X.esFotoDataValida(FOTO_A), true);
  igual(X.vistaFotos([{ src: 'data:image/svg+xml;base64,AAAA' }, { src: 'https://ejemplo.co/a.jpg' }]), { modo: 'OCULTA', fotos: [], total: 0 });
}

test('F21 fail-closed: tipoWhatsapp y vistaRecibo coinciden sin hora o sin reservado_hasta válido', () => {
  verificarFailClosed(I);
});

test('F6 estática: #paso-comprobante sin llave no pide foto ni prellena el comprobante', () => {
  assert.match(DOM, /var textoWa = pago\.waGenerico \? I\.TEXTOS\.waGenerico : I\.textoWhatsapp\(r, nombreSesion, ahora\);/);
  assert.equal((DOM.match(/I\.textoWhatsapp\(r, /g) || []).length, 1, 'la plantilla del recibo solo pasa por textoWa');
  assert.match(DOM, /mostrar\(el\.pasoComprobante, pago\.comprobante !== null\);/);
  assert.match(DOM, /mostrar\(el\.pasoComprobanteTexto, pago\.comprobante\.texto !== ''\);/);
  assert.match(DOM, /var alterna = bloque === 'PEDIR_DATOS' \? \(pago\.comprobante === null \? I\.TEXTOS\.pedirDatos : ''\)/);
});

test('F22/F23 guardas v9: hora apagada por defecto y fotos solo data: WebP/JPEG', () => {
  verificarGuardaHora(I);
  verificarFotos(I);
});

// --------------------------------------------------------------------------
// Roturas: cada una se aplica a una copia en memoria del script logica
// (los archivos no se tocan) y la verificación correspondiente debe fallar.
// --------------------------------------------------------------------------

const ROTURAS = [
  {
    prueba: 'F8',
    nombre: 'aceptar ok:false de un intento viejo',
    buscar: 'var vigente = esNumero(ev.intento) && ev.intento === ev.intentoVigente;',
    poner: 'var vigente = true;',
    verificar: verificarIntentos,
  },
  {
    prueba: 'F5',
    nombre: 'ignorar guardado_en en calcularVence',
    buscar: 'return referenciaMs + ttlMin * MINUTO_MS;',
    poner: 'return ms;',
    verificar: verificarCalcularVence,
  },
  {
    prueba: 'F6',
    nombre: 'mostrarLlave true en NUEVO_VENCIDO',
    buscar: "return { tipo: 'NUEVO_VENCIDO', mostrarLlave: false };",
    poner: "return { tipo: 'NUEVO_VENCIDO', mostrarLlave: true };",
    verificar: verificarVistaRecibo,
  },
  {
    prueba: 'F1',
    nombre: 'generar clave sin crypto',
    buscar: "if (!cripto || typeof cripto.getRandomValues !== 'function') return null;",
    poner: "if (!cripto || typeof cripto.getRandomValues !== 'function') return 'ffffffffffffffffffffffffffffffff';",
    verificar: verificarClave,
  },
  {
    prueba: 'F9',
    nombre: 'CERRADO por encima del recibo',
    buscar: 'var vista = vistaPrincipal(guardado);',
    poner: "var vista = estadoDisponibilidad(disponibilidad, cargando, fallo) === 'CERRADO' ? 'CERRADO' : vistaPrincipal(guardado);",
    verificar: verificarPrioridad,
  },
  {
    prueba: 'F13',
    nombre: 'plural con 1 vaso disponible',
    buscar: 'if (stock === 1)',
    poner: 'if (stock === 0)',
    verificar: verificarSingular,
  },
  {
    prueba: 'F14',
    nombre: 'celular OK por formato de 10 dígitos en vez de normalizarTelefono',
    buscar: 'normalizarTelefono(texto) !== null',
    poner: '/^\\d{10}$/.test(texto)',
    verificar: verificarTelefono,
  },
  {
    prueba: 'F17',
    nombre: 'presupuesto de la nota con 250 en vez de 200',
    buscar: 'var disponible = 200 - (base.length + (base ? 3 : 0));',
    poner: 'var disponible = 250 - (base.length + (base ? 3 : 0));',
    verificar: verificarPresupuestoNota,
  },
  {
    prueba: 'F18',
    nombre: 'hora visible sin mirar el stock',
    buscar: 'return conStock && esEntero(d.cantidad) && d.cantidad <= stockDe(disponibilidad);',
    poner: 'return true;',
    verificar: verificarHoraVisible,
  },
  {
    prueba: 'F21',
    nombre: 'tipoWhatsapp pide comprobante sin hora actual',
    buscar: "if (!esNumero(ahoraMs) || ahoraMs >= recibo.vence_local) return 'NUEVO_VENCIDO';",
    poner: "if (esNumero(ahoraMs) && ahoraMs >= recibo.vence_local) return 'NUEVO_VENCIDO';",
    verificar: verificarFailClosed,
  },
  {
    prueba: 'F6',
    nombre: 'vistaRecibo pagable con reservado_hasta inválido',
    buscar: 'isoAMs(respuesta.reservado_hasta) === null || ',
    poner: '',
    verificar: verificarFailClosed,
  },
  {
    prueba: 'F6',
    nombre: 'pedir comprobante y foto sin llave',
    buscar: "if (bloque === 'PEDIR_DATOS' || bloque === 'FALLO') r.comprobante = { titulo: TEXTOS.pedirDatos, plazo: plazo, texto: '' };",
    poner: "if (bloque === 'PEDIR_DATOS' || bloque === 'FALLO') r.comprobante = { titulo: TEXTOS.comprobanteTitulo, plazo: plazo, texto: TEXTOS.comprobanteTexto };",
    verificar: verificarPagoSinLlave,
  },
  {
    prueba: 'F6',
    nombre: 'WhatsApp con la plantilla del comprobante sin llave',
    buscar: 'r.waGenerico = true;',
    poner: '',
    verificar: verificarPagoSinLlave,
  },
  {
    prueba: 'F22',
    nombre: 'horaVisible sin la guarda de la bandera',
    buscar: 'if (flagsEfectivos.hora === false) return false;',
    poner: '',
    verificar: verificarGuardaHora,
  },
  {
    prueba: 'F23',
    nombre: 'esFotoDataValida sin la expresión regular',
    buscar: "if (typeof src !== 'string' || !RE_FOTO.test(src)) return false;",
    poner: "if (typeof src !== 'string') return false;",
    verificar: verificarFotos,
  },
];

ROTURAS.forEach((r, i) => {
  test(r.prueba + ' rotura ' + (i + 1) + ' (' + r.nombre + '): la prueba la detecta', () => {
    assert.equal(LOGICA.split(r.buscar).length, 2, 'el fragmento a romper existe una sola vez');
    const mutante = cargar(LOGICA.split(r.buscar).join(r.poner));
    r.verificar(I);
    assert.throws(() => r.verificar(mutante), assert.AssertionError);
  });
});
