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
  const nuevo = { estado_pedido: 'NUEVO' };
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
    I.textoWhatsapp(RECIBO),
    'Hola, te escribo por mi pedido P-0007: 2 MEDIANO (1 con pasas). Total: $10.000.'
  );
  assert.equal(I.textoWhatsapp(null), 'Hola, tengo una consulta sobre mi pedido de arroz con leche');
  const conPersonales = recibo({ cliente_nombre: 'Ana Pérez', telefono: '3009998877', apto_torre: 'Torre 2 apto 301' });
  const texto = I.textoWhatsapp(conPersonales);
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
  const errores = (d, dispo) => claves(I.validar(d, dispo === undefined ? DISP : dispo).errores);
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
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: ' Portería ' })), []);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha' })), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '' })), ['apto_torre']);
  igual(errores(datos({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería' }), disp({ puntos_encuentro: [] })), ['entrega_tipo']);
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
  assert.equal(vf.avisoStock, 'Quedan 1 vaso disponible. Si pides 2, TODO el pedido quedaría en lista de espera.');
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
    titulo: 'Arroz con leche de Ana', producto: 'Vaso mediano', capacidad: '12 oz', precio: '$5.000 por vaso',
  });
  igual(I.encabezado(disp({ nombre_venta: '   ', producto_nombre: '  Arroz  ', capacidad_oz: null }), false, false), {
    titulo: '', producto: 'Arroz', capacidad: '', precio: '$5.000 por vaso',
  });
  assert.equal(I.encabezado(disp({ capacidad_oz: '12' }), false, false).capacidad, '');
  igual(I.encabezado(null, true, false), { titulo: '', producto: '', capacidad: '', precio: '' });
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

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Portería' }), disp({ puntos_encuentro: [] }));
  igual(r.datos, d({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  igual(r.ajustes, ['El punto de encuentro ya no está disponible: cambiamos la entrega a recoger.']);

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Cancha' }), DISP);
  igual(r.datos, d({ entrega_tipo: 'RECOGER', apto_torre: '' }));
  assert.equal(r.ajustes.length, 1);

  r = I.ajustarFormulario(d({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '' }), DISP);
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
];

ROTURAS.forEach((r, i) => {
  test(r.prueba + ' rotura ' + (i + 1) + ' (' + r.nombre + '): la prueba la detecta', () => {
    assert.equal(LOGICA.split(r.buscar).length, 2, 'el fragmento a romper existe una sola vez');
    const mutante = cargar(LOGICA.split(r.buscar).join(r.poner));
    r.verificar(I);
    assert.throws(() => r.verificar(mutante), assert.AssertionError);
  });
});
