'use strict';

// Pruebas del panel de caja (contrato v10, §11.1 y §11.2; etapa 1A).
// Carga src/Dominio.js, RepoSheets.gs, Telegram.gs, Code.gs y Admin.gs en un
// contexto vm con hojas simuladas que cuentan (y pueden cortar) cada escritura.
// Las pruebas miran celdas y respuestas.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');
const FUENTE_ADMIN = fs.readFileSync(path.join(SRC, 'Admin.gs'), 'utf8');

// Columnas según contrato §2.
const ESQUEMA = {
  Config: ['clave', 'valor', 'descripcion'],
  Productos: ['producto_id', 'negocio_id', 'nombre', 'capacidad_oz', 'precio_cop', 'activo'],
  Insumos: ['insumo_id', 'negocio_id', 'nombre', 'unidad', 'costo_unitario_ref_cop', 'activo'],
  Lotes: ['coccion_check', 'envasar_check', 'lote_id', 'negocio_id', 'cocinado_en', 'vence_en', 'volumen_neto_ml', 'vasos_a_envasar', 'costo_total_lote_cop', 'nota', 'mensaje'],
  Movimientos: ['mov_id', 'negocio_id', 'creado_en', 'tipo', 'referencia_id', 'lote_id', 'pedido_id', 'cantidad', 'costo_cop', 'nota', 'req_id'],
  Pedidos: ['confirmar_check', 'verificado_check', 'entregar_check', 'cancelar_check', 'devuelto_check', 'pedido_id', 'cliente_nombre', 'resumen', 'total_calculado_cop', 'metodo_previsto', 'estado_pedido', 'estado_pago', 'mensaje', 'telefono', 'entrega_tipo', 'apto_torre', 'canal', 'creado_en', 'reservado_hasta', 'entregado_en', 'nota_cliente', 'alerta_enviada', 'idempotency_key', 'negocio_id', 'atendido_por'],
  Items: ['item_id', 'pedido_id', 'negocio_id', 'producto_id', 'cantidad', 'con_pasas', 'precio_unit_cop'],
  Pagos: ['pago_id', 'pedido_id', 'negocio_id', 'registrado_en', 'monto_cop', 'metodo_real', 'estado', 'referencia_manual'],
  Venta_rapida: ['listo_check', 'tipo', 'cantidad', 'cantidad_con_pasas', 'medio_pago', 'total_cop', 'hora', 'atendido_por', 'nota', 'procesado_en', 'mensaje', 'req_id'],
};

const TOKEN_DUENO = 'dueno-0123456789abcdef0123456789abcdef'; // 38 caracteres
const TOKEN_VENDEDOR = 'vende-fedcba9876543210fedcba9876543210'; // 38 caracteres
const REQ_1 = 'caja-0123456789abcdef0123456789abcdef';
const REQ_2 = 'caja-fedcba9876543210fedcba9876543210';

// --------------------------------------------------------------------------
// Hojas simuladas
// --------------------------------------------------------------------------

function crearHoja(nombre, encabezados, maxRows, reg) {
  const filas = [encabezados.slice()];
  for (let r = 1; r < maxRows; r++) filas.push(encabezados.map((h) => (h.endsWith('_check') ? false : '')));

  // Toda escritura pasa por aquí: se cuenta y, si toca, se corta ANTES de aplicarla.
  function escribir(aplicar) {
    reg.intentos++;
    if (reg.cortarEn > 0 && reg.intentos === reg.cortarEn) throw new Error('corte simulado');
    aplicar();
    reg.escrituras.push(nombre);
  }

  function rango(r1, c1, nf, nc) {
    return {
      getRow: () => r1,
      getColumn: () => c1,
      getNumRows: () => nf,
      getNumColumns: () => nc,
      getValues() {
        const out = [];
        for (let r = 0; r < nf; r++) {
          const fila = [];
          for (let c = 0; c < nc; c++) fila.push(filas[r1 - 1 + r][c1 - 1 + c]);
          out.push(fila);
        }
        return out;
      },
      setValues(m) {
        escribir(() => {
          for (let r = 0; r < nf; r++) for (let c = 0; c < nc; c++) filas[r1 - 1 + r][c1 - 1 + c] = m[r][c];
        });
      },
      getValue() { return filas[r1 - 1][c1 - 1]; },
      setValue(v) { escribir(() => { filas[r1 - 1][c1 - 1] = v; }); },
    };
  }

  return {
    _filas: filas,
    _encabezados: encabezados,
    getName: () => nombre,
    getLastColumn: () => encabezados.length,
    getMaxRows: () => filas.length,
    getRange: (r1, c1, nf, nc) => rango(r1, c1, nf == null ? 1 : nf, nc == null ? 1 : nc),
    _celda(col, filaNum) { return filas[filaNum - 1][encabezados.indexOf(col)]; },
    _ponerFila(filaNum, obj) {
      for (const k in obj) {
        const c = encabezados.indexOf(k);
        if (c >= 0) filas[filaNum - 1][c] = obj[k];
      }
    },
    // Filas de datos (2..max) como objetos.
    _objetos() {
      return filas.slice(1).map((f, i) => {
        const o = { _fila: i + 2 };
        encabezados.forEach((h, c) => { o[h] = f[c]; });
        return o;
      });
    },
  };
}

function crearLibro(reg, esquema, maxRows, filasPorHoja) {
  const hojas = {};
  for (const nombre in esquema) {
    const alto = filasPorHoja && filasPorHoja[nombre] ? filasPorHoja[nombre] : maxRows;
    hojas[nombre] = crearHoja(nombre, esquema[nombre], alto, reg);
  }
  return { _hojas: hojas, getSheetByName: (n) => hojas[n] || null };
}

// --------------------------------------------------------------------------
// Contexto vm con las APIs de Google simuladas
// --------------------------------------------------------------------------

function cargar(opciones) {
  opciones = opciones || {};
  const reg = { intentos: 0, escrituras: [], cortarEn: 0 };
  const ss = crearLibro(reg, opciones.esquema || ESQUEMA, opciones.maxRows || 40, opciones.filasPorHoja);
  const est = {
    openById: 0, tryLock: 0, release: 0, flush: 0,
    lockLibre: opciones.lockLibre !== false,
    errores: [], html: [],
  };
  const props = Object.assign({ SHEET_ID: 'libro-pruebas', ADMIN_TOKEN: TOKEN_DUENO, VENDEDOR_TOKEN: TOKEN_VENDEDOR }, opciones.props || {});
  for (const k of Object.keys(props)) if (props[k] === undefined) delete props[k];

  function salidaHtml(metodo, nombre) {
    const o = {
      metodo, nombre, tags: [], titulo: null,
      addMetaTag(n, v) { this.tags.push([n, v]); return this; },
      setTitle(t) { this.titulo = t; return this; },
    };
    est.html.push(o);
    return o;
  }

  const sandbox = {
    SpreadsheetApp: {
      openById() { est.openById++; if (opciones.libroRoto) throw new Error('Sheets caído'); return ss; },
      flush() { est.flush++; },
    },
    LockService: {
      getScriptLock() {
        return { tryLock() { est.tryLock++; return est.lockLibre; }, releaseLock() { est.release++; } };
      },
    },
    PropertiesService: {
      getScriptProperties() {
        return { getProperty(k) { return Object.prototype.hasOwnProperty.call(props, k) ? props[k] : null; } };
      },
    },
    UrlFetchApp: { fetch() { throw new Error('sin red en pruebas'); } },
    HtmlService: {
      createHtmlOutputFromFile(n) { return salidaHtml('createHtmlOutputFromFile', n); },
      createHtmlOutput(h) { return salidaHtml('createHtmlOutput', h); },
      createTemplateFromFile(n) { return salidaHtml('createTemplateFromFile', n); },
    },
    console: { error: (m) => est.errores.push(String(m)), log() {}, warn() {} },
    Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat, String, Number, Boolean, Array, Object, RegExp, Error,
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const archivo of ['Dominio.js', 'RepoSheets.gs', 'Telegram.gs', 'Code.gs']) {
    vm.runInContext(fs.readFileSync(path.join(SRC, archivo), 'utf8'), ctx, { filename: archivo });
  }
  vm.runInContext(opciones.fuenteAdmin || FUENTE_ADMIN, ctx, { filename: 'Admin.gs' });
  vm.runInContext('globalThis.Dominio = Dominio;', ctx, { filename: 'puente' });
  return { ctx, est, ss, reg };
}

// --------------------------------------------------------------------------
// Siembra y lectura
// --------------------------------------------------------------------------

const HORA = 3600000;

function sembrarBase(ss, opciones) {
  opciones = opciones || {};
  const ahora = Date.now();
  const cfg = Object.assign({
    acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30,
    inicio_sistema: new Date(ahora - 24 * HORA), llave_pago: '@llave-de-prueba', titular_llave: 'Titular de Prueba',
  }, opciones.config || {});
  let f = 2;
  for (const k in cfg) ss._hojas.Config._ponerFila(f++, { clave: k, valor: cfg[k] });
  ss._hojas.Productos._ponerFila(2, { producto_id: 'MEDIANO', negocio_id: 'arroz-2026', nombre: 'Vaso mediano', capacidad_oz: 12, precio_cop: 5000, activo: true });
  const lotes = opciones.lotes || [{ id: 'L-001', vasos: 5, venceH: 24 }];
  lotes.forEach((l, i) => {
    ss._hojas.Lotes._ponerFila(2 + i, { lote_id: l.id, negocio_id: 'arroz-2026', cocinado_en: new Date(ahora - HORA), vence_en: new Date(ahora + l.venceH * HORA), volumen_neto_ml: 9000, vasos_a_envasar: l.vasos, costo_total_lote_cop: 1000 });
    ss._hojas.Movimientos._ponerFila(2 + i, { mov_id: 'M-' + String(i + 1).padStart(4, '0'), negocio_id: 'arroz-2026', creado_en: new Date(ahora - HORA), tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: l.id, pedido_id: '', cantidad: l.vasos, costo_cop: '', nota: '' });
  });
}

function venta(cambios) {
  return Object.assign({
    req_id: REQ_1, tipo: 'VENTA', cantidad: 2, cantidad_con_pasas: 1, medio_pago: 'EFECTIVO',
    atendido_por: 'Ana María', nota: '',
  }, cambios || {});
}

// Llama a la función pública; nunca deja escapar la excepción (la devuelve).
function llamar(c, token, accion, datos) {
  try {
    return { valor: c.ctx.adminEjecutar(token, accion, datos), error: null };
  } catch (e) {
    return { valor: undefined, error: e };
  }
}

// Pone en cero los contadores (sirve entre llamadas que no deben escribir).
function reiniciar(c) {
  c.est.openById = 0; c.est.tryLock = 0; c.est.release = 0; c.est.flush = 0;
  c.reg.intentos = 0; c.reg.escrituras.length = 0;
}

function esFecha(v) { return Object.prototype.toString.call(v) === '[object Date]'; }

// Copia en objetos de este contexto (los del vm tienen otro Object.prototype).
function plano(v) { return JSON.parse(JSON.stringify(v)); }

function sinFechas(v, ruta) {
  ruta = ruta || 'respuesta';
  assert.ok(!esFecha(v), ruta + ' es un Date');
  if (v !== null && typeof v === 'object') for (const k of Object.keys(v)) sinFechas(v[k], ruta + '.' + k);
}

// Foto de todas las hojas (para comparar antes/después).
function foto(ss, nombres) {
  return (nombres || Object.keys(ss._hojas)).map((n) => n + ':' + JSON.stringify(
    ss._hojas[n]._filas.map((f) => f.map((x) => (esFecha(x) ? 'D:' + x.getTime() : x))))).join('|');
}

function filasCon(ss, hoja, col, valor) {
  return ss._hojas[hoja]._objetos().filter((o) => (typeof o[col] === 'string' ? o[col].trim() : o[col]) === valor);
}

function llenas(ss, hoja, clave) {
  return ss._hojas[hoja]._objetos().filter((o) => String(o[clave]).trim() !== '');
}

// --------------------------------------------------------------------------
// AD1: acceso
// --------------------------------------------------------------------------

function verificarAD1(fuenteAdmin) {
  assert.ok(TOKEN_DUENO.length >= 32 && TOKEN_VENDEDOR.length >= 32);
  const acciones = ['estado', 'anotar', 'compra', 'desconocida'];
  const datosDe = { estado: { atendido_por: 'Ana' }, anotar: venta(), compra: {}, desconocida: {} };
  const malos = [undefined, null, '', '   ', 123, {}, ['x'], 'corto',
    TOKEN_DUENO.slice(0, 31), TOKEN_DUENO.slice(0, -1) + 'X', TOKEN_DUENO + 'x', TOKEN_DUENO.toUpperCase(),
    TOKEN_VENDEDOR.slice(0, -1) + 'Y', TOKEN_VENDEDOR.slice(1)];
  const escenarios = [
    { nombre: 'claves bien configuradas, token ausente/corto/errado', props: {}, tokens: malos },
    { nombre: 'ADMIN_TOKEN sin definir', props: { ADMIN_TOKEN: undefined }, tokens: [TOKEN_DUENO].concat(malos) },
    { nombre: 'VENDEDOR_TOKEN sin definir', props: { VENDEDOR_TOKEN: undefined }, tokens: [TOKEN_VENDEDOR].concat(malos) },
    { nombre: 'ambas sin definir', props: { ADMIN_TOKEN: undefined, VENDEDOR_TOKEN: undefined }, tokens: [TOKEN_DUENO, TOKEN_VENDEDOR, '', undefined] },
    { nombre: 'propiedades vacías', props: { ADMIN_TOKEN: '', VENDEDOR_TOKEN: '   ' }, tokens: ['', '   ', TOKEN_DUENO] },
    { nombre: 'propiedades cortas', props: { ADMIN_TOKEN: 'corta-del-dueno', VENDEDOR_TOKEN: 'x'.repeat(31) }, tokens: ['corta-del-dueno', 'x'.repeat(31), 'x'.repeat(31) + ' '] },
  ];
  for (const esc of escenarios) {
    const c = cargar({ fuenteAdmin, props: esc.props });
    sembrarBase(c.ss);
    const antes = foto(c.ss);
    for (const token of esc.tokens) {
      for (const accion of acciones) {
        reiniciar(c);
        const r = llamar(c, token, accion, datosDe[accion]);
        const donde = esc.nombre + ' / token ' + JSON.stringify(token) + ' / ' + accion;
        assert.equal(r.error, null, donde + ': no debe lanzar');
        assert.equal(r.valor.ok, false, donde + ': ok');
        assert.equal(r.valor.datos, null, donde + ': datos');
        assert.equal(c.est.tryLock, 0, donde + ': sin candado');
        assert.equal(c.est.openById, 0, donde + ': sin openById');
        assert.equal(c.reg.intentos, 0, donde + ': sin escrituras');
        assert.equal(foto(c.ss), antes, donde + ': hojas intactas');
      }
    }
  }
  // Control: con la clave correcta cada rol sí entra (la prueba distingue).
  const c1 = cargar({ fuenteAdmin });
  sembrarBase(c1.ss);
  const r1 = llamar(c1, TOKEN_DUENO, 'estado', {});
  assert.equal(r1.error, null);
  assert.equal(r1.valor.ok, true);
  assert.equal(r1.valor.datos.rol, 'DUENO');
  const c2 = cargar({ fuenteAdmin, props: { ADMIN_TOKEN: undefined } });
  sembrarBase(c2.ss);
  const r2 = llamar(c2, TOKEN_VENDEDOR, 'estado', {});
  assert.equal(r2.error, null);
  assert.equal(r2.valor.datos.rol, 'VENDEDOR', 'sin ADMIN_TOKEN el vendedor sigue entrando como vendedor');
}

test('AD1: token ausente, corto, errado o propiedad sin definir: en todas las acciones y ambos roles, sin candado, sin openById ni escrituras', () => {
  verificarAD1();
});

test('AD1: la comparación de claves recorta espacios y no depende de dónde difiere', () => {
  const c = cargar();
  sembrarBase(c.ss);
  const r = llamar(c, '  ' + TOKEN_VENDEDOR + '\n', 'estado', {});
  assert.equal(r.valor.ok, true);
  assert.equal(r.valor.datos.rol, 'VENDEDOR');
  assert.equal(c.ctx.adminIgualesTiempoConstante_(TOKEN_DUENO, TOKEN_DUENO), true);
  assert.equal(c.ctx.adminIgualesTiempoConstante_(TOKEN_DUENO.slice(0, -1) + 'Z', TOKEN_DUENO), false);
  assert.equal(c.ctx.adminIgualesTiempoConstante_('Z' + TOKEN_DUENO.slice(1), TOKEN_DUENO), false);
  assert.equal(c.ctx.adminIgualesTiempoConstante_(TOKEN_DUENO, null), false);
  // Sin atajos: el código no compara con === ni usa indexOf sobre las claves.
  const cuerpo = /function adminIgualesTiempoConstante_[\s\S]*?\n\}/.exec(FUENTE_ADMIN)[0];
  assert.ok(!/dado\s*[!=]==?\s*esperado|esperado\s*[!=]==?\s*dado|indexOf/.test(cuerpo));
});

// --------------------------------------------------------------------------
// AD2: tabla cerrada de acciones y datos planos
// --------------------------------------------------------------------------

test('AD2: acción desconocida, constructor, __proto__ y no texto: rechazadas sin candado ni openById', () => {
  const acciones = ['desconocida', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf',
    'compra', 'insumos', 'ESTADO', ' estado', '', null, undefined, 7, {}, ['estado']];
  for (const token of [TOKEN_DUENO, TOKEN_VENDEDOR]) {
    for (const accion of acciones) {
      const c = cargar();
      sembrarBase(c.ss);
      const r = llamar(c, token, accion, {});
      const donde = 'acción ' + String(accion) + ' / ' + token.slice(0, 5);
      assert.equal(r.error, null, donde);
      assert.equal(r.valor.ok, false, donde);
      assert.equal(r.valor.mensaje, 'Acción no permitida.', donde);
      assert.equal(c.est.tryLock + c.est.openById + c.reg.intentos, 0, donde + ': sin candado, libro ni escrituras');
    }
  }
  // `datos` debe ser objeto plano; sin datos vale {}.
  class Raro { constructor() { this.atendido_por = 'Ana'; } }
  for (const datos of [[], 'texto', 5, true, new Date(), new Raro(), Object.create({ atendido_por: 'Ana' })]) {
    const c = cargar();
    sembrarBase(c.ss);
    const r = llamar(c, TOKEN_VENDEDOR, 'anotar', datos);
    assert.equal(r.valor.ok, false, 'datos ' + Object.prototype.toString.call(datos));
    assert.equal(r.valor.mensaje, 'Solicitud inválida.');
    assert.equal(c.est.tryLock + c.est.openById + c.reg.intentos, 0);
  }
  for (const datos of [undefined, null, Object.create(null)]) {
    const c = cargar();
    sembrarBase(c.ss);
    const r = llamar(c, TOKEN_VENDEDOR, 'estado', datos);
    assert.equal(r.valor.ok, true, 'estado sin datos');
    assert.equal(r.valor.datos.mi_efectivo_hoy, 0);
    assert.equal(c.est.tryLock, 0, 'estado no pide candado');
    assert.equal(c.est.openById, 1, 'openById una vez');
  }
});

// --------------------------------------------------------------------------
// AD3: candado ocupado y fallos de infraestructura
// --------------------------------------------------------------------------

test('AD3: candado ocupado: excepción saneada, sin openById ni escrituras; estado no necesita candado', () => {
  const c = cargar({ lockLibre: false });
  sembrarBase(c.ss);
  const antes = foto(c.ss);
  const r = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
  assert.ok(r.error, 'lanza');
  assert.equal(r.error.message, 'No sé si se guardó. Toca Reintentar; no se duplica.');
  assert.equal(c.est.tryLock, 1);
  assert.equal(c.est.release, 0, 'no libera un candado que no tomó');
  assert.equal(c.est.openById, 0);
  assert.equal(c.reg.intentos, 0);
  assert.equal(foto(c.ss), antes);
  for (const linea of c.est.errores) {
    for (const secreto of [TOKEN_VENDEDOR, TOKEN_DUENO, REQ_1, 'Ana María']) assert.ok(!linea.includes(secreto), 'el registro no incluye ' + secreto);
  }
  const e = llamar(c, TOKEN_VENDEDOR, 'estado', { atendido_por: 'Ana' });
  assert.equal(e.error, null);
  assert.equal(e.valor.ok, true);
  assert.equal(c.est.tryLock, 1, 'estado no pidió candado');

  // Fallo de Sheets con el candado tomado: excepción saneada, flush y liberación.
  const c2 = cargar({ libroRoto: true });
  const r2 = llamar(c2, TOKEN_DUENO, 'anotar', venta());
  assert.equal(r2.error.message, 'No sé si se guardó. Toca Reintentar; no se duplica.');
  assert.ok(!/Sheets|caído/.test(r2.error.message));
  assert.equal(c2.est.release, 1, 'libera el candado');
  assert.ok(c2.est.flush >= 1, 'flush antes de liberar');
  assert.ok(c2.est.errores.some((l) => /anotar/.test(l)), 'registra la acción');
  for (const linea of c2.est.errores) assert.ok(!linea.includes(TOKEN_DUENO) && !linea.includes(REQ_1));

  // Sin SHEET_ID: igual de saneado.
  const c3 = cargar({ props: { SHEET_ID: undefined } });
  const r3 = llamar(c3, TOKEN_DUENO, 'estado', {});
  assert.equal(r3.error.message, 'No sé si se guardó. Toca Reintentar; no se duplica.');
  assert.ok(!/SHEET_ID/.test(r3.error.message));
});

// --------------------------------------------------------------------------
// AD4 y AD5: una sola venta por req_id, también tras cortes
// --------------------------------------------------------------------------

const MSJ_FALLO = 'No sé si se guardó. Toca Reintentar; no se duplica.';

// Revisa celdas: una fila de Venta_rapida sellada, un pedido completo, sus Items,
// un Pago y las ENTREGA justas (venta de 2 vasos, 1 con pasas, en EFECTIVO).
function verificarVentaUnica(c, donde, lotesEsperados) {
  const ss = c.ss;
  const vr = filasCon(ss, 'Venta_rapida', 'req_id', REQ_1);
  assert.equal(vr.length, 1, donde + ': una fila con el req_id');
  const f = vr[0];
  assert.equal(f.listo_check, true, donde + ': listo_check');
  assert.ok(esFecha(f.procesado_en), donde + ': procesado_en');
  assert.ok(esFecha(f.hora) && f.hora.getTime() % 1000 === 0, donde + ': hora en segundos');
  assert.equal(f.total_cop, 10000, donde + ': total_cop');
  assert.equal(f.atendido_por, 'Ana María', donde + ': atendido_por en la fila');

  const pedidos = llenas(ss, 'Pedidos', 'pedido_id');
  assert.equal(pedidos.length, 1, donde + ': un pedido');
  const p = pedidos[0];
  assert.equal(p.pedido_id, 'P-0001', donde);
  assert.equal(p.canal, 'PRESENCIAL', donde);
  assert.equal(p.estado_pedido, 'ENTREGADO', donde);
  assert.equal(p.estado_pago, 'VERIFICADO', donde);
  assert.equal(p.metodo_previsto, 'EFECTIVO', donde);
  assert.equal(p.total_calculado_cop, 10000, donde);
  assert.equal(p.atendido_por, 'Ana María', donde + ': atendido_por guardado');
  assert.ok(esFecha(p.entregado_en), donde + ': entregado_en');
  assert.equal(p.idempotency_key, 'VR-' + f._fila + '-' + Math.floor(f.hora.getTime() / 1000), donde + ': clave VR');

  const items = llenas(ss, 'Items', 'item_id');
  assert.equal(items.length, 2, donde + ': dos Items (con y sin pasas)');
  assert.ok(items.every((i) => i.pedido_id === 'P-0001'), donde);
  assert.equal(items.reduce((s, i) => s + i.cantidad, 0), 2, donde + ': 2 vasos');
  assert.equal(items.filter((i) => i.con_pasas === true).reduce((s, i) => s + i.cantidad, 0), 1, donde + ': 1 con pasas');

  const pagos = llenas(ss, 'Pagos', 'pago_id');
  assert.equal(pagos.length, 1, donde + ': un pago');
  assert.equal(pagos[0].estado, 'VERIFICADO', donde);
  assert.equal(pagos[0].monto_cop, 10000, donde);
  assert.equal(pagos[0].metodo_real, 'EFECTIVO', donde);

  const entregas = filasCon(ss, 'Movimientos', 'tipo', 'ENTREGA');
  assert.equal(entregas.reduce((s, m) => s + m.cantidad, 0), -2, donde + ': ENTREGA por 2 vasos');
  assert.ok(entregas.every((m) => m.pedido_id === 'P-0001' && /^M-\d{4}$/.test(m.mov_id)), donde);
  assert.deepEqual(entregas.map((m) => m.lote_id), lotesEsperados, donde + ': un movimiento por lote (FEFO)');
  const ids = llenas(ss, 'Movimientos', 'mov_id').map((m) => m.mov_id);
  assert.equal(new Set(ids).size, ids.length, donde + ': mov_id sin repetir');
}

test('AD4: venta y reintento con el mismo req_id: una sola venta, misma respuesta, atendido_por guardado', () => {
  const c = cargar();
  sembrarBase(c.ss);
  const r1 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
  assert.equal(r1.error, null);
  sinFechas(r1.valor);
  const esperado = { ok: true, mensaje: 'Venta registrada.', datos: { pedido_id: 'P-0001', total_cop: 10000, stock_disponible: 3 } };
  assert.deepEqual(plano(r1.valor), esperado);
  assert.equal(c.est.tryLock, 1);
  assert.equal(c.est.release, 1);
  assert.equal(c.est.openById, 1, 'openById una vez');
  assert.ok(c.est.flush >= 1);

  // Reintento idéntico y reintento con otros datos: la fila se retoma, no se reescribe.
  const r2 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
  assert.deepEqual(plano(r2.valor), esperado);
  const r3 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0, medio_pago: 'LLAVE' }));
  assert.deepEqual(plano(r3.valor), esperado);
  verificarVentaUnica(c, 'AD4', ['L-001']);
  const fila = filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0];
  assert.equal(fila._fila, 2);
  assert.equal(fila.cantidad, 2);
  assert.equal(fila.cantidad_con_pasas, 1);
  assert.equal(fila.medio_pago, 'EFECTIVO');
  assert.equal(fila.mensaje, 'Venta registrada.');

  // El efectivo de hoy ya cuenta esta venta (sin distinguir mayúsculas).
  const e = llamar(c, TOKEN_VENDEDOR, 'estado', { atendido_por: '  ANA MARÍA ' });
  assert.equal(e.valor.datos.mi_efectivo_hoy, 10000);
  assert.equal(e.valor.datos.stock_disponible, 3);

  // Otro req_id es otra venta, en la siguiente fila libre.
  const r4 = llamar(c, TOKEN_DUENO, 'anotar', venta({ req_id: REQ_2, cantidad: 1, cantidad_con_pasas: 0, medio_pago: 'LLAVE', atendido_por: 'Beto' }));
  assert.deepEqual(plano(r4.valor), { ok: true, mensaje: 'Venta registrada.', datos: { pedido_id: 'P-0002', total_cop: 5000, stock_disponible: 2 } });
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_2)[0]._fila, 3);
  assert.equal(llenas(c.ss, 'Pedidos', 'pedido_id').length, 2);
});

test('AD5: corte en cada escritura (fila de Venta_rapida, hijas, cierre y sellado) y reintento: sin duplicados', () => {
  const lotes = [{ id: 'L-001', vasos: 1, venceH: 12 }, { id: 'L-002', vasos: 5, venceH: 24 }];
  const limpio = cargar();
  sembrarBase(limpio.ss, { lotes });
  const rl = llamar(limpio, TOKEN_VENDEDOR, 'anotar', venta());
  assert.equal(rl.error, null);
  const esperado = plano(rl.valor);
  assert.deepEqual(esperado.datos, { pedido_id: 'P-0001', total_cop: 10000, stock_disponible: 4 });
  verificarVentaUnica(limpio, 'sin corte', ['L-001', 'L-002']);
  const n = limpio.reg.intentos;
  const orden = limpio.reg.escrituras.slice();
  assert.ok(n >= 10, 'la venta hace ' + n + ' escrituras');
  assert.equal(orden[0], 'Venta_rapida', 'primero la fila del panel');
  assert.equal(orden[n - 1], 'Venta_rapida', 'al final listo_check');
  for (const hoja of ['Pedidos', 'Items', 'Pagos', 'Movimientos']) assert.ok(orden.includes(hoja), 'escribe ' + hoja);

  for (let k = 1; k <= n; k++) {
    const donde = 'corte en la escritura ' + k + ' (' + orden[k - 1] + ')';
    const c = cargar();
    sembrarBase(c.ss, { lotes });
    c.reg.cortarEn = k;
    const r1 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
    assert.ok(r1.error, donde + ': lanza');
    assert.equal(r1.error.message, MSJ_FALLO, donde + ': mensaje saneado');
    assert.equal(c.est.release, 1, donde + ': libera el candado');
    assert.equal(c.reg.escrituras.length, k - 1, donde + ': se aplicaron solo las anteriores');
    // Mientras no quede sellada, listo_check sigue en FALSE (Resumen no cuenta doble).
    const fila = filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0];
    if (fila && !esFecha(fila.procesado_en)) assert.equal(fila.listo_check, false, donde + ': listo_check');

    c.reg.cortarEn = 0;
    const r2 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
    assert.equal(r2.error, null, donde + ': el reintento no lanza');
    assert.equal(r2.valor.ok, true, donde + ': ok');
    assert.deepEqual(plano(r2.valor.datos), esperado.datos, donde + ': misma venta');
    verificarVentaUnica(c, donde, ['L-001', 'L-002']);

    const antes = foto(c.ss);
    const r3 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
    assert.deepEqual(plano(r3.valor.datos), esperado.datos, donde + ': segundo reintento');
    assert.equal(foto(c.ss), antes, donde + ': el segundo reintento no cambia nada');
  }
});

// --------------------------------------------------------------------------
// AD6: sin stock
// --------------------------------------------------------------------------

const HOJAS_VENTA = ['Pedidos', 'Items', 'Pagos', 'Movimientos'];

test('AD6: venta sin stock: ni Pedidos ni Pagos ni Movimientos; listo_check falso; el reintento no duplica la fila', () => {
  const c = cargar();
  sembrarBase(c.ss, { lotes: [] });
  const antes = foto(c.ss, HOJAS_VENTA);
  const r = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r.error, null);
  assert.equal(r.valor.ok, false);
  assert.match(r.valor.mensaje, /stock/i);
  assert.deepEqual(plano(r.valor.datos), { pedido_id: null, total_cop: null, stock_disponible: 0 });
  assert.equal(foto(c.ss, HOJAS_VENTA), antes);
  const vr = filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1);
  assert.equal(vr.length, 1);
  assert.equal(vr[0].listo_check, false);
  assert.equal(vr[0].procesado_en, '');
  assert.equal(vr[0].total_cop, '');
  assert.equal(vr[0].mensaje, r.valor.mensaje, 'el motivo queda en la fila');

  const r2 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0 }));
  assert.deepEqual(plano(r2.valor), plano(r.valor));
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1).length, 1);
  assert.equal(foto(c.ss, HOJAS_VENTA), antes);

  // Los únicos vasos están apartados por un pedido web vigente: tampoco se venden.
  const c2 = cargar();
  sembrarBase(c2.ss, { lotes: [{ id: 'L-001', vasos: 2, venceH: 24 }] });
  c2.ss._hojas.Pedidos._ponerFila(2, {
    pedido_id: 'P-0001', canal: 'WEB', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', telefono: '3001234567',
    idempotency_key: 'web-0123456789abcdef', total_calculado_cop: 10000, resumen: '2 MEDIANO (sin pasas)',
    reservado_hasta: new Date(Date.now() + 20 * 60000), metodo_previsto: 'LLAVE',
  });
  c2.ss._hojas.Items._ponerFila(2, { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const antes2 = foto(c2.ss, HOJAS_VENTA);
  assert.equal(llamar(c2, TOKEN_VENDEDOR, 'estado', {}).valor.datos.stock_disponible, 0);
  const r3 = llamar(c2, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r3.valor.ok, false);
  assert.equal(foto(c2.ss, HOJAS_VENTA), antes2);
  assert.equal(filasCon(c2.ss, 'Venta_rapida', 'req_id', REQ_1)[0].listo_check, false);
});

test('AD6: el botón Sin stock solo anota la demanda (sin Pedidos, Pagos ni Movimientos) y sella la fila', () => {
  const c = cargar();
  sembrarBase(c.ss, { lotes: [] });
  const antes = foto(c.ss, HOJAS_VENTA);
  const r = llamar(c, TOKEN_VENDEDOR, 'anotar', { req_id: REQ_1, tipo: 'SIN_STOCK', cantidad: 3, cantidad_con_pasas: 2, medio_pago: 'EFECTIVO', atendido_por: 'Ana', nota: '' });
  assert.deepEqual(plano(r.valor), { ok: true, mensaje: 'Demanda sin stock registrada.', datos: { pedido_id: null, total_cop: null, stock_disponible: 0 } });
  assert.equal(foto(c.ss, HOJAS_VENTA), antes);
  const f = filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0];
  assert.equal(f.tipo, 'SIN_STOCK');
  assert.equal(f.cantidad, 3);
  assert.equal(f.cantidad_con_pasas, '', 'en SIN_STOCK no se escriben pasas');
  assert.equal(f.medio_pago, '', 'ni medio de pago');
  assert.equal(f.listo_check, true);
  assert.ok(esFecha(f.procesado_en));
});

// --------------------------------------------------------------------------
// AD7: permisos por rol
// --------------------------------------------------------------------------

function verificarAD7(fuenteAdmin) {
  const prohibidos = [
    { accion: 'anotar', datos: venta({ tipo: 'MUESTRA', cantidad: 1, cantidad_con_pasas: 0, medio_pago: '' }) },
    { accion: 'anotar', datos: venta({ tipo: 'MERMA', cantidad: 1, cantidad_con_pasas: 0, medio_pago: '', nota: 'se cayó' }) },
    { accion: 'anotar', datos: venta({ tipo: 'AJUSTE', cantidad: -1, cantidad_con_pasas: 0, medio_pago: '', nota: 'conteo' }) },
    { accion: 'anotar', datos: venta({ tipo: ' muestra ', cantidad: 1 }) },
    { accion: 'compra', datos: { req_id: REQ_1, insumo_id: 'LECHE', cantidad: 2, costo_total_cop: 9000, nota: '' } },
  ];
  // En 1A el dueño tampoco (MUESTRA, MERMA y compra llegan en 1B).
  for (const token of [TOKEN_VENDEDOR, TOKEN_DUENO]) {
    const c = cargar({ fuenteAdmin });
    sembrarBase(c.ss);
    const antes = foto(c.ss);
    for (const p of prohibidos) {
      reiniciar(c);
      const r = llamar(c, token, p.accion, p.datos);
      const donde = token.slice(0, 5) + ' / ' + p.accion + ' ' + (p.datos.tipo || '');
      assert.equal(r.error, null, donde + ': no lanza');
      assert.equal(r.valor.ok, false, donde + ': rechazado');
      assert.equal(c.est.tryLock, 0, donde + ': sin candado');
      assert.equal(c.est.openById, 0, donde + ': sin openById');
      assert.equal(c.reg.intentos, 0, donde + ': sin escrituras');
      assert.equal(foto(c.ss), antes, donde + ': hojas intactas');
    }
  }
  // Control: VENTA y SIN_STOCK sí pasan para el vendedor.
  const c = cargar({ fuenteAdmin });
  sembrarBase(c.ss);
  assert.equal(llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0 })).valor.ok, true);
  assert.equal(llamar(c, TOKEN_VENDEDOR, 'anotar', { req_id: REQ_2, tipo: 'SIN_STOCK', cantidad: 1, atendido_por: 'Ana' }).valor.ok, true);
}

test('AD7: el vendedor no puede MUESTRA, MERMA ni compra (y en 1A el dueño tampoco)', () => {
  verificarAD7();
});

// --------------------------------------------------------------------------
// AD8: columnas y datos
// --------------------------------------------------------------------------

test('AD8: si falta cualquier columna de Venta_rapida se rechaza sin escribir', () => {
  for (const col of ESQUEMA.Venta_rapida) {
    const esquema = Object.assign({}, ESQUEMA, { Venta_rapida: ESQUEMA.Venta_rapida.filter((h) => h !== col) });
    const c = cargar({ esquema });
    sembrarBase(c.ss);
    const antes = foto(c.ss);
    const r = llamar(c, TOKEN_VENDEDOR, 'anotar', venta());
    assert.equal(r.error, null, col);
    assert.equal(r.valor.ok, false, col);
    assert.ok(r.valor.mensaje.includes(col), 'el mensaje nombra ' + col);
    assert.equal(c.reg.intentos, 0, col + ': sin escrituras');
    assert.equal(foto(c.ss), antes, col);
    assert.equal(c.est.release, 1, col + ': libera el candado');
  }
});

test('AD8: req_id o atendido_por inválidos: nada escrito; nota recortada y blindada', () => {
  const reqMalos = [undefined, null, '', 'corto-123', 'a'.repeat(15), 'a'.repeat(65), '-' + 'a'.repeat(20),
    ' ' + REQ_1, REQ_1 + ' ', 'caja_0123456789abcdef', 'caja-0123456789abcdéf', 12345678901234567, { id: REQ_1 }];
  const nombresMalos = [undefined, null, '', '   ', 'A', ' A ', 'a'.repeat(21), '1Ana', 'Ana1', 'Ana_', '=Ana',
    'Ana-María', 'Ana.', "O'Neil", 'Ana\tMaría', 'Ana\nMaría', 'Æsa', 42, ['Ana']];
  const notasMalas = ['x'.repeat(201), '  ' + 'x'.repeat(201) + '  ', 5, true, { t: 'x' }];
  const c = cargar();
  sembrarBase(c.ss);
  const antes = foto(c.ss);
  const casos = []
    .concat(reqMalos.map((v) => ['req_id', v]))
    .concat(nombresMalos.map((v) => ['atendido_por', v]))
    .concat(notasMalas.map((v) => ['nota', v]))
    .concat([['cantidad', '2'], ['cantidad', NaN], ['cantidad', Infinity], ['cantidad', undefined],
      ['cantidad_con_pasas', '1'], ['medio_pago', 5], ['medio_pago', undefined]]);
  for (const [campo, valor] of casos) {
    reiniciar(c);
    const datos = venta();
    if (valor === undefined) delete datos[campo]; else datos[campo] = valor;
    const r = llamar(c, TOKEN_VENDEDOR, 'anotar', datos);
    const donde = campo + ' = ' + String(valor).slice(0, 30);
    assert.equal(r.error, null, donde);
    assert.equal(r.valor.ok, false, donde);
    assert.equal(c.est.tryLock + c.est.openById + c.reg.intentos, 0, donde + ': nada escrito');
  }
  assert.equal(foto(c.ss), antes);

  for (const n of ['Ana', 'Jo', 'José Ñuñez', 'Güendolín', 'ÁÉÍÓÚÜÑ áéíóúüñ', 'a'.repeat(20), '  Ana  ', 'Ana  María', 'Jose\u0301']) {
    assert.notEqual(c.ctx.adminNombreValido_(n), null, 'nombre válido: ' + n);
  }
  assert.equal(c.ctx.adminNombreValido_('Jose\u0301'), 'José', 'tilde compuesta se guarda en NFC');

  // De punta a punta: nota y nombre recortados; nota con fórmula blindada.
  const r = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ atendido_por: '  José Ñuñez ', nota: '  =1+1', cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r.valor.ok, true);
  const f = filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0];
  assert.equal(f.nota, "'=1+1");
  assert.equal(f.atendido_por, 'José Ñuñez');
  assert.equal(llenas(c.ss, 'Pedidos', 'pedido_id')[0].atendido_por, 'José Ñuñez');
  const r2 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ req_id: REQ_2, nota: '  ' + 'n'.repeat(200) + '  ', cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r2.valor.ok, true, 'nota de 200 tras recortar');
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_2)[0].nota, 'n'.repeat(200));
});

// --------------------------------------------------------------------------
// AD9: estado
// --------------------------------------------------------------------------

test('AD9: mi_efectivo_hoy por día de Bogotá (23:59 y 00:01), sin devueltos, sin mayúsculas, vacío = 0, total no numérico ignorado', () => {
  const T0 = Date.UTC(2027, 0, 10, 5, 0, 0); // 10-ene-2027 00:00 en Bogotá (UTC-5)
  const MIN = 60000;
  const c = cargar();
  sembrarBase(c.ss);
  const base = { canal: 'PRESENCIAL', estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', metodo_previsto: 'EFECTIVO', atendido_por: 'Ana' };
  const filas = [
    { pedido_id: 'P-0001', total_calculado_cop: 5000, entregado_en: new Date(T0 + MIN) },
    { pedido_id: 'P-0002', total_calculado_cop: 7000, entregado_en: new Date(T0 - MIN) },
    { pedido_id: 'P-0003', total_calculado_cop: 10000, entregado_en: new Date(T0 + 24 * HORA - MIN), atendido_por: '  ANA ' },
    { pedido_id: 'P-0004', total_calculado_cop: 20000, entregado_en: new Date(T0 + HORA), estado_pago: 'DEVUELTO' },
    { pedido_id: 'P-0005', total_calculado_cop: 30000, entregado_en: new Date(T0 + HORA), metodo_previsto: 'LLAVE' },
    { pedido_id: 'P-0006', total_calculado_cop: 40000, entregado_en: new Date(T0 + HORA), canal: 'WEB' },
    { pedido_id: 'P-0007', total_calculado_cop: '5.000', entregado_en: new Date(T0 + HORA) },
    { pedido_id: 'P-0008', total_calculado_cop: 50000, entregado_en: new Date(T0 + HORA), atendido_por: 'Beto' },
    { pedido_id: 'P-0009', total_calculado_cop: 60000, entregado_en: new Date(T0 + HORA), estado_pedido: '' },
    { pedido_id: 'P-0010', total_calculado_cop: 70000, entregado_en: new Date(T0 + 24 * HORA + MIN) },
    { pedido_id: 'P-0011', total_calculado_cop: 80000, entregado_en: '' },
  ];
  filas.forEach((f, i) => c.ss._hojas.Pedidos._ponerFila(2 + i, Object.assign({}, base, f)));
  const efectivo = (nombre, ahora) => {
    const r = c.ctx.adminEstado_(c.ss, 'VENDEDOR', { atendido_por: nombre }, ahora);
    sinFechas(r);
    return r.datos.mi_efectivo_hoy;
  };
  const A_0001 = T0 + MIN, A_2359 = T0 + 24 * HORA - MIN, M_0001 = T0 + 24 * HORA + MIN;
  assert.equal(efectivo('Ana', A_0001), 15000, '00:01: P-0001 y P-0003 (mismo día)');
  assert.equal(efectivo('Ana', A_2359), 15000, '23:59');
  assert.equal(efectivo('Ana', M_0001), 70000, '00:01 del día siguiente: solo P-0010');
  assert.equal(efectivo('Ana', T0 - MIN), 7000, '23:59 del día anterior: solo P-0002');
  assert.equal(efectivo('ana', A_2359), 15000);
  assert.equal(efectivo(' ANA ', A_2359), 15000);
  assert.equal(efectivo('Beto', A_2359), 50000);
  assert.equal(efectivo('', A_2359), 0);
  assert.equal(efectivo('   ', A_2359), 0);
  assert.equal(efectivo('Nadie', A_2359), 0);
});

test('AD9: estado del vendedor trae solo los campos de §11.2 (sin Date ni otros totales); stock inconsistente avisado', () => {
  const CAMPOS = ['llave_pago', 'mi_efectivo_hoy', 'pasas_activas', 'precio_cop', 'rol', 'stock_disponible', 'stock_inconsistente', 'titular_llave'];
  const c = cargar();
  sembrarBase(c.ss);
  const r = llamar(c, TOKEN_VENDEDOR, 'estado', { atendido_por: 'Ana' });
  sinFechas(r.valor);
  assert.deepEqual(plano(r.valor), {
    ok: true, mensaje: '', datos: {
      rol: 'VENDEDOR', stock_disponible: 5, precio_cop: 5000, pasas_activas: true, llave_pago: '@llave-de-prueba',
      titular_llave: 'Titular de Prueba', stock_inconsistente: false, mi_efectivo_hoy: 0,
    },
  });
  assert.equal(c.est.tryLock, 0, 'estado no pide candado');
  assert.equal(c.reg.intentos, 0, 'estado no escribe');
  const rd = llamar(c, TOKEN_DUENO, 'estado', {});
  assert.deepEqual(Object.keys(rd.valor.datos).sort(), CAMPOS);
  assert.equal(rd.valor.datos.rol, 'DUENO');

  // Movimiento MEDIANO sin lote_id.
  const c2 = cargar();
  sembrarBase(c2.ss);
  c2.ss._hojas.Movimientos._ponerFila(5, { mov_id: 'M-0009', tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: '', cantidad: -1 });
  const e2 = llamar(c2, TOKEN_VENDEDOR, 'estado', {}).valor.datos;
  assert.equal(e2.stock_inconsistente, true);
  assert.equal(e2.stock_disponible, 0);
  assert.equal(e2.precio_cop, 5000);

  // Item corrupto en un pedido que aparta.
  const c3 = cargar();
  sembrarBase(c3.ss);
  c3.ss._hojas.Pedidos._ponerFila(2, { pedido_id: 'P-0001', canal: 'WEB', estado_pedido: 'CONFIRMADO', estado_pago: 'PENDIENTE', idempotency_key: 'web-0123456789abcdef' });
  c3.ss._hojas.Items._ponerFila(2, { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 'dos', con_pasas: false, precio_unit_cop: 5000 });
  assert.equal(llamar(c3, TOKEN_VENDEDOR, 'estado', {}).valor.datos.stock_inconsistente, true);

  // Tienda web cerrada no es stock corrupto.
  const c4 = cargar();
  sembrarBase(c4.ss, { config: { acepta_pedidos: false } });
  const e4 = llamar(c4, TOKEN_VENDEDOR, 'estado', {}).valor.datos;
  assert.equal(e4.stock_inconsistente, false);
  assert.equal(e4.stock_disponible, 5);
});

// --------------------------------------------------------------------------
// AD10: filas escritas a mano
// --------------------------------------------------------------------------

test('AD10: filas escritas a mano en Venta_rapida (y una COMPRA sin mov_id) no se sobrescriben', () => {
  const c = cargar();
  sembrarBase(c.ss);
  const vr = c.ss._hojas.Venta_rapida;
  const ahora = Date.now();
  vr._ponerFila(2, { listo_check: true, tipo: 'VENTA', cantidad: 1, medio_pago: 'EFECTIVO', total_cop: 5000, hora: new Date(ahora - HORA), procesado_en: new Date(ahora - HORA), mensaje: 'Venta registrada.' });
  vr._ponerFila(3, { nota: 'apunte a mano' });
  vr._ponerFila(4, { cantidad: 0 });
  vr._ponerFila(5, { hora: new Date(ahora - 2 * HORA) });
  vr._ponerFila(6, { mensaje: 'Edita una casilla a la vez.' });
  vr._ponerFila(7, { tipo: 'SIN_STOCK', cantidad: 2, atendido_por: 'Beto' });
  vr._ponerFila(8, { req_id: 'otra-0123456789abcdef' });
  vr._ponerFila(9, { medio_pago: false });
  c.ss._hojas.Movimientos._ponerFila(3, { tipo: 'COMPRA', referencia_id: 'LECHE', cantidad: 2, costo_cop: 9000, nota: 'a mano' });
  const manuales = () => JSON.stringify(vr._filas.slice(1, 9)) + JSON.stringify(c.ss._hojas.Movimientos._filas[2]);
  const antes = manuales();

  const r = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r.valor.ok, true);
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0]._fila, 10, 'primera fila sin datos fuera de _check');
  assert.equal(manuales(), antes, 'filas a mano intactas');
  assert.equal(c.ss._hojas.Movimientos._celda('tipo', 3), 'COMPRA');
  assert.equal(filasCon(c.ss, 'Movimientos', 'tipo', 'ENTREGA')[0]._fila, 4, 'la ENTREGA salta la COMPRA');

  const r2 = llamar(c, TOKEN_VENDEDOR, 'anotar', venta({ req_id: REQ_2, cantidad: 1, cantidad_con_pasas: 0 }));
  assert.equal(r2.valor.ok, true);
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_2)[0]._fila, 11);
  assert.equal(manuales(), antes);
  assert.equal(filasCon(c.ss, 'Venta_rapida', 'req_id', REQ_1)[0].tipo, 'VENTA', 'la venta anterior tampoco se pisa');

  // Sin filas libres: rechazo con getMaxRows(), sin escribir.
  const c2 = cargar({ filasPorHoja: { Venta_rapida: 3 } });
  sembrarBase(c2.ss);
  c2.ss._hojas.Venta_rapida._ponerFila(2, { nota: 'a mano' });
  c2.ss._hojas.Venta_rapida._ponerFila(3, { nota: 'a mano' });
  const r3 = llamar(c2, TOKEN_VENDEDOR, 'anotar', venta());
  assert.equal(r3.valor.ok, false);
  assert.ok(r3.valor.mensaje.includes('3'), 'reporta getMaxRows()');
  assert.equal(c2.reg.intentos, 0);
});

// --------------------------------------------------------------------------
// AD11: doGet y superficie pública
// --------------------------------------------------------------------------

test('AD11: doGet sin argumentos sirve index y con vista=admin sirve admin (sin datos); ambas con viewport', () => {
  const casos = [
    [undefined, 'index'], [{}, 'index'], [{ parameter: {} }, 'index'], [{ parameter: { vista: 'ADMIN' } }, 'index'],
    [{ parameter: { vista: 'otra' } }, 'index'], [{ parameter: { vista: 'admin' } }, 'admin'],
  ];
  for (const [e, archivo] of casos) {
    const c = cargar();
    const salida = e === undefined ? c.ctx.doGet() : c.ctx.doGet(e);
    assert.equal(c.est.html.length, 1, JSON.stringify(e));
    const h = c.est.html[0];
    assert.equal(salida, h);
    assert.equal(h.metodo, 'createHtmlOutputFromFile', 'sin plantilla ni datos');
    assert.equal(h.nombre, archivo, JSON.stringify(e));
    assert.deepEqual(plano(h.tags), [['viewport', 'width=device-width, initial-scale=1']]);
    assert.equal(c.est.openById, 0, 'doGet no abre el libro');
  }
});

test('AD11: Admin.gs no expone funciones públicas, no registra tokens ni datos y adminEjecutar solo delega', () => {
  const publicas = (txt) => (txt.match(/^function\s+[A-Za-z0-9_]+/gm) || []).map((s) => s.replace(/^function\s+/, '')).filter((n) => !n.endsWith('_'));
  assert.deepEqual(publicas(FUENTE_ADMIN), []);
  const code = fs.readFileSync(path.join(SRC, 'Code.gs'), 'utf8');
  const cuerpo = /function adminEjecutar\(token, accion, datos\) \{([\s\S]*?)\n\}/.exec(code)[1].trim();
  assert.equal(cuerpo, 'return adminDespachar_(token, accion, datos);');
  const codigo = FUENTE_ADMIN.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.ok(!/openById|appendRow|getLastRow/.test(codigo), 'usa codeAbrirLibro_ y nunca appendRow/getLastRow');
  assert.equal((codigo.match(/tryLock\(10000\)/g) || []).length, 1);
  const registros = codigo.match(/console\.[a-z]+\([^;]*;/g) || [];
  assert.equal(registros.length, 1);
  assert.ok(!/token|datos|\bd\./.test(registros[0]), 'el registro no incluye token ni datos');
});

// --------------------------------------------------------------------------
// Roturas: se quita la guarda en una copia en memoria de Admin.gs
// --------------------------------------------------------------------------

const ROTURAS = [
  {
    prueba: 'AD1', nombre: 'sin la guarda del token',
    buscar: 'if (rol === null) return adminRespuesta_(false, ADMIN_MSJ_ACCESO_, null);',
    verificar: verificarAD1,
  },
  {
    prueba: 'AD7', nombre: 'sin la guarda de tipos por rol',
    buscar: "if (permitidos.indexOf(tipo) === -1) return { ok: false, mensaje: 'Ese tipo no se puede anotar desde la caja.' };",
    verificar: verificarAD7,
  },
];

ROTURAS.forEach((r) => {
  test(r.prueba + ' rotura (' + r.nombre + '): la prueba la detecta', () => {
    assert.equal(FUENTE_ADMIN.split(r.buscar).length, 2, 'el fragmento existe una sola vez');
    const mutante = FUENTE_ADMIN.split(r.buscar).join('');
    assert.throws(() => r.verificar(mutante), assert.AssertionError);
  });
});
