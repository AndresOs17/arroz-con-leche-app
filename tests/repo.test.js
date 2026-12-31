'use strict';

// Pruebas [R] — tests/repo.test.js (contrato v7).
// Carga src/Dominio.js, src/RepoSheets.gs, src/Telegram.gs y src/Code.gs en un
// contexto vm con simulaciones ligeras de las APIs de Google.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const SRC = path.join(__dirname, '..', 'src');

// --------------------------------------------------------------------------
// Mock de Spreadsheet en memoria
// --------------------------------------------------------------------------

function crearHojaMock(nombre, encabezados, maxRows) {
  // Matriz [fila][col] 0-based incluyendo la fila 1 de encabezados.
  const filas = [];
  filas.push(encabezados.slice());
  for (let r = 1; r < maxRows; r++) {
    filas.push(encabezados.map(() => ''));
  }
  const stats = { setValuesCalls: 0, getValuesCalls: 0, colReadCalls: 0 };

  function rango(r1, c1, nFilas, nCols) {
    return {
      getRow: () => r1,
      getColumn: () => c1,
      getNumRows: () => nFilas,
      getNumColumns: () => nCols,
      getValues() {
        stats.getValuesCalls++;
        // Lectura de una columna completa (una sola col, varias filas de datos).
        if (nCols === 1 && nFilas > 1) stats.colReadCalls++;
        const out = [];
        for (let r = 0; r < nFilas; r++) {
          const row = [];
          for (let c = 0; c < nCols; c++) row.push(filas[r1 - 1 + r][c1 - 1 + c]);
          out.push(row);
        }
        return out;
      },
      setValues(m) {
        stats.setValuesCalls++;
        for (let r = 0; r < nFilas; r++) {
          for (let c = 0; c < nCols; c++) filas[r1 - 1 + r][c1 - 1 + c] = m[r][c];
        }
      },
      getValue() { return filas[r1 - 1][c1 - 1]; },
      setValue(v) { filas[r1 - 1][c1 - 1] = v; },
    };
  }

  return {
    _nombre: nombre,
    _filas: filas,
    _stats: stats,
    _encabezados: encabezados,
    getName: () => nombre,
    getLastColumn: () => encabezados.length,
    getMaxRows: () => filas.length,
    getRange: (r1, c1, nFilas, nCols) => rango(r1, c1, nFilas == null ? 1 : nFilas, nCols == null ? 1 : nCols),
    // Helpers de prueba:
    _celda(colNombre, filaNum) {
      const c = encabezados.indexOf(colNombre);
      return filas[filaNum - 1][c];
    },
    _ponerFila(filaNum, obj) {
      for (const k in obj) {
        const c = encabezados.indexOf(k);
        if (c >= 0) filas[filaNum - 1][c] = obj[k];
      }
    },
  };
}

// Esquema de columnas por pestaña (según contrato §2).
const ESQUEMA = {
  Config: ['clave', 'valor', 'descripcion'],
  Productos: ['producto_id', 'negocio_id', 'nombre', 'capacidad_oz', 'precio_cop', 'activo'],
  Lotes: ['coccion_check', 'envasar_check', 'lote_id', 'negocio_id', 'cocinado_en', 'vence_en', 'volumen_neto_ml', 'vasos_a_envasar', 'costo_total_lote_cop', 'nota', 'mensaje'],
  Movimientos: ['mov_id', 'negocio_id', 'creado_en', 'tipo', 'referencia_id', 'lote_id', 'pedido_id', 'cantidad', 'costo_cop', 'nota'],
  Pedidos: ['confirmar_check', 'verificado_check', 'entregar_check', 'cancelar_check', 'devuelto_check', 'pedido_id', 'cliente_nombre', 'resumen', 'total_calculado_cop', 'metodo_previsto', 'estado_pedido', 'estado_pago', 'mensaje', 'telefono', 'entrega_tipo', 'apto_torre', 'canal', 'creado_en', 'reservado_hasta', 'entregado_en', 'nota_cliente', 'alerta_enviada', 'idempotency_key', 'negocio_id', 'atendido_por'],
  Items: ['item_id', 'pedido_id', 'negocio_id', 'producto_id', 'cantidad', 'con_pasas', 'precio_unit_cop'],
  Pagos: ['pago_id', 'pedido_id', 'negocio_id', 'registrado_en', 'monto_cop', 'metodo_real', 'estado', 'referencia_manual'],
  Venta_rapida: ['listo_check', 'tipo', 'cantidad', 'cantidad_con_pasas', 'medio_pago', 'total_cop', 'hora', 'atendido_por', 'nota', 'procesado_en', 'mensaje'],
};

function crearSSMock(maxRows) {
  maxRows = maxRows || 50;
  const hojas = {};
  for (const nombre in ESQUEMA) hojas[nombre] = crearHojaMock(nombre, ESQUEMA[nombre], maxRows);
  return {
    _hojas: hojas,
    getSheetByName: (n) => hojas[n] || null,
  };
}

// --------------------------------------------------------------------------
// Contexto vm con las APIs mockeadas
// --------------------------------------------------------------------------

function cargarContexto(opciones) {
  opciones = opciones || {};
  const estadoGlobal = {
    openByIdCalls: 0,
    ssActual: opciones.ss || crearSSMock(opciones.maxRows),
    lockDevuelve: opciones.lockDevuelve === undefined ? true : opciones.lockDevuelve,
    props: Object.assign({ SHEET_ID: 'id-libro', TELEGRAM_BOT_TOKEN: 'token-x', TELEGRAM_CHAT_ID: 'chat-x' }, opciones.props || {}),
    fetchRespuestas: opciones.fetchRespuestas || [],
    fetchLlamadas: [],
    lockActivo: false, // espía: ¿el lock está tomado en el instante de cada efecto?
    flushCalls: 0,
    errores: [],
    htmlCreado: null,
  };

  const SpreadsheetApp = {
    openById(id) { estadoGlobal.openByIdCalls++; return estadoGlobal.ssActual; },
    flush() { estadoGlobal.flushCalls++; },
  };
  const LockService = {
    getScriptLock() {
      return {
        tryLock(ms) { if (estadoGlobal.lockDevuelve) estadoGlobal.lockActivo = true; return estadoGlobal.lockDevuelve; },
        releaseLock() { estadoGlobal.lockActivo = false; },
      };
    },
  };
  const PropertiesService = {
    getScriptProperties() {
      return { getProperty(k) { return Object.prototype.hasOwnProperty.call(estadoGlobal.props, k) ? estadoGlobal.props[k] : null; } };
    },
  };
  const UrlFetchApp = {
    fetch(url, opts) {
      // Registrar el estado del lock en el instante exacto del efecto externo.
      estadoGlobal.fetchLlamadas.push({ url, opts, lockActivoAlLlamar: estadoGlobal.lockActivo });
      const r = estadoGlobal.fetchRespuestas.shift() || { code: 200, body: '{"ok":true}' };
      if (r.throws) throw new Error('fetch falló');
      return {
        getResponseCode: () => r.code,
        getContentText: () => r.body,
      };
    },
  };
  const HtmlService = {
    createHtmlOutputFromFile(name) {
      if (opciones.htmlThrows) throw new Error('no existe index');
      const o = { _tags: [], addMetaTag(n, v) { this._tags.push([n, v]); return this; } };
      estadoGlobal.htmlCreado = o; return o;
    },
    createHtmlOutput(html) {
      const o = { _html: html, _tags: [], addMetaTag(n, v) { this._tags.push([n, v]); return this; } };
      estadoGlobal.htmlCreado = o; return o;
    },
  };
  const consola = {
    error: (m) => estadoGlobal.errores.push(String(m)),
    log: () => {}, warn: () => {},
  };

  const sandbox = {
    SpreadsheetApp, LockService, PropertiesService, UrlFetchApp, HtmlService,
    console: consola, Date, Math, JSON, isNaN, isFinite, parseInt, parseFloat,
    String, Number, Boolean, Array, Object, RegExp, Error,
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);

  for (const archivo of ['Dominio.js', 'RepoSheets.gs', 'Telegram.gs', 'Code.gs']) {
    const codigo = fs.readFileSync(path.join(SRC, archivo), 'utf8');
    vm.runInContext(codigo, ctx, { filename: archivo });
  }
  // `const Dominio` es léxico del script y no se expone como propiedad del
  // sandbox; lo publicamos para poder invocarlo desde las pruebas.
  vm.runInContext('globalThis.Dominio = Dominio;', ctx, { filename: 'puente' });

  return { ctx, estado: estadoGlobal };
}

// --------------------------------------------------------------------------
// Utilidades de siembra de hojas
// --------------------------------------------------------------------------

function sembrarConfig(ss, pares) {
  const h = ss._hojas.Config;
  let fila = 2;
  for (const k in pares) { h._ponerFila(fila, { clave: k, valor: pares[k] }); fila++; }
}
function sembrarProductoMediano(ss) {
  ss._hojas.Productos._ponerFila(2, { producto_id: 'MEDIANO', negocio_id: 'arroz-2026', nombre: 'Arroz mediano', capacidad_oz: 12, precio_cop: 5000, activo: true });
}
function sembrarLoteConStock(ss, loteId, vasos, filaLote, filaMov) {
  ss._hojas.Lotes._ponerFila(filaLote, { lote_id: loteId, negocio_id: 'arroz-2026', cocinado_en: new Date(Date.now() - 3600000), vence_en: new Date(Date.now() + 24 * 3600000), volumen_neto_ml: vasos * 300, vasos_a_envasar: vasos, costo_total_lote_cop: 1000 });
  ss._hojas.Movimientos._ponerFila(filaMov, { mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: new Date(Date.now() - 3600000), tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: loteId, pedido_id: '', cantidad: vasos, costo_cop: '', nota: '' });
}

// Cuenta filas de Movimientos con mov_id no vacío (tras trim).
function contarMovimientos_(ss) {
  const h = ss._hojas.Movimientos;
  const c = h._encabezados.indexOf('mov_id');
  let n = 0;
  for (let f = 1; f < h._filas.length; f++) {
    let v = h._filas[f][c];
    if (typeof v === 'string') v = v.trim();
    if (v !== '' && v !== null && v !== undefined) n++;
  }
  return n;
}

const CLAVE_OK = 'clave-de-prueba-0001';

function payloadWeb(over) {
  return Object.assign({
    idempotency_key: CLAVE_OK, cliente_nombre: 'Ana Perez', telefono: '3001234567',
    entrega_tipo: 'RECOGER', apto_torre: '', cantidad: 2, cantidad_con_pasas: 0,
    metodo_previsto: 'EFECTIVO', nota_cliente: 'tocar timbre', website_trap: '',
  }, over || {});
}

// --------------------------------------------------------------------------
// R1: repoPlanificarCambios_ WEB nuevo
// --------------------------------------------------------------------------

test('R1: plan WEB nuevo omite estado_pedido/reservado_hasta, conserva estado_pago PENDIENTE, cierra en 3a', () => {
  const { ctx } = cargarContexto();
  const cambios = {
    insertar: {
      pedidos: [{ pedido_id: 'P-0001', canal: 'WEB', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', reservado_hasta: 1000, idempotency_key: CLAVE_OK }],
      items: [{ item_id: 'I-0001', pedido_id: 'P-0001' }],
    },
    actualizar: [],
  };
  const plan = ctx.repoPlanificarCambios_(cambios);
  const omitir = plan.insertarPedidos[0].omitir;
  assert.equal(omitir.estado_pedido, true);
  assert.equal(omitir.reservado_hasta, true);
  assert.ok(!omitir.estado_pago, 'WEB conserva estado_pago en paso 1');
  // Paso 2: Items presentes.
  assert.equal(plan.insertarHijas.Items.length, 1);
  // Paso 3a: cierra estado_pedido y reservado_hasta.
  const cierre = plan.actualizarPedidos.find((x) => x.pedido_id === 'P-0001');
  assert.equal(cierre.cambios.estado_pedido, 'NUEVO');
  assert.equal(cierre.cambios.reservado_hasta, 1000);
  assert.equal(cierre.cambios.estado_pago, undefined);
});

// --------------------------------------------------------------------------
// R2: repoPlanificarCambios_ PRESENCIAL nuevo
// --------------------------------------------------------------------------

test('R2: plan PRESENCIAL omite estado_pedido/reservado/estado_pago/entregado_en; hijas en orden; sella Venta_rapida al final', () => {
  const { ctx } = cargarContexto();
  const cambios = {
    insertar: {
      pedidos: [{ pedido_id: 'P-0001', canal: 'PRESENCIAL', estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', entregado_en: 2000, reservado_hasta: '', idempotency_key: 'VR-2-1700000000' }],
      items: [{ item_id: 'I-0001', pedido_id: 'P-0001' }],
      pagos: [{ pago_id: 'PG-0001', pedido_id: 'P-0001' }],
      movimientos: [{ mov_id: 'M-0002', pedido_id: 'P-0001' }],
    },
    actualizar: [
      // Venta_rapida va ANTES de Lotes en la entrada para probar el .sort().
      { hoja: 'Venta_rapida', fila: 2, cambios: { procesado_en: 3000, total_cop: 10000 } },
      { hoja: 'Lotes', fila: 5, cambios: { mensaje: 'actualizado' } },
    ],
  };
  const plan = ctx.repoPlanificarCambios_(cambios);
  const omitir = plan.insertarPedidos[0].omitir;
  assert.equal(omitir.estado_pedido, true);
  assert.equal(omitir.reservado_hasta, true);
  assert.equal(omitir.estado_pago, true);
  assert.equal(omitir.entregado_en, true);
  // Orden de hijas.
  assert.equal(plan.insertarHijas.Items.length, 1);
  assert.equal(plan.insertarHijas.Pagos.length, 1);
  assert.equal(plan.insertarHijas.Movimientos.length, 1);
  // 3a cierra Pedidos.
  const cierre = plan.actualizarPedidos.find((x) => x.pedido_id === 'P-0001');
  assert.equal(cierre.cambios.estado_pedido, 'ENTREGADO');
  assert.equal(cierre.cambios.estado_pago, 'VERIFICADO');
  assert.equal(cierre.cambios.entregado_en, 2000);
  // 3b: hay 2 actualizaciones de otras pestañas; Venta_rapida queda DESPUÉS de Lotes.
  assert.equal(plan.actualizarOtras.length, 2);
  assert.equal(plan.actualizarOtras[0].hoja, 'Lotes');
  assert.equal(plan.actualizarOtras[plan.actualizarOtras.length - 1].hoja, 'Venta_rapida');
});

// --------------------------------------------------------------------------
// R3: corte tras paso 1 (pedido incompleto)
// --------------------------------------------------------------------------

test('R3: corte tras paso 1 (WEB y PRESENCIAL): cancelar permite; confirmar/verificado/entregar/devuelto rechazan', () => {
  const { ctx } = cargarContexto();
  function incompleto(canal, estadoPago) {
    return {
      config: {}, productos: [], lotes: [], movimientos: [], pagos: [], items: [],
      pedidos: [{ pedido_id: 'P-0001', estado_pedido: '', estado_pago: estadoPago, canal: canal, telefono: '3001234567', idempotency_key: CLAVE_OK, total_calculado_cop: 10000 }],
    };
  }
  for (const [canal, pago] of [['WEB', 'PENDIENTE'], ['PRESENCIAL', '']]) {
    const e = incompleto(canal, pago);
    assert.equal(ctx.Dominio.cancelar(e, { pedido_id: 'P-0001' }, Date.now()).ok, true, canal + ' cancelar');
    assert.equal(ctx.Dominio.confirmar(e, { pedido_id: 'P-0001' }, Date.now()).ok, false, canal + ' confirmar');
    assert.equal(ctx.Dominio.verificado(e, { pedido_id: 'P-0001' }, Date.now()).ok, false, canal + ' verificado');
    assert.equal(ctx.Dominio.entregar(e, { pedido_id: 'P-0001' }, Date.now()).ok, false, canal + ' entregar');
    assert.equal(ctx.Dominio.devuelto(e, { pedido_id: 'P-0001' }, Date.now()).ok, false, canal + ' devuelto');
  }
});

// --------------------------------------------------------------------------
// R4: corte tras paso 2 -> reintento completa sin duplicar
// --------------------------------------------------------------------------

test('R4: corte tras paso 2 (WEB y PRESENCIAL): reintento completa mismo pedido_id sin duplicar filas', () => {
  const { ctx } = cargarContexto();
  const ahora = Date.now();
  // WEB: pedido incompleto con Items ya escritos.
  const eWeb = {
    config: { acepta_pedidos: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30 },
    productos: [{ producto_id: 'MEDIANO', nombre: 'Arroz', capacidad_oz: 12, precio_cop: 5000, activo: true }],
    lotes: [{ lote_id: 'L-001', vence_en: ahora + 86400000, cocinado_en: ahora - 3600000 }],
    movimientos: [{ mov_id: 'M-0001', tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', cantidad: 5 }],
    pagos: [], items: [{ item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 }],
    pedidos: [{ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: CLAVE_OK, total_calculado_cop: '', resumen: '' }],
  };
  const rWeb = ctx.Dominio.crearPedido(eWeb, payloadWeb({ cantidad: 2 }), ahora);
  assert.equal(rWeb.ok, true);
  assert.equal(rWeb.pedido_id, 'P-0001');
  assert.ok(!rWeb.cambios.insertar.items || rWeb.cambios.insertar.items.length === 0, 'no duplica Items');

  // PRESENCIAL: VENTA incompleta con Items+Pago escritos; reintento agrega solo lo que falte.
  const clave = 'VR-2-' + Math.floor(ahora / 1000);
  const ePre = {
    config: { inicio_sistema: ahora - 86400000 },
    productos: [{ producto_id: 'MEDIANO', nombre: 'Arroz', precio_cop: 5000, activo: true }],
    lotes: [{ lote_id: 'L-001', vence_en: ahora + 86400000, cocinado_en: ahora - 3600000 }],
    movimientos: [{ mov_id: 'M-0001', tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', cantidad: 5 }],
    pagos: [{ pago_id: 'PG-0001', pedido_id: 'P-0001', estado: 'VERIFICADO', monto_cop: 10000 }],
    items: [{ item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 }],
    pedidos: [{ pedido_id: 'P-0001', estado_pedido: '', estado_pago: '', canal: 'PRESENCIAL', idempotency_key: clave, metodo_previsto: 'EFECTIVO', total_calculado_cop: 10000, resumen: '', entregado_en: '' }],
  };
  const rPre = ctx.Dominio.ventaRapida(ePre, { fila: { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO', procesado_en: '', hora: ahora }, filaNum: 2 }, ahora);
  assert.equal(rPre.ok, true);
  assert.equal(rPre.pedido_id, 'P-0001');
  assert.ok(!rPre.cambios.insertar.items || rPre.cambios.insertar.items.length === 0, 'no duplica Items');
  assert.ok(!rPre.cambios.insertar.pagos || rPre.cambios.insertar.pagos.length === 0, 'no duplica Pago');
});

// --------------------------------------------------------------------------
// R5: repoInsertarLote_ un solo setValues, sin fallback 1x1, error sin bloque
// --------------------------------------------------------------------------

test('R5: repoInsertarLote_ usa un solo setValues por pestaña y lanza error sin bloque contiguo', () => {
  const { ctx } = cargarContexto({ maxRows: 10 });
  const ss = crearSSMock(10);
  const items = [
    { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 1 },
    { item_id: 'I-0002', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 1 },
  ];
  ctx.repoInsertarLote_(ss, 'Items', items);
  assert.equal(ss._hojas.Items._stats.setValuesCalls, 1, 'un solo setValues');
  // Una sola lectura de la columna clave (no doble lectura).
  assert.equal(ss._hojas.Items._stats.colReadCalls, 1, 'una sola lectura de la columna clave');
  assert.equal(ss._hojas.Items._celda('item_id', 2), 'I-0001');
  assert.equal(ss._hojas.Items._celda('item_id', 3), 'I-0002');

  // Sin bloque contiguo: con maxRows 3 solo hay filas 2 y 3; ocupo la 2 para
  // dejar una sola libre y pido 2 -> debe lanzar error.
  const ss2 = crearSSMock(3); // filas de datos 2 y 3
  ss2._hojas.Items._ponerFila(2, { item_id: 'I-9999' }); // ocupa fila 2
  assert.throws(() => ctx.repoInsertarLote_(ss2, 'Items', items), /bloque contiguo|maxRows/);

  // Falta la columna clave: debe lanzar error (sin leer la columna inexistente).
  const hojaSinClave = crearHojaMock('Items', ['pedido_id', 'producto_id', 'cantidad'], 10);
  const ss3 = { _hojas: { Items: hojaSinClave }, getSheetByName: (n) => (n === 'Items' ? hojaSinClave : null) };
  assert.throws(() => ctx.repoInsertarLote_(ss3, 'Items', items), /columna clave/i);
});

// --------------------------------------------------------------------------
// R6: repoFilaDePedido_ vacío -> -1; repoLeerPestana_ recorta y no oculta MEDIANO
// --------------------------------------------------------------------------

test('R6: repoFilaDePedido_ vacío/espacios -> -1; lectura recorta claves y no oculta MEDIANO sin mov_id', () => {
  const { ctx } = cargarContexto();
  const ss = crearSSMock(20);
  assert.equal(ctx.repoFilaDePedido_(ss, ''), -1);
  assert.equal(ctx.repoFilaDePedido_(ss, '   '), -1);

  // Pedido con id con espacios: se encuentra tras trim.
  ss._hojas.Pedidos._ponerFila(2, { pedido_id: ' P-0007 ', idempotency_key: '  k-123  ', negocio_id: ' arroz-2026 ' });
  assert.equal(ctx.repoFilaDePedido_(ss, 'P-0007'), 2);
  const pedidos = ctx.repoLeerPestana_(ss, 'Pedidos');
  assert.equal(pedidos[0].pedido_id, 'P-0007');
  assert.equal(pedidos[0].idempotency_key, 'k-123');
  assert.equal(pedidos[0].negocio_id, 'arroz-2026');

  // Movimientos: MEDIANO sin mov_id NO se oculta.
  ss._hojas.Movimientos._ponerFila(2, { mov_id: '', referencia_id: ' MEDIANO ', lote_id: 'L-001', cantidad: -1, tipo: 'ENTREGA' });
  ss._hojas.Movimientos._ponerFila(3, { mov_id: '  M-0005  ', referencia_id: 'MEDIANO', lote_id: 'L-001', cantidad: 3, tipo: 'ENVASADO' });
  const movs = ctx.repoLeerPestana_(ss, 'Movimientos');
  const sinClave = movs.filter((m) => m.mov_id === '');
  assert.equal(sinClave.length, 1, 'MEDIANO sin mov_id se incluye');
  assert.equal(sinClave[0].referencia_id, 'MEDIANO');
  const conClave = movs.filter((m) => m.mov_id === 'M-0005');
  assert.equal(conClave.length, 1, 'mov_id recortado');
});

// --------------------------------------------------------------------------
// R7: crearPedido lanza saneado ante !tryLock y fallo de Sheets; alEditar no propaga
// --------------------------------------------------------------------------

test('R7: crearPedido lanza saneado ante !tryLock; alEditar no propaga, loguea, desmarca y avisa', () => {
  // !tryLock -> excepción saneada (no ok:false, no err interno).
  const c1 = cargarContexto({ lockDevuelve: false });
  assert.throws(() => c1.ctx.crearPedido(payloadWeb()), (err) => {
    assert.ok(/ocupado/i.test(err.message));
    assert.ok(!/undefined|TypeError|SHEET_ID/.test(err.message));
    return true;
  });

  // Fallo de Sheets dentro del lock (SHEET_ID ausente) -> excepción saneada.
  const c2 = cargarContexto({ props: { SHEET_ID: '' }, lockDevuelve: true });
  assert.throws(() => c2.ctx.crearPedido(payloadWeb()), (err) => {
    assert.ok(/no pudimos/i.test(err.message));
    assert.ok(!/SHEET_ID/.test(err.message), 'mensaje saneado');
    return true;
  });
  assert.ok(c2.estado.errores.length > 0, 'registró en console.error');

  // alEditar con fallo interno: no propaga.
  const c3 = cargarContexto({ props: { SHEET_ID: '' }, lockDevuelve: true });
  const ss = c3.estado.ssActual;
  const hojaP = ss._hojas.Pedidos;
  hojaP._ponerFila(2, { pedido_id: 'P-0001' });
  const colConfirmar = ESQUEMA.Pedidos.indexOf('confirmar_check') + 1;
  const range = hojaP.getRange(2, colConfirmar, 1, 1);
  range.setValue(true);
  const e = { range: Object.assign(range, { getSheet: () => hojaP }) };
  assert.doesNotThrow(() => c3.ctx.alEditar(e));
  assert.ok(c3.estado.errores.length > 0, 'alEditar registró error');
  // Además: desmarca la casilla y deja un aviso en mensaje.
  assert.equal(hojaP._celda('confirmar_check', 2), false, 'confirmar_check desmarcada tras fallo');
  const msg = hojaP._celda('mensaje', 2);
  assert.ok(typeof msg === 'string' && msg.trim() !== '', 'mensaje no quedó vacío');
  // El aviso en celda no filtra detalles internos de infraestructura (SHEET_ID).
  assert.ok(!/SHEET_ID/.test(msg), 'mensaje en celda no filtra SHEET_ID');
});

// --------------------------------------------------------------------------
// R8: Telegram fuera del lock, fila saneada, valida ok, marca alerta_enviada
// --------------------------------------------------------------------------

test('R8: crearPedido envía Telegram con fila saneada, valida ok:true, marca alerta_enviada como Date', () => {
  const { ctx, estado } = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":true}' }] });
  const ss = estado.ssActual;
  sembrarConfig(ss, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss);
  sembrarLoteConStock(ss, 'L-001', 5, 2, 2);

  const res = ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(res.ok, true);
  // Telegram se llamó una vez.
  assert.equal(estado.fetchLlamadas.length, 1);
  const payloadTel = JSON.parse(estado.fetchLlamadas[0].opts.payload);
  assert.ok(payloadTel.parse_mode === undefined, 'sin parse_mode');
  assert.ok(/Metodo: EFECTIVO/.test(payloadTel.text), 'incluye metodo_previsto');
  assert.ok(/Nota: tocar timbre/.test(payloadTel.text), 'incluye nota_cliente');
  assert.ok(/Tel: 3001234567/.test(payloadTel.text));
  // (3) fetch ocurre FUERA del lock (lock liberado en el instante de la llamada).
  assert.equal(estado.fetchLlamadas[0].lockActivoAlLlamar, false, 'Telegram fuera del lock');
  // alerta_enviada quedó como Date en la fila del pedido.
  const filaNum = ctx.repoFilaDePedido_(ss, res.pedido_id);
  assert.ok(filaNum > 0);
  assert.ok(ss._hojas.Pedidos._celda('alerta_enviada', filaNum) instanceof Date, 'alerta_enviada es Date');

  // (1) Reintento de un pedido WEB YA COMPLETO con alerta_enviada vacía -> NO reenvía.
  const cCompleto = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":true}' }] });
  const ssC = cCompleto.estado.ssActual;
  sembrarConfig(ssC, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ssC);
  sembrarLoteConStock(ssC, 'L-001', 5, 2, 2);
  // Pedido completo con la misma clave y alerta_enviada vacía (ej: Telegram falló antes).
  ssC._hojas.Pedidos._ponerFila(2, { pedido_id: 'P-0001', canal: 'WEB', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', telefono: '3001234567', idempotency_key: CLAVE_OK, total_calculado_cop: 10000, resumen: '2 MEDIANO (sin pasas)', reservado_hasta: new Date(Date.now() + 1800000), alerta_enviada: '' });
  ssC._hojas.Items._ponerFila(2, { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const resC = cCompleto.ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(resC.ok, true);
  assert.equal(cCompleto.estado.fetchLlamadas.length, 0, 'pedido WEB ya completo no reenvía Telegram');
  // Es el recibo del mismo pedido, con mensaje, y alerta_enviada sigue vacía.
  assert.equal(resC.pedido_id, 'P-0001', 'recibo del mismo pedido_id');
  assert.ok(typeof resC.mensaje === 'string' && resC.mensaje.trim() !== '', 'recibo trae mensaje');
  assert.equal(ssC._hojas.Pedidos._celda('alerta_enviada', 2), '', 'alerta_enviada sigue vacía');

  // (1-inverso) WEB INCOMPLETO con alerta_enviada YA LLENA -> no reenvía Telegram.
  const cLlena = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":true}' }] });
  const ssL = cLlena.estado.ssActual;
  sembrarConfig(ssL, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ssL);
  sembrarLoteConStock(ssL, 'L-001', 5, 2, 2);
  ssL._hojas.Pedidos._ponerFila(2, { pedido_id: 'P-0001', canal: 'WEB', estado_pedido: '', estado_pago: 'PENDIENTE', telefono: '3001234567', idempotency_key: CLAVE_OK, total_calculado_cop: '', resumen: '', alerta_enviada: new Date(Date.now() - 1000) });
  ssL._hojas.Items._ponerFila(2, { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const resL = cLlena.ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(resL.ok, true);
  assert.equal(cLlena.estado.fetchLlamadas.length, 0, 'WEB incompleto con alerta ya llena no reenvía');

  // (2) Completar un pedido WEB INCOMPLETO con alerta_enviada vacía -> envía y marca.
  const cInc = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":true}' }] });
  const ssI = cInc.estado.ssActual;
  sembrarConfig(ssI, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ssI);
  sembrarLoteConStock(ssI, 'L-001', 5, 2, 2);
  ssI._hojas.Pedidos._ponerFila(2, { pedido_id: 'P-0001', canal: 'WEB', estado_pedido: '', estado_pago: 'PENDIENTE', telefono: '3001234567', idempotency_key: CLAVE_OK, total_calculado_cop: '', resumen: '', alerta_enviada: '' });
  ssI._hojas.Items._ponerFila(2, { item_id: 'I-0001', pedido_id: 'P-0001', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const resI = cInc.ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(resI.ok, true);
  assert.equal(cInc.estado.fetchLlamadas.length, 1, 'completar WEB incompleto sí alerta');
  const filaI = cInc.ctx.repoFilaDePedido_(ssI, 'P-0001');
  assert.ok(ssI._hojas.Pedidos._celda('alerta_enviada', filaI) instanceof Date, 'marca alerta_enviada como Date');

  // (4) repoMarcarAlertaEnviada_ no escribe si el pedido_id ya no coincide.
  const cMarca = cargarContexto();
  const ssM = cMarca.estado.ssActual;
  ssM._hojas.Pedidos._ponerFila(3, { pedido_id: 'P-0009' }); // en filaNum 3 hay otro pedido
  cMarca.ctx.repoMarcarAlertaEnviada_(ssM, 3, 'P-0001', new Date());
  assert.equal(ssM._hojas.Pedidos._celda('alerta_enviada', 3), '', 'no marca si pedido_id no coincide');

  // (5) Fallos de Telegram (HTTP 500, JSON inválido, excepción de fetch) no cancelan.
  for (const resp of [{ code: 500, body: 'err' }, { code: 200, body: 'no-json' }, { throws: true }]) {
    const cf = cargarContexto({ fetchRespuestas: [resp] });
    const ssf = cf.estado.ssActual;
    sembrarConfig(ssf, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
    sembrarProductoMediano(ssf);
    sembrarLoteConStock(ssf, 'L-001', 5, 2, 2);
    let rf;
    assert.doesNotThrow(() => { rf = cf.ctx.crearPedido(payloadWeb({ cantidad: 2 })); }, 'fallo Telegram no lanza');
    assert.equal(rf.ok, true, 'pedido ok pese a fallo Telegram');
    // El intento de Telegram sí ocurrió (una vez) y el fallo quedó registrado.
    assert.equal(cf.estado.fetchLlamadas.length, 1, 'se intentó enviar Telegram una vez');
    assert.ok(cf.estado.errores.length > 0, 'fallo de Telegram registrado en console.error');
    const ff = cf.ctx.repoFilaDePedido_(ssf, rf.pedido_id);
    assert.ok(!(ssf._hojas.Pedidos._celda('alerta_enviada', ff) instanceof Date), 'no marca alerta ante fallo Telegram');
  }

  // Fallo de Telegram (ok:false) no cancela el pedido.
  const c2 = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":false}' }] });
  const ss2 = c2.estado.ssActual;
  sembrarConfig(ss2, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss2);
  sembrarLoteConStock(ss2, 'L-001', 5, 2, 2);
  const res2 = c2.ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(res2.ok, true, 'pedido ok aunque Telegram ok:false');
  assert.equal(c2.estado.fetchLlamadas.length, 1, 'ok:false también intenta una vez');
  assert.ok(c2.estado.errores.length > 0, 'ok:false registra en console.error');
  const fila2 = c2.ctx.repoFilaDePedido_(ss2, res2.pedido_id);
  assert.ok(!(ss2._hojas.Pedidos._celda('alerta_enviada', fila2) instanceof Date), 'no marca alerta si Telegram falla');
});

// --------------------------------------------------------------------------
// R9: alEditar sin getSheet sale antes del lock; multicelda; pedido_id vacío
// --------------------------------------------------------------------------

test('R9: alEditar: sin getSheet sale antes del lock; multicelda desmarca solo _check; pedido_id vacío no lee pestañas', () => {
  // Sin getSheet -> no abre libro.
  const c1 = cargarContexto();
  c1.ctx.alEditar({ range: { getRow: () => 2 } }); // sin getSheet
  assert.equal(c1.estado.openByIdCalls, 0, 'no abrió el libro');

  // Multicelda con datos reales: sembrar true en casillas _check y 'DATO' en una
  // columna no-_check (cliente_nombre). Debe desmarcar SOLO _check y no tocar 'DATO'.
  const c2 = cargarContexto();
  const ssP = c2.estado.ssActual;
  const hojaP = ssP._hojas.Pedidos;
  const colNombre = ESQUEMA.Pedidos.indexOf('cliente_nombre') + 1; // 7
  // Precondiciones: casillas marcadas y un dato real en cliente_nombre (filas 2 y 3).
  for (const f of [2, 3]) {
    hojaP._ponerFila(f, { confirmar_check: true, verificado_check: true, cliente_nombre: 'DATO' });
  }
  // Rango A2:G3 abarca las 5 _check, pedido_id y cliente_nombre.
  const r = hojaP.getRange(2, 1, 2, colNombre);
  const e2 = { range: Object.assign(r, { getSheet: () => hojaP }) };
  c2.ctx.alEditar(e2);
  assert.equal(c2.estado.openByIdCalls, 0, 'multicelda no abre libro');
  assert.equal(hojaP._celda('mensaje', 2), 'Edita una casilla a la vez.');
  assert.equal(hojaP._celda('mensaje', 3), 'Edita una casilla a la vez.');
  // Solo las _check pasaron a false; cliente_nombre intacto.
  assert.equal(hojaP._celda('confirmar_check', 2), false);
  assert.equal(hojaP._celda('verificado_check', 2), false);
  assert.equal(hojaP._celda('confirmar_check', 3), false);
  assert.equal(hojaP._celda('cliente_nombre', 2), 'DATO', 'dato no-_check intacto');
  assert.equal(hojaP._celda('cliente_nombre', 3), 'DATO', 'dato no-_check intacto');

  // pedido_id vacío: desmarca, avisa y no abre libro (no lee pestañas).
  const c3 = cargarContexto();
  const hojaP3 = c3.estado.ssActual._hojas.Pedidos;
  const colConfirmar = ESQUEMA.Pedidos.indexOf('confirmar_check') + 1;
  const r3 = hojaP3.getRange(2, colConfirmar, 1, 1);
  r3.setValue(true);
  const e3 = { range: Object.assign(r3, { getSheet: () => hojaP3 }) };
  c3.ctx.alEditar(e3);
  assert.equal(c3.estado.openByIdCalls, 0, 'pedido_id vacío no abre libro');
  assert.equal(hojaP3._celda('mensaje', 2), 'La fila no tiene pedido_id.');
  assert.equal(hojaP3._celda('confirmar_check', 2), false, 'desmarcada');
});

// --------------------------------------------------------------------------
// R10: codeAlEditarVentaRapida_ orden procesado_en / hora / MERMA
// --------------------------------------------------------------------------

test('R10: Venta_rapida revisa procesado_en primero; persiste hora en segundos + flush; respeta hora existente', () => {
  // procesado_en con valor: desmarca y no toca hora.
  const c1 = cargarContexto();
  const ss1 = c1.estado.ssActual;
  sembrarConfig(ss1, { inicio_sistema: new Date(Date.now() - 86400000) });
  const vr1 = ss1._hojas.Venta_rapida;
  vr1._ponerFila(2, { tipo: 'MUESTRA', cantidad: 1, procesado_en: new Date(), hora: '' });
  const colListo = ESQUEMA.Venta_rapida.indexOf('listo_check') + 1;
  const r1 = vr1.getRange(2, colListo, 1, 1); r1.setValue(true);
  c1.ctx.alEditar({ range: Object.assign(r1, { getSheet: () => vr1 }) });
  assert.equal(vr1._celda('mensaje', 2), 'La fila ya fue procesada.');
  assert.equal(vr1._celda('hora', 2), '', 'no tocó hora');

  // hora vacía: persiste hora en segundos enteros (Date) antes de Dominio.
  const c2 = cargarContexto();
  const ss2 = c2.estado.ssActual;
  sembrarConfig(ss2, { inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss2);
  sembrarLoteConStock(ss2, 'L-001', 5, 2, 2);
  const vr2 = ss2._hojas.Venta_rapida;
  vr2._ponerFila(2, { tipo: 'MUESTRA', cantidad: 1, procesado_en: '', hora: '' });
  // Espía de orden: registrar flushCalls en el instante de llamar a Dominio.ventaRapida.
  let flushAlEntrarDominio = -1;
  const origVR = c2.ctx.Dominio.ventaRapida;
  c2.ctx.Dominio.ventaRapida = function () {
    if (flushAlEntrarDominio < 0) flushAlEntrarDominio = c2.estado.flushCalls;
    return origVR.apply(this, arguments);
  };
  const r2 = vr2.getRange(2, colListo, 1, 1); r2.setValue(true);
  c2.ctx.alEditar({ range: Object.assign(r2, { getSheet: () => vr2 }) });
  c2.ctx.Dominio.ventaRapida = origVR;
  const horaCelda = vr2._celda('hora', 2);
  assert.ok(horaCelda instanceof Date, 'hora persistida como Date');
  assert.equal(horaCelda.getTime() % 1000, 0, 'hora truncada a segundos enteros');
  // flush() se llamó al menos una vez ANTES de entrar a Dominio.ventaRapida.
  assert.ok(flushAlEntrarDominio >= 1, 'flush() ocurrió antes de Dominio.ventaRapida');

  // hora existente (aunque inválida): no se pisa. Fecha anterior a inicio -> rechazo.
  const c3 = cargarContexto();
  const ss3 = c3.estado.ssActual;
  sembrarConfig(ss3, { inicio_sistema: new Date(Date.now()) });
  sembrarProductoMediano(ss3);
  const vr3 = ss3._hojas.Venta_rapida;
  const horaVieja = new Date(Date.now() - 10 * 86400000);
  vr3._ponerFila(2, { tipo: 'MUESTRA', cantidad: 1, procesado_en: '', hora: horaVieja });
  const r3 = vr3.getRange(2, colListo, 1, 1); r3.setValue(true);
  c3.ctx.alEditar({ range: Object.assign(r3, { getSheet: () => vr3 }) });
  assert.equal(vr3._celda('hora', 2).getTime(), horaVieja.getTime(), 'no pisó hora existente');
});

test('R10b: codeMermaLoteFechaDudosa_ corre tras procesado_en y clave; detecta vence_en inválido', () => {
  const { ctx } = cargarContexto();
  const estado = {
    lotes: [{ lote_id: 'L-001', vence_en: '', cocinado_en: Date.now() - 3600000 }],
    movimientos: [{ mov_id: 'M-1', tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', cantidad: 3 }],
  };
  const aviso = ctx.codeMermaLoteFechaDudosa_(estado, Date.now());
  assert.ok(aviso && /vence_en/.test(aviso));
  // Con vence_en válido: null.
  const estado2 = {
    lotes: [{ lote_id: 'L-001', vence_en: Date.now() + 3600000, cocinado_en: Date.now() - 3600000 }],
    movimientos: [{ mov_id: 'M-1', tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', cantidad: 3 }],
  };
  assert.equal(ctx.codeMermaLoteFechaDudosa_(estado2, Date.now()), null);
});

test('R10b-vía-alEditar: MERMA con vence_en vacío desmarca y avisa; con clave ya existente sí sella procesado_en', () => {
  const colListo = ESQUEMA.Venta_rapida.indexOf('listo_check') + 1;

  // Caso 1: MERMA con lote con saldo y vence_en vacío -> guarda detiene.
  const c1 = cargarContexto();
  const ss1 = c1.estado.ssActual;
  sembrarConfig(ss1, { inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss1);
  // Lote con saldo (ENVASADO +3) pero vence_en vacío.
  ss1._hojas.Lotes._ponerFila(2, { lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: new Date(Date.now() - 3600000), vence_en: '', volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000 });
  ss1._hojas.Movimientos._ponerFila(2, { mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: new Date(Date.now() - 3600000), tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 3, costo_cop: '', nota: '' });
  const vr1 = ss1._hojas.Venta_rapida;
  // hora ya presente (válida, >= inicio) para que la clave sea estable.
  const horaFila = new Date(Math.floor(Date.now() / 1000) * 1000);
  vr1._ponerFila(2, { tipo: 'MERMA', cantidad: 2, nota: 'daño', procesado_en: '', hora: horaFila });
  const movsAntes1 = contarMovimientos_(ss1);
  const rr1 = vr1.getRange(2, colListo, 1, 1); rr1.setValue(true);
  c1.ctx.alEditar({ range: Object.assign(rr1, { getSheet: () => vr1 }) });
  assert.ok(/vence_en/.test(String(vr1._celda('mensaje', 2))), 'avisa sobre vence_en');
  assert.equal(vr1._celda('listo_check', 2), false, 'desmarca listo_check');
  assert.equal(vr1._celda('procesado_en', 2), '', 'no sella procesado_en');
  // Movimientos NO gana filas cuando la guarda bloquea.
  assert.equal(contarMovimientos_(ss1), movsAntes1, 'MERMA bloqueada no escribe Movimientos');

  // Caso 2: ya existe el movimiento MERMA con la clave VR-2-<seg> -> la guarda
  // NO bloquea (aunque haya vence_en vacío) y sí sella procesado_en.
  const c2 = cargarContexto();
  const ss2 = c2.estado.ssActual;
  sembrarConfig(ss2, { inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss2);
  ss2._hojas.Lotes._ponerFila(2, { lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: new Date(Date.now() - 3600000), vence_en: '', volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000 });
  ss2._hojas.Movimientos._ponerFila(2, { mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: new Date(Date.now() - 3600000), tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 3, costo_cop: '', nota: '' });
  const vr2 = ss2._hojas.Venta_rapida;
  const horaFila2 = new Date(Math.floor(Date.now() / 1000) * 1000);
  const claveVR = 'VR-2-' + Math.floor(horaFila2.getTime() / 1000);
  // Movimiento MERMA previo con esa clave (fila ya ejecutada antes de un corte).
  ss2._hojas.Movimientos._ponerFila(3, { mov_id: 'M-0002', negocio_id: 'arroz-2026', creado_en: horaFila2, tipo: 'MERMA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: -2, costo_cop: '', nota: claveVR + ' daño' });
  vr2._ponerFila(2, { tipo: 'MERMA', cantidad: 2, nota: 'daño', procesado_en: '', hora: horaFila2 });
  const rr2 = vr2.getRange(2, colListo, 1, 1); rr2.setValue(true);
  c2.ctx.alEditar({ range: Object.assign(rr2, { getSheet: () => vr2 }) });
  assert.ok(vr2._celda('procesado_en', 2) instanceof Date, 'sella procesado_en (clave ya existente, guarda no bloquea)');
  assert.equal(vr2._celda('listo_check', 2), true, 'listo_check queda marcada');

  // Caso 3: ambos fallan (ENTREGA MEDIANO +2 inconsistente §4 Y lote con vence_en
  // vacío con saldo). _validarMovimientosMediano gana precedencia: el mensaje es
  // el de movimiento inconsistente, no el de vence_en.
  const c3 = cargarContexto();
  const ss3 = c3.estado.ssActual;
  sembrarConfig(ss3, { inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss3);
  ss3._hojas.Lotes._ponerFila(2, { lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: new Date(Date.now() - 3600000), vence_en: '', volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000 });
  ss3._hojas.Movimientos._ponerFila(2, { mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: new Date(Date.now() - 3600000), tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 3, costo_cop: '', nota: '' });
  // ENTREGA MEDIANO con cantidad positiva: stock inconsistente (§4).
  ss3._hojas.Movimientos._ponerFila(3, { mov_id: 'M-0002', negocio_id: 'arroz-2026', creado_en: new Date(Date.now() - 1800000), tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-9', cantidad: 2, costo_cop: '', nota: '' });
  const vr3 = ss3._hojas.Venta_rapida;
  const horaFila3 = new Date(Math.floor(Date.now() / 1000) * 1000);
  vr3._ponerFila(2, { tipo: 'MERMA', cantidad: 1, nota: 'daño', procesado_en: '', hora: horaFila3 });
  const movsAntes3 = contarMovimientos_(ss3);
  const rr3 = vr3.getRange(2, colListo, 1, 1); rr3.setValue(true);
  c3.ctx.alEditar({ range: Object.assign(rr3, { getSheet: () => vr3 }) });
  const msg3 = String(vr3._celda('mensaje', 2));
  assert.ok(/ENTREGA|inconsistente|cantidad/i.test(msg3), 'mensaje de movimiento inconsistente (§4)');
  assert.ok(!/vence_en/.test(msg3), 'no muestra el aviso de vence_en (precedencia de §4)');
  assert.equal(vr3._celda('listo_check', 2), false, 'desmarca listo_check');
  assert.equal(vr3._celda('procesado_en', 2), '', 'no sella procesado_en');
  assert.equal(contarMovimientos_(ss3), movsAntes3, 'no escribe Movimientos');
});

// --------------------------------------------------------------------------
// R11: openById una sola vez; superficie pública exacta
// --------------------------------------------------------------------------

test('R11: openById una sola vez en crearPedido; superficies públicas correctas', () => {
  const { ctx, estado } = cargarContexto({ fetchRespuestas: [{ code: 200, body: '{"ok":true}' }] });
  const ss = estado.ssActual;
  sembrarConfig(ss, { acepta_pedidos: true, pasas_activas: true, max_vasos_por_pedido: 4, ttl_reserva_min: 30, inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss);
  sembrarLoteConStock(ss, 'L-001', 5, 2, 2);
  ctx.crearPedido(payloadWeb({ cantidad: 2 }));
  assert.equal(estado.openByIdCalls, 1, 'openById una sola vez');

  // Superficie pública: analizar los fuentes.
  function publicas(archivo) {
    const txt = fs.readFileSync(path.join(SRC, archivo), 'utf8');
    const re = /^function\s+([A-Za-z0-9_]+)/gm;
    const todas = [];
    let m;
    while ((m = re.exec(txt)) !== null) todas.push(m[1]);
    return todas.filter((n) => n[n.length - 1] !== '_');
  }
  assert.deepEqual(publicas('Code.gs').sort(), ['adminEjecutar', 'alEditar', 'crearPedido', 'doGet', 'obtenerDisponibilidad']);
  assert.deepEqual(publicas('RepoSheets.gs'), []);
  assert.deepEqual(publicas('Telegram.gs'), []);

  // Dominio.js: sin funciones sueltas de nivel superior, sin import/export,
  // sin campos # ni new Date() sin argumentos.
  const domBruto = fs.readFileSync(path.join(SRC, 'Dominio.js'), 'utf8');
  // Despojar comentarios de bloque y de línea para no confundir texto explicativo
  // (p.ej. "sin new Date() sin argumentos") con código real.
  const dom = domBruto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
  assert.equal(/^function\s/m.test(dom), false, 'sin funciones sueltas');
  // Sin import/export de módulos ES. `module.exports` (CommonJS para node:test)
  // está permitido por el contrato y no cuenta.
  const domSinModuleExports = dom.replace(/module\.exports/g, '');
  assert.equal(/(^|[^.\w])import\s/.test(domSinModuleExports), false, 'sin import');
  assert.equal(/(^|[^.\w])export\s/.test(domSinModuleExports), false, 'sin export');
  assert.equal(/(^|[^A-Za-z0-9_])#[A-Za-z]/.test(dom), false, 'sin campos #');
  assert.equal(/new Date\(\s*\)/.test(dom), false, 'sin new Date() sin args');
});

// --------------------------------------------------------------------------
// R12: alEditar sobre VENTA cuya clave corresponde a un presencial CANCELADO
// --------------------------------------------------------------------------

test('R12: VENTA sobre presencial CANCELADO -> desmarca, no sella total_cop ni procesado_en, mensaje con el motivo', () => {
  const colListo = ESQUEMA.Venta_rapida.indexOf('listo_check') + 1;
  const c = cargarContexto();
  const ss = c.estado.ssActual;
  sembrarConfig(ss, { inicio_sistema: new Date(Date.now() - 86400000) });
  sembrarProductoMediano(ss);
  sembrarLoteConStock(ss, 'L-001', 5, 2, 2);

  const horaFila = new Date(Math.floor(Date.now() / 1000) * 1000);
  const claveVR = 'VR-2-' + Math.floor(horaFila.getTime() / 1000);
  // Pedido presencial CANCELADO con esa clave (p.ej. cancelado tras un corte).
  ss._hojas.Pedidos._ponerFila(2, {
    pedido_id: 'P-0001', canal: 'PRESENCIAL', estado_pedido: 'CANCELADO', estado_pago: 'DEVUELTO',
    metodo_previsto: 'EFECTIVO', idempotency_key: claveVR, total_calculado_cop: 10000,
    resumen: '2 MEDIANO (sin pasas)', entregado_en: '',
  });

  const vr = ss._hojas.Venta_rapida;
  vr._ponerFila(2, { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO', total_cop: '', procesado_en: '', hora: horaFila });
  const rr = vr.getRange(2, colListo, 1, 1); rr.setValue(true);
  c.ctx.alEditar({ range: Object.assign(rr, { getSheet: () => vr }) });

  assert.equal(vr._celda('listo_check', 2), false, 'desmarca listo_check');
  assert.equal(vr._celda('procesado_en', 2), '', 'no sella procesado_en');
  assert.equal(vr._celda('total_cop', 2), '', 'no sella total_cop');
  assert.ok(/cancel/i.test(String(vr._celda('mensaje', 2))), 'mensaje menciona la cancelación');
});
