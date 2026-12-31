'use strict';

// Pruebas del panel (src/admin.html, contrato v10 §11.4, parte Caja).
// Reglas estáticas del archivo y lógica pura de <script id="logica"> (objeto
// Caja) ejecutada en un contexto vm vacío. Los objetos del vm tienen otro
// Object.prototype: se comparan con plano().

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const { webcrypto } = require('node:crypto');

const SRC = path.join(__dirname, '..', 'src');
const HTML = fs.readFileSync(path.join(SRC, 'admin.html'), 'utf8');
const INDEX = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8');
const FUENTE_ADMIN = fs.readFileSync(path.join(SRC, 'Admin.gs'), 'utf8');

const SCRIPTS = [];
{
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(HTML)) !== null) SCRIPTS.push({ atributos: m[1].trim(), codigo: m[2] });
}
const LOGICA = SCRIPTS.length ? SCRIPTS[0].codigo : '';
const DOM = SCRIPTS.length > 1 ? SCRIPTS[1].codigo : '';
const ESTILO = (/<style>([\s\S]*?)<\/style>/.exec(HTML) || ['', ''])[1];

const C = vm.runInNewContext(LOGICA + '\n;Caja;', {});
// Validaciones del servidor (Admin.gs no necesita APIs de Google para esto).
const S = vm.runInNewContext(FUENTE_ADMIN + '\n;({ nombre: adminNombreValido_, reReq: ADMIN_RE_REQ_ID_ });', {});

function plano(v) { return JSON.parse(JSON.stringify(v)); }

function congelar(o) {
  if (o !== null && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) congelar(o[k]);
  }
  return o;
}

const ESTADO = congelar({
  rol: 'VENDEDOR', stock_disponible: 5, precio_cop: 5000, pasas_activas: true,
  llave_pago: '@llave-de-prueba', titular_llave: 'Titular de Prueba', stock_inconsistente: false, mi_efectivo_hoy: 15000,
});
function estado(cambios) { return Object.assign({}, ESTADO, cambios || {}); }

const TOKEN = 'vende-fedcba9876543210fedcba9876543210';
const REQ = 'caja-0123456789abcdef0123456789abcdef';
const MSJ_RED = 'No sé si se guardó. Toca Reintentar; no se duplica.';

// Aplica una serie de toques desde la pantalla inicial.
function tocar(toques, e) {
  let ui = C.uiInicial();
  for (const t of toques) ui = C.pulsar(ui, t, e);
  return ui;
}

// --------------------------------------------------------------------------
// AD11: reglas estáticas de §11.4
// --------------------------------------------------------------------------

test('AD11 estática: un archivo, logica pura + DOM, sin construcciones prohibidas, CDN ni datos privados fijos', () => {
  assert.equal(SCRIPTS.length, 2, 'dos scripts');
  assert.equal(SCRIPTS[0].atributos, 'id="logica"');
  assert.equal(SCRIPTS[1].atributos, '');
  const prohibidos = [
    [/innerHTML/, 'innerHTML'], [/outerHTML/, 'outerHTML'], [/insertAdjacentHTML/, 'insertAdjacentHTML'],
    [/document\s*\.\s*write/, 'document.write'], [/\beval\s*\(/, 'eval'], [/\bnew\s+Function\b/, 'new Function'],
    [/\bFunction\s*\(/, 'Function('], [/Math\s*\.\s*random/, 'Math.random'], [/\bfetch\s*\(/, 'fetch'],
    [/XMLHttpRequest/, 'XMLHttpRequest'], [/`/, 'comillas invertidas'], [/<\?/, 'scriptlet de plantilla'],
    [/<link\b/i, '<link'], [/@import/i, '@import'], [/url\s*\(/i, 'url('], [/<img\b/i, '<img'], [/<iframe\b/i, '<iframe'],
    [/<script\b[^>]*\bsrc\s*=/i, '<script src>'], [/https?:\/\//i, 'URL externa / CDN'], [/\/\/[a-z0-9.-]+\.[a-z]{2,}\//i, 'URL sin esquema'],
  ];
  for (const [re, nombre] of prohibidos) assert.ok(!re.test(HTML), 'admin.html contiene ' + nombre);
  for (const palabra of ['window', 'document', 'google', 'localStorage', 'navigator', 'setTimeout', 'setInterval', 'crypto']) {
    assert.ok(!new RegExp('\\b' + palabra + '\\b').test(LOGICA), 'logica menciona ' + palabra);
  }
  assert.ok(!/Date\s*\.\s*now/.test(LOGICA) && !/new\s+Date\s*\(/.test(LOGICA), 'logica sin reloj');
  assert.match(LOGICA, /const Caja\b/);

  // Datos privados fijos: ni la dirección de recogida, ni teléfonos, ni claves.
  const recoger = /var RECOGER_DIRECCION = '([^']+)'/.exec(INDEX)[1];
  for (const fragmento of [recoger, 'Torre 8', 'apto 105', 'RECOGER_DIRECCION']) {
    assert.ok(!HTML.includes(fragmento), 'admin.html contiene ' + fragmento);
  }
  assert.ok(!/\b3\d{9}\b/.test(HTML.replace(/\s/g, '')), 'sin celulares');
  const largas = (HTML.match(/[A-Za-z0-9_-]{32,}/g) || []).filter((s) => /[A-Za-z0-9]/.test(s));
  assert.deepEqual(largas, [], 'sin cadenas con forma de clave');
  assert.ok(!/ADMIN_TOKEN|VENDEDOR_TOKEN|SHEET_ID|TELEGRAM/.test(HTML), 'sin nombres de propiedades');
  assert.ok(!/@[A-Za-z0-9]/.test(HTML.replace(/@media/g, '')), 'sin llaves de pago fijas');

  // Solo textContent / createElement para pintar; el servidor solo por adminEjecutar.
  const llamadas = DOM.match(/\.adminEjecutar\(/g) || [];
  assert.equal(llamadas.length, 2, 'estado y anotar');
  assert.equal((DOM.match(/google\.script\.run/g) || []).length, 2);
  assert.ok(!/\.(obtenerDisponibilidad|crearPedido|alEditar)\(/.test(DOM));
  assert.match(DOM, /C\.generarReqId\(window\.crypto\)/);
  assert.match(DOM, /textContent/);
});

test('AD11 estática: paleta y tipografía de index.html, sin colores hex nuevos; botones y campos grandes', () => {
  const tokens = new Set((INDEX.match(/#[0-9A-Fa-f]{3,8}\b/g) || []).map((h) => h.toUpperCase()));
  const usados = (HTML.match(/#[0-9A-Fa-f]{3,8}\b/g) || []).map((h) => h.toUpperCase());
  assert.ok(usados.length > 0);
  for (const h of usados) assert.ok(tokens.has(h), 'color nuevo: ' + h);
  assert.match(ESTILO, /--fuente-cuerpo: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;/);
  assert.match(ESTILO, /--fuente-titulo: Georgia, 'Palatino Linotype', Cambria, serif;/);
  // Fuera de :root no se escriben colores sueltos.
  const sinRoot = ESTILO.replace(/:root\s*\{[\s\S]*?\}/, '');
  assert.ok(!/#[0-9A-Fa-f]{3,8}\b/.test(sinRoot), 'colores solo como var(--token)');

  const regla = (selector) => {
    const m = new RegExp('(^|\\n)' + selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}').exec(ESTILO);
    assert.ok(m, 'existe la regla ' + selector);
    return m[2];
  };
  const px = (cuerpo, prop) => Number((new RegExp(prop + ':\\s*(\\d+)px').exec(cuerpo) || [0, 0])[1]);
  for (const [sel, min] of [['.cantidad', 56], ['.boton', 48], ['.boton-grande', 64], ['.boton-enlace', 44]]) {
    assert.ok(px(regla(sel), 'min-height') >= min, sel + ' alto >= ' + min);
  }
  assert.ok(px(regla('.boton-contador'), 'height') >= 48, '.boton-contador alto');
  assert.ok(px(regla('input[type="text"], input[type="password"], textarea'), 'font-size') >= 16, 'campos >= 16px');
  assert.match(regla('.dato-grande'), /font-variant-numeric: tabular-nums/);
});

test('AD11 estática: textos fijos de la caja y localStorage siempre dentro de try/catch', () => {
  const visibles = HTML.replace(/<script\b[\s\S]*?<\/script>/gi, '');
  for (const texto of ['¿Viene por un pedido? No lo vendas aquí; avisa a Andrés.', 'Tu efectivo de hoy', 'vasos disponibles',
    '+ nota', 'Sin stock', 'Efectivo', 'Llave', 'Salir', 'Reintentar', 'Con pasas']) {
    assert.ok(visibles.includes(texto), 'falta el texto: ' + texto);
  }
  assert.equal(C.TEXTOS.errorRed, MSJ_RED);
  assert.equal(C.TEXTOS.botonLlave, 'Ya vi el comprobante');
  for (const n of [1, 2, 3, 4]) assert.ok(visibles.includes('data-cantidad="' + n + '"'), 'botón ' + n);
  assert.match(visibles, /id="mas"[^>]*>\+</);

  const lineas = DOM.split('\n').filter((l) => l.includes('localStorage'));
  assert.ok(lineas.length >= 2);
  for (const l of lineas) assert.match(l.trim(), /^try \{.*\} catch \(e\) \{.*\}$/, l.trim());
  assert.equal(C.LIMITE_ESPERA_MS, 25000);
});

// --------------------------------------------------------------------------
// Lógica de la caja
// --------------------------------------------------------------------------

test('AF1 req_id: crypto.getRandomValues, formato del servidor, nunca sin cripto', () => {
  let llamadas = 0;
  const cripto = { getRandomValues(a) { llamadas++; return webcrypto.getRandomValues(a); } };
  const vistos = new Set();
  for (let i = 0; i < 50; i++) {
    const id = C.generarReqId(cripto);
    assert.match(id, /^caja-[0-9a-f]{32}$/);
    assert.ok(S.reReq.test(id), 'el servidor lo acepta');
    vistos.add(id);
  }
  assert.equal(llamadas, 50);
  assert.equal(vistos.size, 50);
  assert.equal(C.generarReqId(null), null);
  assert.equal(C.generarReqId({}), null);
  assert.equal(C.generarReqId({ getRandomValues() { throw new Error('no'); } }), null);
});

test('AF2 una venta de 1 vaso en efectivo: 2 toques y la confirmación', () => {
  const toques = [{ tipo: 'CANTIDAD', valor: 1 }, { tipo: 'METODO', valor: 'EFECTIVO' }];
  const ui = tocar(toques, ESTADO);
  assert.equal(toques.length, 2);
  const barra = C.vistaConfirmacion(ui, ESTADO);
  assert.deepEqual(plano(barra), {
    visible: true, titulo: '¿Confirmas la venta?', linea: '1 vaso · $5.000 · Efectivo', detalle: 'Sin pasas',
    llave: '', titular: '', ayuda: '', boton: 'Confirmar venta',
  });
  // Mientras se confirma, los demás toques no cambian nada; "Volver" cierra la barra.
  assert.deepEqual(plano(C.pulsar(ui, { tipo: 'CANTIDAD', valor: 3 }, ESTADO)), plano(ui));
  assert.equal(C.vistaConfirmacion(C.pulsar(ui, { tipo: 'VOLVER' }, ESTADO), ESTADO).visible, false);
  // El tercer toque (confirmar) arma exactamente esto; el total lo calcula el servidor.
  assert.deepEqual(plano(C.armarAnotar(ui, ' Ana ', REQ)), {
    req_id: REQ, tipo: 'VENTA', cantidad: 1, cantidad_con_pasas: 0, medio_pago: 'EFECTIVO', atendido_por: 'Ana', nota: '',
  });
  assert.equal(C.armarAnotar(C.uiInicial(), 'Ana', REQ), null, 'sin confirmar no hay envío');
  assert.equal(C.armarAnotar(ui, 'A', REQ), null, 'nombre inválido');
  assert.equal(C.armarAnotar(ui, 'Ana', 'corto'), null, 'req_id inválido');
  // Total en vivo, solo informativo.
  const v = C.vistaCaja(ESTADO, tocar([{ tipo: 'CANTIDAD', valor: 3 }], ESTADO));
  assert.equal(v.total, '$15.000');
  assert.equal(v.cantidadTexto, '3 vasos');
  assert.equal(v.stock, '5');
  assert.equal(v.efectivo, '$15.000');
});

test('AF3 no deja vender más de lo disponible; "+" pasa de 4 solo si hay stock', () => {
  const e2 = estado({ stock_disponible: 2 });
  const ui3 = tocar([{ tipo: 'CANTIDAD', valor: 3 }], e2);
  const v = C.vistaCaja(e2, ui3);
  assert.equal(v.puedeVender, false);
  assert.equal(v.motivo, 'Solo quedan 2 vasos.');
  assert.equal(C.pulsar(ui3, { tipo: 'METODO', valor: 'EFECTIVO' }, e2).confirmando, '');
  assert.equal(C.vistaCaja(estado({ stock_disponible: 1 }), ui3).motivo, 'Solo queda 1 vaso.');
  assert.equal(C.pulsar(ui3, { tipo: 'SIN_STOCK' }, e2).confirmando, 'SIN_STOCK', 'Sin stock sí');

  const e6 = estado({ stock_disponible: 6 });
  let ui = tocar([{ tipo: 'CANTIDAD', valor: 4 }, { tipo: 'MAS' }, { tipo: 'MAS' }, { tipo: 'MAS' }], e6);
  assert.equal(ui.cantidad, 6, 'tope en el stock');
  assert.equal(C.vistaCaja(e6, ui).masActivo, false);
  assert.equal(C.vistaCaja(e6, ui).masSeleccionado, true);
  ui = tocar([{ tipo: 'CANTIDAD', valor: 4 }, { tipo: 'MAS' }], e2);
  assert.equal(ui.cantidad, 4, 'con 2 en stock no pasa de 4');

  for (const [e, motivo] of [
    [estado({ stock_disponible: 0 }), 'No hay vasos disponibles. Si alguien quería, toca Sin stock.'],
    [estado({ stock_inconsistente: true, stock_disponible: 0 }), 'El inventario tiene un error. No vendas y avisa a Andrés.'],
    [estado({ precio_cop: 0 }), 'Falta el precio. No vendas y avisa a Andrés.'],
    [null, 'Cargando…'],
  ]) {
    const vista = C.vistaCaja(e, C.uiInicial());
    assert.equal(vista.puedeVender, false);
    assert.equal(vista.motivo, motivo);
    assert.equal(tocar([{ tipo: 'METODO', valor: 'LLAVE' }], e).confirmando, '');
  }

  // Si el stock baja mientras se confirma, la barra se cierra sola.
  const confirmando = tocar([{ tipo: 'CANTIDAD', valor: 3 }, { tipo: 'METODO', valor: 'EFECTIVO' }], ESTADO);
  assert.equal(confirmando.confirmando, 'VENTA');
  assert.equal(C.ajustarUi(confirmando, e2).confirmando, '');
});

test('AF4 pasas: empiezan en 0, no pasan de la cantidad y se ocultan si pasas_activas es falso', () => {
  let ui = tocar([{ tipo: 'CANTIDAD', valor: 2 }, { tipo: 'PASAS_MAS' }, { tipo: 'PASAS_MAS' }, { tipo: 'PASAS_MAS' }], ESTADO);
  assert.equal(C.uiInicial().pasas, 0);
  assert.equal(ui.pasas, 2);
  ui = C.pulsar(ui, { tipo: 'CANTIDAD', valor: 1 }, ESTADO);
  assert.equal(ui.pasas, 1, 'baja con la cantidad');
  ui = C.pulsar(ui, { tipo: 'METODO', valor: 'EFECTIVO' }, ESTADO);
  assert.equal(C.vistaConfirmacion(ui, ESTADO).detalle, '1 con pasas');
  assert.equal(C.armarAnotar(ui, 'Ana', REQ).cantidad_con_pasas, 1);

  const sinPasas = estado({ pasas_activas: false });
  const v = C.vistaCaja(sinPasas, ui);
  assert.equal(v.pasasVisible, false);
  const ui2 = tocar([{ tipo: 'CANTIDAD', valor: 2 }, { tipo: 'PASAS_MAS' }, { tipo: 'METODO', valor: 'EFECTIVO' }], sinPasas);
  assert.equal(ui2.pasas, 0);
  assert.equal(C.vistaConfirmacion(ui2, sinPasas).detalle, '');
  assert.equal(C.armarAnotar(ui2, 'Ana', REQ).cantidad_con_pasas, 0);
});

test('AF5 "Sin stock" envía la cantidad seleccionada (o 1), con confirmación y sin cobro', () => {
  const ui1 = tocar([{ tipo: 'SIN_STOCK' }], estado({ stock_disponible: 0 }));
  assert.deepEqual(plano(C.vistaConfirmacion(ui1, estado({ stock_disponible: 0 }))), {
    visible: true, titulo: '¿Anotar que no había vasos?', linea: 'Sin stock · 1 vaso', detalle: '', llave: '', titular: '',
    ayuda: 'Solo se anota lo que te pidieron; no se cobra nada.', boton: 'Anotar sin stock',
  });
  assert.deepEqual(plano(C.armarAnotar(ui1, 'Ana', REQ)), {
    req_id: REQ, tipo: 'SIN_STOCK', cantidad: 1, cantidad_con_pasas: 0, medio_pago: '', atendido_por: 'Ana', nota: '',
  });
  const ui3 = tocar([{ tipo: 'CANTIDAD', valor: 3 }, { tipo: 'PASAS_MAS' }, { tipo: 'SIN_STOCK' }], ESTADO);
  assert.deepEqual(plano(C.armarAnotar(ui3, 'Ana', REQ)), {
    req_id: REQ, tipo: 'SIN_STOCK', cantidad: 3, cantidad_con_pasas: 0, medio_pago: '', atendido_por: 'Ana', nota: '',
  });
});

test('AF6 con Llave la barra muestra llave y titular y el botón dice "Ya vi el comprobante"; nota tras "+ nota"', () => {
  const ui = tocar([{ tipo: 'CANTIDAD', valor: 2 }, { tipo: 'METODO', valor: 'LLAVE' }], ESTADO);
  assert.deepEqual(plano(C.vistaConfirmacion(ui, ESTADO)), {
    visible: true, titulo: '¿Confirmas la venta?', linea: '2 vasos · $10.000 · Llave', detalle: 'Sin pasas',
    llave: '@llave-de-prueba', titular: 'Titular de Prueba',
    ayuda: 'Revisa que el comprobante sea a esta llave y por este total.', boton: 'Ya vi el comprobante',
  });
  const sinLlave = estado({ llave_pago: '   ' });
  const b = C.vistaConfirmacion(tocar([{ tipo: 'METODO', valor: 'LLAVE' }], sinLlave), sinLlave);
  assert.equal(b.llave, '');
  assert.equal(b.titular, '', 'sin llave no se muestra el titular suelto');
  assert.equal(b.boton, 'Ya vi el comprobante');

  // La nota está oculta hasta tocar "+ nota"; se envía recortada.
  assert.equal(C.vistaCaja(ESTADO, C.uiInicial()).notaAbierta, false);
  const conNota = tocar([{ tipo: 'ABRIR_NOTA' }, { tipo: 'NOTA', valor: '  sin canela  ' }, { tipo: 'METODO', valor: 'EFECTIVO' }], ESTADO);
  assert.equal(C.vistaCaja(ESTADO, conNota).notaAbierta, true);
  assert.equal(C.armarAnotar(conNota, 'Ana', REQ).nota, 'sin canela');
  const larga = tocar([{ tipo: 'NOTA', valor: 'x'.repeat(201) }, { tipo: 'METODO', valor: 'EFECTIVO' }], ESTADO);
  assert.equal(larga.confirmando, '', 'nota de más de 200 no se envía');
});

test('AF7 al terminar: número de venta, cobrado y cuántos quedan, en grande', () => {
  const venta = { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO' };
  assert.deepEqual(plano(C.vistaResultado({ ok: true, mensaje: 'Venta registrada.', datos: { pedido_id: 'P-0012', total_cop: 10000, stock_disponible: 3 } }, venta)), {
    tono: 'exito', titulo: 'Venta P-0012', cobrado: 'Cobrado $10.000 · Efectivo', quedan: 'Quedan 3 vasos',
  });
  assert.equal(C.vistaResultado({ ok: true, mensaje: '', datos: { pedido_id: 'P-0013', total_cop: 5000, stock_disponible: 1 } }, { tipo: 'VENTA', medio_pago: 'LLAVE' }).cobrado, 'Cobrado $5.000 · Llave');
  assert.equal(C.vistaResultado({ ok: true, mensaje: '', datos: { pedido_id: 'P-0013', total_cop: 5000, stock_disponible: 1 } }, venta).quedan, 'Queda 1 vaso');
  assert.equal(C.vistaResultado({ ok: true, mensaje: '', datos: { pedido_id: 'P-0014', total_cop: 1234567, stock_disponible: 0 } }, venta).quedan, 'No quedan vasos');
  assert.equal(C.vistaResultado({ ok: true, mensaje: '', datos: { pedido_id: 'P-0014', total_cop: 1234567, stock_disponible: 0 } }, venta).cobrado, 'Cobrado $1.234.567 · Efectivo');
  assert.deepEqual(plano(C.vistaResultado({ ok: true, mensaje: '', datos: { pedido_id: null, total_cop: null, stock_disponible: 0 } }, { tipo: 'SIN_STOCK', cantidad: 3 })), {
    tono: 'exito', titulo: 'Sin stock anotado', cobrado: '3 vasos sin vender', quedan: 'No quedan vasos',
  });
  assert.deepEqual(plano(C.vistaResultado({ ok: false, mensaje: ' No hay stock disponible para la venta. ', datos: null }, venta)), {
    tono: 'error', titulo: 'No hay stock disponible para la venta.', cobrado: '', quedan: '',
  });
  assert.equal(C.vistaResultado(null, venta), null);
});

test('AF8 error de red: "No sé si se guardó…"; con un pendiente solo se puede reintentar con la misma req_id', () => {
  const datos = C.armarAnotar(tocar([{ tipo: 'METODO', valor: 'EFECTIVO' }], ESTADO), 'Ana', REQ);
  const g = congelar(C.conPendiente(C.conAcceso({}, TOKEN, 'Ana'), datos));
  assert.equal(g.pendiente.req_id, REQ);
  // Con pendiente no se ve la caja ni el resultado: solo enviar o reintentar.
  for (const o of [{}, { hayEstado: true }, { hayEstado: true, hayResultado: true }]) {
    assert.equal(C.pantalla(g, o), 'REINTENTAR');
    assert.equal(C.pantalla(g, Object.assign({ enviando: true }, o)), 'ENVIANDO');
  }
  assert.deepEqual(plano(C.vistaPendiente(g, false)), { texto: MSJ_RED, resumen: 'Venta · 1 vaso · Efectivo', reintentar: true });
  assert.equal(C.vistaPendiente(g, true).reintentar, false);

  const ev = (respuesta, intento, vigente, reqId) => ({ respuesta, intento, intentoVigente: vigente, reqId: reqId || REQ });
  // Fallo, tiempo agotado o respuesta rara: conserva el mismo envío.
  for (const r of [null, undefined, 'x', {}, { ok: 'si' }]) {
    const res = C.aplicarRespuesta(g, ev(r, 1, 1));
    assert.equal(res.efecto, 'REINTENTAR');
    assert.deepEqual(plano(res.guardado.pendiente), plano(g.pendiente), 'misma req_id y mismos datos');
  }
  // Respuestas de intentos viejos u otra req_id: se ignoran.
  assert.equal(C.aplicarRespuesta(g, ev({ ok: true, mensaje: '', datos: {} }, 1, 2)).efecto, 'IGNORAR');
  assert.equal(C.aplicarRespuesta(g, ev({ ok: true, mensaje: '', datos: {} }, 2, 2, 'caja-ffffffffffffffffffffffffffffffff')).efecto, 'IGNORAR');
  // Cualquier respuesta del intento vigente borra el pendiente.
  const ok = C.aplicarRespuesta(g, ev({ ok: true, mensaje: 'Venta registrada.', datos: { pedido_id: 'P-0001', total_cop: 5000, stock_disponible: 4 } }, 2, 2));
  assert.equal(ok.efecto, 'RESULTADO');
  assert.equal(ok.guardado.pendiente, undefined);
  assert.equal(ok.enviado.req_id, REQ);
  assert.equal(ok.guardado.token, TOKEN, 'la clave sigue');
  const no = C.aplicarRespuesta(g, ev({ ok: false, mensaje: 'No hay stock disponible para la venta.', datos: null }, 3, 3));
  assert.equal(no.efecto, 'RECHAZO');
  assert.equal(no.guardado.pendiente, undefined);
  assert.equal(C.pantalla(no.guardado, { hayEstado: true }), 'CAJA');
});

test('AF9 navegador: solo token, atendido_por y envío pendiente; "Salir" borra la clave', () => {
  const datos = C.armarAnotar(tocar([{ tipo: 'SIN_STOCK' }], ESTADO), 'Ana', REQ);
  const g = C.conPendiente(C.conAcceso({}, '  ' + TOKEN + '  ', ' Ana '), datos);
  const texto = C.serializarGuardado(Object.assign({}, g, { extra: 'x', cliente_nombre: 'Pepa', telefono: '3001234567' }));
  assert.deepEqual(Object.keys(JSON.parse(texto)).sort(), ['atendido_por', 'pendiente', 'token']);
  assert.deepEqual(plano(C.leerGuardado(texto)), plano(g));
  assert.equal(C.leerGuardado(texto).token, TOKEN, 'clave recortada');
  for (const malo of ['', '{', 'null', '[]', '{"token":"corto","atendido_por":"1","pendiente":{"req_id":"x"}}']) {
    assert.deepEqual(plano(C.leerGuardado(malo)), {});
  }
  const fuera = C.sinToken(g);
  assert.equal(fuera.token, undefined);
  assert.equal(fuera.atendido_por, 'Ana', 'el nombre se conserva');
  assert.equal(C.pantalla(fuera, { hayEstado: true }), 'ENTRAR');
  assert.equal(C.serializarGuardado({}), null);

  assert.deepEqual(plano(C.validarEntrada('corta', 'A')), {
    ok: false, errores: { token: 'La clave tiene al menos 32 caracteres. Pídela a Andrés.', nombre: 'Escribe tu nombre: de 2 a 20 letras.' },
  });
  assert.equal(C.validarEntrada(TOKEN, 'Ana').ok, true);
  assert.equal(C.pantalla(C.conAcceso({}, TOKEN, 'Ana'), { verificando: true, hayEstado: true }), 'CARGANDO');

  // ok:false de `estado` vuelve a pedir la clave; un fallo de red no.
  assert.deepEqual(plano(C.clasificarEstado({ ok: false, mensaje: 'Clave no válida. Pídele la clave a Andrés.', datos: null })),
    { tipo: 'DENEGADO', mensaje: 'Clave no válida. Pídele la clave a Andrés.' });
  assert.equal(C.clasificarEstado(null).tipo, 'FALLO');
  assert.equal(C.clasificarEstado({ ok: true, mensaje: '', datos: { stock_disponible: '5' } }).tipo, 'FALLO');
  assert.deepEqual(plano(C.clasificarEstado({ ok: true, mensaje: '', datos: ESTADO })), { tipo: 'OK', estado: plano(ESTADO) });
});

test('AF10 el nombre se valida igual que en el servidor (tildes, ü y ñ)', () => {
  const nombres = ['Ana', 'Jo', 'José Ñuñez', 'Güendolín', 'ÁÉÍÓÚÜÑ áéíóúüñ', 'a'.repeat(20), '  Ana  ', 'Ana  María', 'Jose\u0301',
    '', ' ', 'A', 'a'.repeat(21), '1Ana', 'Ana1', 'Ana_', '=Ana', 'Ana-María', "O'Neil", 'Ana\tMaría', 'Æsa', 'Zoë'];
  for (const n of nombres) {
    assert.equal(C.nombreValido(n), S.nombre(n) !== null, 'mismo criterio para ' + JSON.stringify(n));
  }
  assert.equal(C.nombreValido('José Ñuñez'), true);
  assert.equal(C.nombreValido('Zoë'), false, 'ë no está en la lista del contrato');
  assert.equal(C.limpiarNombre('Jose\u0301'), 'José');
});

// --------------------------------------------------------------------------
// AF12: el script del DOM real con un document y google.script.run simulados
// --------------------------------------------------------------------------

function montarDom(almacenInicial) {
  const nodos = {};
  function nodo(id) {
    const escuchas = {};
    return {
      id, hidden: false, textContent: '', value: '', disabled: false, atributos: {},
      setAttribute(k, v) { this.atributos[k] = String(v); },
      getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.atributos, k) ? this.atributos[k] : null; },
      addEventListener(t, f) { (escuchas[t] = escuchas[t] || []).push(f); },
      focus() {},
      clic() { for (const f of escuchas.click || []) f({ currentTarget: this }); },
    };
  }
  const documento = {
    body: { classList: { toggle() {} } },
    visibilityState: 'visible',
    getElementById(id) { return nodos[id] || (nodos[id] = nodo(id)); },
    querySelectorAll(sel) {
      assert.equal(sel, '[data-cantidad]');
      return [1, 2, 3, 4].map((n) => {
        const b = documento.getElementById('cantidad-' + n);
        b.setAttribute('data-cantidad', String(n));
        return b;
      });
    },
    addEventListener() {},
  };
  const almacen = new Map(Object.entries(almacenInicial || {}));
  const llamadas = [];
  const temporizadores = [];
  const ventana = {
    localStorage: {
      getItem: (k) => (almacen.has(k) ? almacen.get(k) : null),
      setItem: (k, v) => { almacen.set(k, String(v)); },
      removeItem: (k) => { almacen.delete(k); },
    },
    setTimeout(f, ms) { temporizadores.push({ f, ms }); return temporizadores.length; },
    clearTimeout() {},
    crypto: webcrypto,
  };
  const google = {
    script: {
      get run() {
        const h = {};
        const cadena = {
          withSuccessHandler(f) { h.ok = f; return cadena; },
          withFailureHandler(f) { h.fallo = f; return cadena; },
          adminEjecutar(token, accion, datos) { llamadas.push({ token, accion, datos: plano(datos), ok: h.ok, fallo: h.fallo }); },
        };
        return cadena;
      },
    },
  };
  const ctx = vm.createContext({ window: ventana, document: documento, google });
  vm.runInContext(LOGICA, ctx, { filename: 'logica' });
  vm.runInContext(DOM, ctx, { filename: 'dom' });
  return { $: (id) => documento.getElementById(id), almacen, llamadas, temporizadores };
}

test('AF12 pantalla real: 1 vaso en efectivo con 2 toques + confirmación; error de red, Reintentar con la misma req_id y resultado en grande', () => {
  const p = montarDom({ arroz_caja_v1: JSON.stringify({ token: TOKEN, atendido_por: 'Ana' }) });
  const { $, llamadas, almacen } = p;
  assert.equal(llamadas.length, 1);
  assert.equal(llamadas[0].accion, 'estado');
  assert.equal(llamadas[0].token, TOKEN);
  assert.deepEqual(llamadas[0].datos, { atendido_por: 'Ana' });
  llamadas[0].ok(plano({ ok: true, mensaje: '', datos: ESTADO }));
  assert.equal($('caja').hidden, false);
  assert.equal($('stock').textContent, '5');
  assert.equal($('efectivo').textContent, '$15.000');

  $('cantidad-1').clic();
  $('boton-efectivo').clic();
  assert.equal($('barra').hidden, false, 'dos toques abren la confirmación');
  assert.equal($('barra-linea').textContent, '1 vaso · $5.000 · Efectivo');
  assert.equal($('barra-boton').textContent, 'Confirmar venta');
  assert.equal(llamadas.length, 1, 'aún no se envía nada');

  $('barra-boton').clic();
  assert.equal(llamadas.length, 2);
  const envio = llamadas[1];
  assert.equal(envio.accion, 'anotar');
  assert.match(envio.datos.req_id, /^caja-[0-9a-f]{32}$/);
  assert.deepEqual(envio.datos, { req_id: envio.datos.req_id, tipo: 'VENTA', cantidad: 1, cantidad_con_pasas: 0, medio_pago: 'EFECTIVO', atendido_por: 'Ana', nota: '' });
  assert.equal(JSON.parse(almacen.get('arroz_caja_v1')).pendiente.req_id, envio.datos.req_id, 'pendiente guardado antes de enviar');
  assert.equal($('pendiente').hidden, false);
  assert.equal($('reintentar').hidden, true, 'mientras envía no hay botones');
  assert.equal(p.temporizadores[p.temporizadores.length - 1].ms, 25000);

  envio.fallo(new Error('sin red'));
  assert.equal($('pendiente-texto').textContent, MSJ_RED);
  assert.equal($('reintentar').hidden, false);
  assert.equal($('caja').hidden, true, 'con pendiente solo se puede reintentar');
  assert.equal($('salir').hidden, true);

  $('reintentar').clic();
  assert.equal(llamadas.length, 3);
  assert.deepEqual(llamadas[2].datos, envio.datos, 'misma req_id y mismos datos');
  // Se agota el tiempo y luego llega la respuesta de ese mismo intento: vale.
  p.temporizadores[p.temporizadores.length - 1].f();
  assert.equal($('pendiente-texto').textContent, MSJ_RED);
  llamadas[2].ok({ ok: true, mensaje: 'Venta registrada.', datos: { pedido_id: 'P-0001', total_cop: 5000, stock_disponible: 4 } });
  assert.equal($('resultado').hidden, false);
  assert.equal($('resultado-titulo').textContent, 'Venta P-0001');
  assert.equal($('resultado-cobrado').textContent, 'Cobrado $5.000 · Efectivo');
  assert.equal($('resultado-quedan').textContent, 'Quedan 4 vasos');
  assert.equal(JSON.parse(almacen.get('arroz_caja_v1')).pendiente, undefined, 'pendiente borrado al recibir respuesta');
  assert.equal(llamadas[3].accion, 'estado', 'refresca vasos y efectivo');

  $('nueva').clic();
  assert.equal($('caja').hidden, false);
  $('salir').clic();
  assert.equal($('entrar').hidden, false);
  assert.deepEqual(JSON.parse(almacen.get('arroz_caja_v1')), { atendido_por: 'Ana' }, 'Salir borra la clave');
});

test('AF12 pantalla real: ok:false de estado vuelve a pedir la clave; un rechazo de venta se muestra sin perder la selección', () => {
  const p = montarDom({ arroz_caja_v1: JSON.stringify({ token: TOKEN, atendido_por: 'Ana' }) });
  p.llamadas[0].ok({ ok: false, mensaje: 'Clave no válida. Pídele la clave a Andrés.', datos: null });
  assert.equal(p.$('entrar').hidden, false);
  assert.equal(p.$('entrar-mensaje').textContent, 'Clave no válida. Pídele la clave a Andrés.');
  assert.equal(JSON.parse(p.almacen.get('arroz_caja_v1')).token, undefined);

  const q = montarDom({ arroz_caja_v1: JSON.stringify({ token: TOKEN, atendido_por: 'Ana' }) });
  q.llamadas[0].ok(plano({ ok: true, mensaje: '', datos: ESTADO }));
  q.$('cantidad-2').clic();
  q.$('boton-llave').clic();
  assert.equal(q.$('barra-boton').textContent, 'Ya vi el comprobante');
  assert.equal(q.$('barra-llave-texto').textContent, '@llave-de-prueba');
  q.$('barra-boton').clic();
  q.llamadas[1].ok({ ok: false, mensaje: 'No hay stock disponible para la venta.', datos: { pedido_id: null, total_cop: null, stock_disponible: 0 } });
  assert.equal(q.$('caja').hidden, false);
  assert.equal(q.$('rechazo').textContent, 'No hay stock disponible para la venta.');
  assert.equal(q.$('barra').hidden, true);
  assert.equal(q.$('cantidad-texto').textContent, '2 vasos', 'la selección sigue');
  assert.equal(JSON.parse(q.almacen.get('arroz_caja_v1')).pendiente, undefined);
});

test('AF11 las funciones puras no mutan sus argumentos', () => {
  const e = congelar(estado({ stock_disponible: 2 }));
  const ui = congelar(tocar([{ tipo: 'CANTIDAD', valor: 2 }, { tipo: 'PASAS_MAS' }], e));
  const acciones = [{ tipo: 'CANTIDAD', valor: 3 }, { tipo: 'MAS' }, { tipo: 'PASAS_MAS' }, { tipo: 'PASAS_MENOS' },
    { tipo: 'METODO', valor: 'LLAVE' }, { tipo: 'SIN_STOCK' }, { tipo: 'VOLVER' }, { tipo: 'ABRIR_NOTA' }, { tipo: 'NOTA', valor: 'x' }];
  for (const a of acciones) assert.doesNotThrow(() => C.pulsar(ui, congelar(Object.assign({}, a)), e));
  assert.doesNotThrow(() => C.ajustarUi(ui, congelar(estado({ stock_disponible: 0, pasas_activas: false }))));
  assert.doesNotThrow(() => C.vistaCaja(e, ui));
  assert.doesNotThrow(() => C.vistaConfirmacion(ui, e));
  const g = congelar(C.conPendiente(C.conAcceso({}, TOKEN, 'Ana'), C.armarAnotar(tocar([{ tipo: 'SIN_STOCK' }], e), 'Ana', REQ)));
  assert.doesNotThrow(() => C.sinToken(g));
  assert.doesNotThrow(() => C.conAcceso(g, TOKEN, 'Beto'));
  assert.doesNotThrow(() => C.aplicarRespuesta(g, congelar({ respuesta: { ok: true, mensaje: '', datos: {} }, reqId: REQ, intento: 1, intentoVigente: 1 })));
  assert.doesNotThrow(() => C.vistaResultado(congelar({ ok: true, mensaje: '', datos: { pedido_id: 'P-1', total_cop: 1, stock_disponible: 1 } }), congelar({ tipo: 'VENTA' })));
  assert.equal(g.pendiente.req_id, REQ);
  assert.equal(ui.cantidad, 2);
});
