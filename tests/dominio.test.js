'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { Dominio } = require('../src/Dominio.js');

// --------------------------------------------------------------------------
// Ayudas
// --------------------------------------------------------------------------

const H = 3600000; // 1 hora en ms
const MIN = 60000;
const AHORA = Date.parse('2026-06-01T12:00:00Z');
const INICIO = Date.parse('2026-01-01T00:00:00Z');

function estadoBase(over) {
  const base = {
    config: {
      acepta_pedidos: true,
      pasas_activas: true,
      max_vasos_por_pedido: 4,
      ttl_reserva_min: 30,
      vida_util_horas: 48,
      ml_por_vaso: 300,
      inicio_sistema: INICIO,
      nombre_venta: 'Arroz con leche',
      puntos_encuentro: 'Parque | Portería | ',
    },
    productos: [
      { producto_id: 'MEDIANO', negocio_id: 'arroz-2026', nombre: 'Arroz mediano', capacidad_oz: 12, precio_cop: 5000, activo: true },
    ],
    lotes: [],
    movimientos: [],
    pedidos: [],
    items: [],
    pagos: [],
  };
  const e = Object.assign(base, over || {});
  return e;
}

// Aplica los cambios de un resultado del dominio al estado (insertar + actualizar).
function aplicar(estado, resultado) {
  if (!resultado.ok) return estado;
  const ins = resultado.cambios.insertar || {};
  const mapa = {
    pedidos: 'pedidos', items: 'items', pagos: 'pagos',
    movimientos: 'movimientos', lotes: 'lotes',
  };
  for (const k of Object.keys(ins)) {
    const destino = mapa[k];
    if (!destino) continue;
    for (const fila of ins[k]) estado[destino].push(Object.assign({}, fila));
  }
  for (const act of resultado.cambios.actualizar || []) {
    if (act.hoja === 'Pedidos') {
      const p = estado.pedidos.find((x) => x.pedido_id === act.pedido_id);
      if (p) Object.assign(p, act.cambios);
    } else if (act.hoja === 'Lotes') {
      // Las filas de Lotes en estas pruebas se referencian por filaNum espejado en el índice.
      // Para simplificar, actualizamos por lote nuevo si se asigna lote_id.
      // (Las pruebas que lo requieren lo hacen explícito.)
    }
    // Venta_rapida: no hay arreglo en estado; se ignora aquí.
  }
  return estado;
}

function loteConStock(estado, loteId, vasos, venceEnMs, cocinadoEnMs) {
  const cocinado = cocinadoEnMs != null ? cocinadoEnMs : AHORA - H;
  estado.lotes.push({
    lote_id: loteId, negocio_id: 'arroz-2026',
    cocinado_en: cocinado,
    vence_en: venceEnMs != null ? venceEnMs : AHORA + 24 * H,
    volumen_neto_ml: vasos * 300, vasos_a_envasar: vasos,
    costo_total_lote_cop: 10000, nota: '', mensaje: '',
  });
  if (vasos > 0) {
    estado.movimientos.push({
      mov_id: 'M-' + (estado.movimientos.length + 1).toString().padStart(4, '0'),
      negocio_id: 'arroz-2026', creado_en: cocinado, tipo: 'ENVASADO',
      referencia_id: 'MEDIANO', lote_id: loteId, pedido_id: '', cantidad: vasos, costo_cop: '', nota: '',
    });
  }
}

// Lote vigente envasado pero con saldo 0 (se envasó y luego se consumió todo).
function loteEnvasadoSaldoCero(estado, loteId, venceEnMs, cocinadoEnMs) {
  loteConStock(estado, loteId, 2, venceEnMs, cocinadoEnMs);
  estado.movimientos.push({
    mov_id: 'M-' + (estado.movimientos.length + 1).toString().padStart(4, '0'),
    negocio_id: 'arroz-2026', creado_en: AHORA - H, tipo: 'ENTREGA',
    referencia_id: 'MEDIANO', lote_id: loteId, pedido_id: 'P-9000', cantidad: -2, costo_cop: '', nota: '',
  });
}

function payloadPedido(over) {
  return Object.assign(
    {
      idempotency_key: 'clave-de-prueba-0001',
      cliente_nombre: 'Ana Perez',
      telefono: '3001234567',
      entrega_tipo: 'RECOGER',
      apto_torre: '',
      cantidad: 1,
      cantidad_con_pasas: 0,
      metodo_previsto: 'EFECTIVO',
      nota_cliente: '',
      website_trap: '',
    },
    over || {}
  );
}

// --------------------------------------------------------------------------

test('P1: 5 disponibles, pide 3 -> NUEVO, quedan 2', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 3 }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.estado_pedido, 'NUEVO');
  assert.strictEqual(r.reservado_hasta, AHORA + 30 * MIN);
  aplicar(e, r);
  assert.strictEqual(Dominio._disponible(e, AHORA, null), 2);
});

test('P2: 2 disponibles, pide 3 -> EN_ESPERA sin reservado_hasta, quedan 2', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 2);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 3 }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.estado_pedido, 'EN_ESPERA');
  assert.strictEqual(r.reservado_hasta, null);
  aplicar(e, r);
  assert.strictEqual(Dominio._disponible(e, AHORA, null), 2);
});

test('P3: misma idempotency_key -> un pedido, un aviso; web cerrada devuelve recibo', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r1 = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(r1.ok, true);
  aplicar(e, r1);
  const r2 = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.pedido_id, r1.pedido_id);
  assert.strictEqual(e.pedidos.length, 1);
  assert.deepStrictEqual(r2.cambios, { insertar: {}, actualizar: [] });
  // Web cerrada: sigue devolviendo el recibo.
  e.config.acepta_pedidos = false;
  const r3 = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(r3.pedido_id, r1.pedido_id);
});

test('P4: NUEVO a los 31 min -> libera vasos', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 3 }), AHORA);
  aplicar(e, r);
  assert.strictEqual(Dominio._disponible(e, AHORA, null), 0);
  assert.strictEqual(Dominio._disponible(e, AHORA + 31 * MIN, null), 3);
});

test('P5: confirmar NUEVO vencido sin stock -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 3 }), AHORA);
  aplicar(e, r);
  // Vaciar el lote.
  e.movimientos.push({
    mov_id: 'M-9000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA',
    referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-9999', cantidad: -3, costo_cop: '', nota: '',
  });
  const r2 = Dominio.confirmar(e, { pedido_id: r.pedido_id }, AHORA + 31 * MIN);
  assert.strictEqual(r2.ok, false);
});

test('P6: entregar sin pago verificado -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(e, r);
  const r2 = Dominio.entregar(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P7: cancelar un pagado -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA);
  aplicar(e, v);
  const r2 = Dominio.cancelar(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P9: lote de 48 h o más -> no disponible', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 4, AHORA); // vence exactamente ahora
  assert.strictEqual(Dominio._disponible(e, AHORA, null), 0);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA);
  assert.strictEqual(r.estado_pedido, 'EN_ESPERA');
});

test('P10: cantidad 0, -1, 1.5 o 5 -> rechazada', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const casos = [0, -1, 1.5, 5];
  let i = 0;
  for (const c of casos) {
    const r = Dominio.crearPedido(e, payloadPedido({ cantidad: c, idempotency_key: 'clave-de-prueba-c' + (i++) + 'aaaaaaaaaaaa' }), AHORA);
    assert.strictEqual(r.ok, false, 'cantidad ' + c);
    assert.strictEqual(r.total_calculado_cop, 0);
  }
});

test('P11: segundo pedido activo, mismo teléfono -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r1 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, idempotency_key: 'clave-de-prueba-aaaa' }), AHORA);
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.estado_pedido, 'NUEVO');
  aplicar(e, r1);
  const rechazado = (r, caso) => {
    assert.strictEqual(r.ok, false, caso);
    assert.strictEqual(r.mensaje, 'Ya tienes un pedido activo con este teléfono.', caso);
    assert.strictEqual(r.total_calculado_cop, 0, caso);
    assert.deepStrictEqual(r.cambios, { insertar: {}, actualizar: [] }, caso);
  };
  const r2 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, idempotency_key: 'clave-de-prueba-bbbb' }), AHORA);
  assert.strictEqual(r2.ok, false);
  rechazado(r2, 'mismo teléfono 3001234567');

  // Mismo celular en formato equivalente, mientras r1 sigue NUEVO.
  assert.strictEqual(e.pedidos.find((p) => p.pedido_id === r1.pedido_id).estado_pedido, 'NUEVO');
  const r3 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, telefono: '+57 300 123 4567', idempotency_key: 'clave-de-prueba-cccc' }), AHORA);
  rechazado(r3, 'formato equivalente +57 300 123 4567');

  // Decisión actual: un pedido CONFIRMADO no bloquea un pedido nuevo con el mismo teléfono.
  const c = Dominio.confirmar(e, { pedido_id: r1.pedido_id }, AHORA);
  assert.strictEqual(c.ok, true);
  aplicar(e, c);
  assert.strictEqual(e.pedidos.find((p) => p.pedido_id === r1.pedido_id).estado_pedido, 'CONFIRMADO');
  const r4 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, idempotency_key: 'clave-de-prueba-dddd' }), AHORA);
  assert.strictEqual(r4.ok, true);
});

test('P12: cambiar precio en Productos -> nuevo usa nuevo; anterior y devolución conservan original', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r1 = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, idempotency_key: 'clave-de-prueba-vieja' }), AHORA);
  assert.strictEqual(r1.total_calculado_cop, 10000);
  aplicar(e, r1);
  const v = Dominio.verificado(e, { pedido_id: r1.pedido_id }, AHORA);
  aplicar(e, v);
  // Subir precio en Productos.
  e.productos[0].precio_cop = 7000;
  // Pedido nuevo usa 7000.
  const r2 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, telefono: '3007776666', idempotency_key: 'clave-de-prueba-nueva' }), AHORA);
  assert.strictEqual(r2.total_calculado_cop, 7000);
  // El anterior conserva su total; sus Items su precio.
  const viejo = e.pedidos.find((p) => p.pedido_id === r1.pedido_id);
  assert.strictEqual(viejo.total_calculado_cop, 10000);
  assert.strictEqual(e.items.find((it) => it.pedido_id === r1.pedido_id).precio_unit_cop, 5000);
  // La devolución copia el monto original (10000).
  const d = Dominio.devuelto(e, { pedido_id: r1.pedido_id }, AHORA);
  assert.strictEqual(d.cambios.insertar.pagos[0].monto_cop, 10000);
});

test('P13: entregar un ENTREGADO -> ok:false; ENTREGA parcial con Pedidos sin actualizar -> ok:true y total exacto', () => {
  // ENTREGADO: rechazo.
  const eA = estadoBase();
  loteConStock(eA, 'L-001', 5);
  const rA = Dominio.crearPedido(eA, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(eA, rA);
  const vA = Dominio.verificado(eA, { pedido_id: rA.pedido_id }, AHORA); aplicar(eA, vA);
  const enA = Dominio.entregar(eA, { pedido_id: rA.pedido_id }, AHORA); aplicar(eA, enA);
  const dobleA = Dominio.entregar(eA, { pedido_id: rA.pedido_id }, AHORA + MIN);
  assert.strictEqual(dobleA.ok, false);

  // Caso del contrato: lote 3, 2 entregados, pedido 3; Pedidos sin actualizar.
  const eB = estadoBase();
  loteConStock(eB, 'L-001', 3);
  const rB = Dominio.crearPedido(eB, payloadPedido({ cantidad: 3 }), AHORA);
  aplicar(eB, rB);
  const vB = Dominio.verificado(eB, { pedido_id: rB.pedido_id }, AHORA); aplicar(eB, vB);
  // ENTREGA parcial previa de 2 (Pedidos sigue CONFIRMADO, sin entregado_en).
  eB.movimientos.push({
    mov_id: 'M-5000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA',
    referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: rB.pedido_id, cantidad: -2, costo_cop: '', nota: '',
  });
  const enB = Dominio.entregar(eB, { pedido_id: rB.pedido_id }, AHORA);
  assert.strictEqual(enB.ok, true);
  const descontado = enB.cambios.insertar.movimientos.reduce((s, m) => s + Math.abs(m.cantidad), 0);
  assert.strictEqual(descontado, 1); // solo la diferencia (3 - 2)
  aplicar(eB, enB);
  const totalEntregado = eB.movimientos.filter((m) => m.tipo === 'ENTREGA' && m.pedido_id === rB.pedido_id)
    .reduce((s, m) => s + Math.abs(m.cantidad), 0);
  assert.strictEqual(totalEntregado, 3);
});

test('P15: lotes 2 y 5, entregar 3 -> 2 del que vence antes y 1 del otro', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 2, AHORA + 10 * H);
  loteConStock(e, 'L-002', 5, AHORA + 20 * H);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 3 }), AHORA);
  aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, v);
  const en = Dominio.entregar(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(en.ok, true);
  const porLote = {};
  en.cambios.insertar.movimientos.forEach((m) => { porLote[m.lote_id] = Math.abs(m.cantidad); });
  assert.strictEqual(porLote['L-001'], 2);
  assert.strictEqual(porLote['L-002'], 1);
});

test('P17: pagar un NUEVO vencido sin stock -> pago registrado, estado igual, aviso', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 1);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA);
  aplicar(e, r);
  e.movimientos.push({
    mov_id: 'M-8000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA',
    referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-9999', cantidad: -1, costo_cop: '', nota: '',
  });
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA + 31 * MIN);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.cambios.insertar.pagos.length, 1);
  assert.strictEqual(v.estado_pedido, 'NUEVO');
  assert.match(v.mensaje, /devolver o reprogramar/);
});

test('P19: EN_ESPERA confirmado y entregado -> el stock baja', () => {
  const e = estadoBase();
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(r.estado_pedido, 'EN_ESPERA');
  aplicar(e, r);
  loteConStock(e, 'L-001', 5);
  const c = Dominio.confirmar(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, c);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, v);
  const en = Dominio.entregar(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, en);
  assert.strictEqual(Dominio._saldoVigente(e, AHORA), 3);
});

test('P20: nombre =1+1 -> guardado como texto', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cliente_nombre: '=1+1' }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.cambios.insertar.pedidos[0].cliente_nombre, "'=1+1");
});

test('P21: MUESTRA -> vasos MEDIANO sin cambio', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 4);
  const antes = Dominio._saldoVigente(e, AHORA);
  const fila = { tipo: 'MUESTRA', cantidad: 1, nota: '', procesado_en: '', hora: '' };
  const r = Dominio.ventaRapida(e, { fila: fila, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, true);
  aplicar(e, r);
  assert.strictEqual(r.cambios.insertar.movimientos[0].referencia_id, 'VASITO_14');
  assert.strictEqual(Dominio._saldoVigente(e, AHORA), antes);
});

test('P23: 2 vasos, 1 con pasas -> dos Items y resumen correcto', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: 1 }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.cambios.insertar.items.length, 2);
  assert.strictEqual(r.resumen, '2 MEDIANO (1 con pasas)');
  assert.strictEqual(r.cambios.insertar.items.find((it) => it.con_pasas === false).cantidad, 1);
  assert.strictEqual(r.cambios.insertar.items.find((it) => it.con_pasas === true).cantidad, 1);
});

test('P24: cantidad_con_pasas > cantidad, o pasas inactivas -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const r1 = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: 3 }), AHORA);
  assert.strictEqual(r1.ok, false);
  const e2 = estadoBase(); e2.config.pasas_activas = false;
  loteConStock(e2, 'L-001', 5);
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 2, cantidad_con_pasas: 1 }), AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P25: fila MEDIANO sin lote_id o con cantidad de texto -> operaciones de §4 se detienen', () => {
  // Sin lote_id.
  const e1 = estadoBase();
  loteConStock(e1, 'L-001', 3);
  e1.movimientos.push({
    mov_id: 'M-7000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA',
    referencia_id: 'MEDIANO', lote_id: '', pedido_id: 'P-1', cantidad: -1, costo_cop: '', nota: '',
  });
  // crearPedido completa un incompleto con Items -> debe detenerse.
  e1.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-0001', total_calculado_cop: '', resumen: '' });
  e1.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const r1 = Dominio.crearPedido(e1, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(r1.ok, false);
  // confirmar también se detiene.
  const c1 = Dominio.confirmar(e1, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(c1.ok, false);

  // Cantidad de texto.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 3);
  e2.movimientos.push({
    mov_id: 'M-7001', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENVASADO',
    referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 'dos', costo_cop: '', nota: '',
  });
  const chk = Dominio._validarMovimientosMediano(e2);
  assert.strictEqual(chk.ok, false);
  const disp = Dominio.disponibilidad(e2, AHORA);
  assert.strictEqual(disp.acepta_pedidos, false);
  assert.strictEqual(disp.stock_disponible, 0);

  // Las 9 operaciones de §4 se detienen con MEDIANO corrupto; las otras 5 no.
  // Estado con un movimiento MEDIANO sin lote_id (corrupto) + un pedido completo con Items.
  function estadoCorrupto() {
    const e = estadoBase();
    loteConStock(e, 'L-001', 10);
    // Movimiento MEDIANO sin lote_id -> detiene toda operación de §4.
    e.movimientos.push({ mov_id: 'M-6000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'AJUSTE', referencia_id: 'MEDIANO', lote_id: '', pedido_id: '', cantidad: 1, costo_cop: '', nota: 'x' });
    return e;
  }
  // crearPedido.
  assert.strictEqual(Dominio.crearPedido(estadoCorrupto(), payloadPedido({ cantidad: 1 }), AHORA).ok, false);
  // confirmar, verificado, entregar (normal), devuelto-NO.
  const ec = estadoCorrupto();
  ec.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-ccc1', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  ec.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  assert.strictEqual(Dominio.confirmar(ec, { pedido_id: 'P-0001' }, AHORA).ok, false);
  assert.strictEqual(Dominio.verificado(ec, { pedido_id: 'P-0001' }, AHORA).ok, false);
  // entregar normal (pago verificado) se detiene y NO marca ENTREGADO.
  const ee = estadoCorrupto();
  ee.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'VERIFICADO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-eee1', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN, entregado_en: '' });
  ee.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  const enCorrupto = Dominio.entregar(ee, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(enCorrupto.ok, false);
  // entregar parcial (ENTREGA previa) también se detiene.
  const ep = estadoCorrupto();
  ep.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'VERIFICADO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-ppp1', total_calculado_cop: 15000, reservado_hasta: AHORA + 30 * MIN, entregado_en: '' });
  ep.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 3, con_pasas: false, precio_unit_cop: 5000 });
  ep.movimientos.push({ mov_id: 'M-6100', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-0001', cantidad: -2, costo_cop: '', nota: '' });
  assert.strictEqual(Dominio.entregar(ep, { pedido_id: 'P-0001' }, AHORA).ok, false);
  // envasar.
  const env = estadoCorrupto();
  env.lotes.push({ lote_id: 'L-002', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H, volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000, nota: '', mensaje: '' });
  assert.strictEqual(Dominio.envasar(env, { fila: { lote_id: 'L-002', vasos_a_envasar: 3, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA).ok, false);
  // VENTA, MERMA, AJUSTE.
  assert.strictEqual(Dominio.ventaRapida(estadoCorrupto(), { fila: { tipo: 'VENTA', cantidad: 1, medio_pago: 'EFECTIVO', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA).ok, false);
  assert.strictEqual(Dominio.ventaRapida(estadoCorrupto(), { fila: { tipo: 'MERMA', cantidad: 1, nota: 'x', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA).ok, false);
  assert.strictEqual(Dominio.ventaRapida(estadoCorrupto(), { fila: { tipo: 'AJUSTE', cantidad: 1, nota: 'x', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA).ok, false);
  // disponibilidad.
  assert.strictEqual(Dominio.disponibilidad(estadoCorrupto(), AHORA).acepta_pedidos, false);

  // Las 5 que NO se detienen: cancelar, devuelto, coccion, MUESTRA, SIN_STOCK.
  const ecCancel = estadoCorrupto();
  ecCancel.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-can1', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  ecCancel.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  assert.strictEqual(Dominio.cancelar(ecCancel, { pedido_id: 'P-0001' }, AHORA).ok, true);
  const ecDev = estadoCorrupto();
  ecDev.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-dev1', total_calculado_cop: 5000 });
  ecDev.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  assert.strictEqual(Dominio.devuelto(ecDev, { pedido_id: 'P-0001' }, AHORA).ok, true);
  assert.strictEqual(Dominio.coccion(estadoCorrupto(), { fila: { lote_id: '', volumen_neto_ml: 900, costo_total_lote_cop: 1000, cocinado_en: '' }, filaNum: 2 }, AHORA).ok, true);
  assert.strictEqual(Dominio.ventaRapida(estadoCorrupto(), { fila: { tipo: 'MUESTRA', cantidad: 1, nota: '', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA).ok, true);
  assert.strictEqual(Dominio.ventaRapida(estadoCorrupto(), { fila: { tipo: 'SIN_STOCK', cantidad: 1, procesado_en: '', hora: '' }, filaNum: 2 }, AHORA).ok, true);
});

test('P26: MERMA con un lote vencido y otro vigente -> sale primero del vencido', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3, AHORA - H);
  loteConStock(e, 'L-002', 3, AHORA + 10 * H);
  const fila = { tipo: 'MERMA', cantidad: 2, nota: 'daño', procesado_en: '', hora: '' };
  const r = Dominio.ventaRapida(e, { fila: fila, filaNum: 3 }, AHORA);
  assert.strictEqual(r.ok, true);
  const porLote = {};
  r.cambios.insertar.movimientos.forEach((m) => { porLote[m.lote_id] = Math.abs(m.cantidad); });
  assert.strictEqual(porLote['L-001'], 2);
  assert.strictEqual(porLote['L-002'], undefined);
});

test('P27: devolver sin entregar -> CANCELADO y libera; entregado -> sin movimiento; VERIFICADO no cambia', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, v);
  const d = Dominio.devuelto(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(d.ok, true);
  assert.strictEqual(d.cambios.actualizar[0].cambios.estado_pedido, 'CANCELADO');
  assert.strictEqual(d.cambios.actualizar[0].cambios.estado_pago, 'DEVUELTO');
  assert.ok(!d.cambios.insertar.movimientos);
  assert.strictEqual(e.pagos[0].estado, 'VERIFICADO'); // la fila original no cambia

  // Entregado.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 3);
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 2 }), AHORA); aplicar(e2, r2);
  const v2 = Dominio.verificado(e2, { pedido_id: r2.pedido_id }, AHORA); aplicar(e2, v2);
  const en2 = Dominio.entregar(e2, { pedido_id: r2.pedido_id }, AHORA); aplicar(e2, en2);
  const d2 = Dominio.devuelto(e2, { pedido_id: r2.pedido_id }, AHORA);
  assert.strictEqual(d2.ok, true);
  assert.strictEqual(d2.cambios.actualizar[0].cambios.estado_pago, 'DEVUELTO');
  assert.strictEqual(d2.cambios.actualizar[0].cambios.estado_pedido, undefined);
  assert.ok(!d2.cambios.insertar.movimientos);
});

test('P28: Venta_rapida ya procesada o anterior a inicio_sistema -> sin cambios', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r1 = Dominio.ventaRapida(e, { fila: { tipo: 'MUESTRA', cantidad: 1, procesado_en: AHORA, hora: AHORA }, filaNum: 2 }, AHORA);
  assert.strictEqual(r1.ok, false);
  const r2 = Dominio.ventaRapida(e, { fila: { tipo: 'MUESTRA', cantidad: 1, procesado_en: '', hora: INICIO - H }, filaNum: 3 }, AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P29: envasar de más o dos veces -> rechazado', () => {
  const e = estadoBase();
  e.lotes.push({ lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H, volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 10000, nota: '', mensaje: '' });
  const r1 = Dominio.envasar(e, { fila: { lote_id: 'L-001', vasos_a_envasar: 4, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA);
  assert.strictEqual(r1.ok, false); // 4*300 > 900
  const r2 = Dominio.envasar(e, { fila: { lote_id: 'L-001', vasos_a_envasar: 3, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA);
  assert.strictEqual(r2.ok, true);
  aplicar(e, r2);
  const r3 = Dominio.envasar(e, { fila: { lote_id: 'L-001', vasos_a_envasar: 3, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA);
  assert.strictEqual(r3.ok, false); // ya envasado
});

test('P30: venta presencial no puede tomar vasos apartados', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 2);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(e, r);
  const c = Dominio.confirmar(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, c);
  const fila = { tipo: 'VENTA', cantidad: 1, cantidad_con_pasas: 0, medio_pago: 'EFECTIVO', procesado_en: '', hora: '' };
  const v = Dominio.ventaRapida(e, { fila: fila, filaNum: 2 }, AHORA);
  assert.strictEqual(v.ok, false);
});

test('P31: honeypot lleno -> ok:false sin cambios', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ website_trap: 'bot' }), AHORA);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.pedido_id, null);
  assert.strictEqual(r.total_calculado_cop, 0);
  assert.deepStrictEqual(r.cambios, { insertar: {}, actualizar: [] });
});

test('P32: APARTAMENTO o PUNTO_ENCUENTRO sin apto, teléfono inválido o método desconocido -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r1 = Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'APARTAMENTO', apto_torre: '', idempotency_key: 'clave-de-prueba-ap11' }), AHORA);
  assert.strictEqual(r1.ok, false);
  const r2 = Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: '', idempotency_key: 'clave-de-prueba-pe22' }), AHORA);
  assert.strictEqual(r2.ok, false);
  const r3 = Dominio.crearPedido(e, payloadPedido({ telefono: '1234', idempotency_key: 'clave-de-prueba-tel3' }), AHORA);
  assert.strictEqual(r3.ok, false);
  const r4 = Dominio.crearPedido(e, payloadPedido({ metodo_previsto: 'TARJETA', idempotency_key: 'clave-de-prueba-met4' }), AHORA);
  assert.strictEqual(r4.ok, false);
});

test('P33: 2 disponibles, NUEVO vigente por 2, se verifica el pago -> CONFIRMADO', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 2);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA);
  aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.estado_pedido, 'CONFIRMADO');
});

test('P34: segundo devuelto o segundo verificado ya reflejado -> ok:false, una sola fila', () => {
  // Segundo devuelto.
  const e = estadoBase();
  loteConStock(e, 'L-001', 2);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA); aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, v);
  const en = Dominio.entregar(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, en);
  const d1 = Dominio.devuelto(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, d1);
  const d2 = Dominio.devuelto(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(d2.ok, false);
  assert.strictEqual(e.pagos.filter((pg) => pg.estado === 'DEVUELTO').length, 1);

  // Segundo verificado ya reflejado (estado_pago VERIFICADO + fila VERIFICADO).
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 2);
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 1 }), AHORA); aplicar(e2, r2);
  const v2 = Dominio.verificado(e2, { pedido_id: r2.pedido_id }, AHORA); aplicar(e2, v2);
  const v3 = Dominio.verificado(e2, { pedido_id: r2.pedido_id }, AHORA);
  assert.strictEqual(v3.ok, false);
  assert.strictEqual(e2.pagos.filter((pg) => pg.estado === 'VERIFICADO').length, 1);
});

test('P35: marcar coccion en un lote con lote_id -> nada cambia', () => {
  const e = estadoBase();
  const fila = { lote_id: 'L-001', volumen_neto_ml: 900, costo_total_lote_cop: 10000, cocinado_en: '' };
  const r = Dominio.coccion(e, { fila: fila, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, false);
  assert.match(r.mensaje, /lote_id/);
});

test('P36: pedido incompleto reintentado -> mismo id, sin repetir; otro nuevo no reutiliza ese id', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  e.pedidos.push({
    pedido_id: 'P-0001', cliente_nombre: 'Ana', resumen: '', total_calculado_cop: '', metodo_previsto: 'EFECTIVO',
    estado_pedido: '', estado_pago: 'PENDIENTE', mensaje: '', telefono: '3001234567', entrega_tipo: 'RECOGER',
    apto_torre: '', canal: 'WEB', creado_en: AHORA, reservado_hasta: '', entregado_en: '', nota_cliente: '',
    alerta_enviada: '', idempotency_key: 'clave-de-prueba-0001', negocio_id: 'arroz-2026', atendido_por: '',
  });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });

  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, idempotency_key: 'clave-de-prueba-0001' }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.pedido_id, 'P-0001');
  assert.strictEqual(r.total_calculado_cop, 10000);
  assert.strictEqual(r.resumen, '2 MEDIANO (sin pasas)');
  assert.ok(!r.cambios.insertar.items || r.cambios.insertar.items.length === 0);
  assert.strictEqual(r.estado_pedido, 'NUEVO');
  aplicar(e, r);

  const r2 = Dominio.crearPedido(e, payloadPedido({ cantidad: 1, telefono: '3009998888', idempotency_key: 'clave-de-prueba-9999' }), AHORA);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.pedido_id, 'P-0002');
});

test('P37: precio solo en Productos -> funciona; producto inactivo -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  assert.strictEqual(e.config.precio_cop, undefined); // no hay precio en Config
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.total_calculado_cop, 5000);
  // Producto inactivo.
  const e2 = estadoBase(); e2.productos[0].activo = false;
  loteConStock(e2, 'L-001', 3);
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 1, idempotency_key: 'clave-de-prueba-inac' }), AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P38: VENTA con pedido incompleto reintentada -> mismo id, sin filas repetidas', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const hora = AHORA;
  const horaSeg = Math.floor(hora / 1000);
  const claveVR = 'VR-2-' + horaSeg;
  // Pedido presencial incompleto con Items y Pago ya escritos, falta ENTREGA y estado.
  e.pedidos.push({
    pedido_id: 'P-0001', cliente_nombre: '', resumen: '2 MEDIANO (sin pasas)', total_calculado_cop: 10000,
    metodo_previsto: 'EFECTIVO', estado_pedido: '', estado_pago: '', mensaje: '', telefono: '', entrega_tipo: 'RECOGER',
    apto_torre: '', canal: 'PRESENCIAL', creado_en: hora, reservado_hasta: '', entregado_en: '', nota_cliente: '',
    alerta_enviada: '', idempotency_key: claveVR, negocio_id: 'arroz-2026', atendido_por: '',
  });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  e.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: hora, monto_cop: 10000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });

  const fila = { tipo: 'VENTA', cantidad: 2, cantidad_con_pasas: 0, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora };
  const r = Dominio.ventaRapida(e, { fila: fila, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.pedido_id, 'P-0001');
  assert.ok(!r.cambios.insertar.items || r.cambios.insertar.items.length === 0);
  assert.ok(!r.cambios.insertar.pagos || r.cambios.insertar.pagos.length === 0);
  // Falta la ENTREGA de 2.
  assert.strictEqual(r.cambios.insertar.movimientos.reduce((s, m) => s + Math.abs(m.cantidad), 0), 2);
});

test('P39: VENTA/MUESTRA/MERMA/AJUSTE ya escritos sin procesado_en -> ok:true, solo marca la fila', () => {
  // MUESTRA ya escrita.
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const hora = AHORA;
  const claveVR = 'VR-4-' + Math.floor(hora / 1000);
  e.movimientos.push({
    mov_id: 'M-7777', negocio_id: 'arroz-2026', creado_en: hora, tipo: 'MUESTRA',
    referencia_id: 'VASITO_14', lote_id: '', pedido_id: '', cantidad: 1, costo_cop: '', nota: claveVR,
  });
  const r = Dominio.ventaRapida(e, { fila: { tipo: 'MUESTRA', cantidad: 1, nota: '', procesado_en: '', hora: hora }, filaNum: 4 }, AHORA);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.cambios.insertar, {});
  assert.strictEqual(r.cambios.actualizar[0].hoja, 'Venta_rapida');

  // VENTA ya completa.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 5);
  const claveV = 'VR-2-' + Math.floor(hora / 1000);
  e2.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', total_calculado_cop: 5000, idempotency_key: claveV, canal: 'PRESENCIAL' });
  const r2 = Dominio.ventaRapida(e2, { fila: { tipo: 'VENTA', cantidad: 1, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, AHORA);
  assert.strictEqual(r2.ok, true);
  assert.deepStrictEqual(r2.cambios.insertar, {});
});

test('P40: VERIFICADO/DEVUELTO escritos y Pedidos sin actualizar -> sin fila nueva; cancelar con VERIFICADO sin devolver -> rechazado', () => {
  // verificado recuperación.
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA); aplicar(e, r);
  // Pago VERIFICADO pero estado_pago aún PENDIENTE.
  e.pagos.push({ pago_id: 'PG-0001', pedido_id: r.pedido_id, negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(v.ok, true);
  assert.deepStrictEqual(v.cambios.insertar, {}); // sin fila nueva
  assert.strictEqual(v.cambios.actualizar[0].cambios.estado_pago, 'VERIFICADO');

  // cancelar con VERIFICADO sin devolver -> rechazado (estado_pago aún PENDIENTE en Pedidos).
  const c = Dominio.cancelar(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(c.ok, false);

  // devuelto recuperación: hay DEVUELTO pero Pedidos no refleja.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 3);
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 1 }), AHORA); aplicar(e2, r2);
  const v2 = Dominio.verificado(e2, { pedido_id: r2.pedido_id }, AHORA); aplicar(e2, v2);
  e2.pagos.push({ pago_id: 'PG-9', pedido_id: r2.pedido_id, negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'DEVUELTO', referencia_manual: '' });
  const d2 = Dominio.devuelto(e2, { pedido_id: r2.pedido_id }, AHORA);
  assert.strictEqual(d2.ok, true);
  assert.deepStrictEqual(d2.cambios.insertar, {});
  assert.strictEqual(d2.cambios.actualizar[0].cambios.estado_pago, 'DEVUELTO');
});

test('P41: pedido incompleto o sin Items -> confirmar, verificado y entregar rechazan', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  // Incompleto (estado_pedido vacío) con Items.
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-inco', total_calculado_cop: 10000, resumen: '' });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  assert.strictEqual(Dominio.confirmar(e, { pedido_id: 'P-0001' }, AHORA).ok, false);
  assert.strictEqual(Dominio.verificado(e, { pedido_id: 'P-0001' }, AHORA).ok, false);
  assert.strictEqual(Dominio.entregar(e, { pedido_id: 'P-0001' }, AHORA).ok, false);
  // Completo pero sin Items.
  e.pedidos.push({ pedido_id: 'P-0002', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3002223333', idempotency_key: 'clave-de-prueba-sinitems', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  assert.strictEqual(Dominio.confirmar(e, { pedido_id: 'P-0002' }, AHORA).ok, false);
  assert.strictEqual(Dominio.verificado(e, { pedido_id: 'P-0002' }, AHORA).ok, false);
  assert.strictEqual(Dominio.entregar(e, { pedido_id: 'P-0002' }, AHORA).ok, false);
});

test('P42: web incompleto con Items y payload distinto -> no agrega Items (con_pasas "FALSE" cuenta falso); sin Items y cantidad 99 -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  // Con Items: con_pasas como texto "FALSE".
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-0001', total_calculado_cop: '', resumen: '' });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: 'FALSE', precio_unit_cop: 5000 });
  // Payload distinto (pide 2 con pasas), pero mandan los Items.
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: 2, idempotency_key: 'clave-de-prueba-0001' }), AHORA);
  assert.strictEqual(r.ok, true);
  assert.ok(!r.cambios.insertar.items || r.cambios.insertar.items.length === 0);
  assert.strictEqual(r.resumen, '2 MEDIANO (sin pasas)'); // "FALSE" cuenta como falso

  // Sin Items y cantidad 99 -> rechazado (excede max_vasos).
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 5);
  e2.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-0001', total_calculado_cop: '', resumen: '' });
  const r2 = Dominio.crearPedido(e2, payloadPedido({ cantidad: 99, idempotency_key: 'clave-de-prueba-0001' }), AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P43: datos null, nombre/apto de espacios, clave VR-, max_vasos ausente y pide 50 -> rechazados', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  assert.strictEqual(Dominio.crearPedido(e, null, AHORA).ok, false);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ cliente_nombre: '   ', idempotency_key: 'clave-de-prueba-nom1' }), AHORA).ok, false);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'APARTAMENTO', apto_torre: '   ', idempotency_key: 'clave-de-prueba-apt1' }), AHORA).ok, false);
  // Clave que empieza por VR- (aunque exista un pedido con esa clave).
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'NUEVO', idempotency_key: 'VR-2-123456', canal: 'PRESENCIAL' });
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ idempotency_key: 'VR-2-123456' }), AHORA).ok, false);
  // max_vasos ausente (default 4) y pide 50.
  const e2 = estadoBase(); delete e2.config.max_vasos_por_pedido;
  loteConStock(e2, 'L-001', 50);
  assert.strictEqual(Dominio.crearPedido(e2, payloadPedido({ cantidad: 50, idempotency_key: 'clave-de-prueba-c50x' }), AHORA).ok, false);
});

test('P44: precio "5.000", costo " " o true, volumen no numérico/infinito -> rechazados; cocción escribe negocio_id; envasar lee ml_por_vaso de Config', () => {
  // Precio texto.
  const e = estadoBase(); e.productos[0].precio_cop = '5.000';
  loteConStock(e, 'L-001', 3);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA).ok, false);

  // Cocción: costo " " rechazado; true rechazado; volumen Infinity rechazado.
  const e2 = estadoBase();
  assert.strictEqual(Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: 900, costo_total_lote_cop: ' ', cocinado_en: '' }, filaNum: 2 }, AHORA).ok, false);
  assert.strictEqual(Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: 900, costo_total_lote_cop: true, cocinado_en: '' }, filaNum: 2 }, AHORA).ok, false);
  assert.strictEqual(Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: Infinity, costo_total_lote_cop: 1000, cocinado_en: '' }, filaNum: 2 }, AHORA).ok, false);
  assert.strictEqual(Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: 'mucho', costo_total_lote_cop: 1000, cocinado_en: '' }, filaNum: 2 }, AHORA).ok, false);
  // Cocción válida escribe negocio_id.
  const ok = Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: 900, costo_total_lote_cop: 1000, cocinado_en: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.cambios.actualizar[0].cambios.negocio_id, 'arroz-2026');

  // Envasar lee ml_por_vaso de Config.
  const e3 = estadoBase();
  e3.lotes.push({ lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H, volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000, nota: '', mensaje: '' });
  e3.config.ml_por_vaso = 300;
  const env = Dominio.envasar(e3, { fila: { lote_id: 'L-001', vasos_a_envasar: 3, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA);
  assert.strictEqual(env.ok, true);
  // Sin ml_por_vaso en Config -> rechaza.
  const e4 = estadoBase(); delete e4.config.ml_por_vaso;
  e4.lotes.push({ lote_id: 'L-001', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H, volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000, nota: '', mensaje: '' });
  assert.strictEqual(Dominio.envasar(e4, { fila: { lote_id: 'L-001', vasos_a_envasar: 3, volumen_neto_ml: 900 }, filaNum: 2 }, AHORA).ok, false);
});

test('P45: sin inicio_sistema, u hora con texto -> rechazado', () => {
  const e = estadoBase(); delete e.config.inicio_sistema;
  loteConStock(e, 'L-001', 3);
  const r1 = Dominio.ventaRapida(e, { fila: { tipo: 'MUESTRA', cantidad: 1, procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(r1.ok, false);
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 3);
  const r2 = Dominio.ventaRapida(e2, { fila: { tipo: 'MUESTRA', cantidad: 1, procesado_en: '', hora: 'ayer' }, filaNum: 2 }, AHORA);
  assert.strictEqual(r2.ok, false);
});

test('P46: AJUSTE positivo va al envasado que vence primero (aun saldo 0), nunca al no envasado; negativo FEFO; nota de espacios rechazada', () => {
  const e = estadoBase();
  // L-001 envasado saldo 0 vence antes; L-002 envasado con saldo vence después; L-003 vigente SIN envasar vence primero de todos.
  loteEnvasadoSaldoCero(e, 'L-001', AHORA + 10 * H);
  loteConStock(e, 'L-002', 3, AHORA + 20 * H);
  // Lote sin envasar (sin movimiento ENVASADO), vence antes que todos.
  e.lotes.push({ lote_id: 'L-003', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 5 * H, volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000, nota: '', mensaje: '' });

  const pos = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: 1, nota: 'cuadre', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(pos.ok, true);
  assert.strictEqual(pos.cambios.insertar.movimientos[0].lote_id, 'L-001'); // envasado que vence primero, aun saldo 0

  // Negativo FEFO: toma del vigente que vence primero con saldo (L-002).
  const neg = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: -1, nota: 'cuadre', procesado_en: '', hora: '' }, filaNum: 3 }, AHORA);
  assert.strictEqual(neg.ok, true);
  assert.strictEqual(neg.cambios.insertar.movimientos[0].lote_id, 'L-002');

  // Nota de espacios -> rechazada.
  const sinNota = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: 1, nota: '   ', procesado_en: '', hora: '' }, filaNum: 4 }, AHORA);
  assert.strictEqual(sinNota.ok, false);
});

test('P47: disponibilidad: 15 campos, cuatro bordes, puntos_encuentro como arreglo limpio', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 4);
  const d = Dominio.disponibilidad(e, AHORA);
  const campos = ['acepta_pedidos', 'pasas_activas', 'stock_disponible', 'precio_cop', 'max_vasos_por_pedido', 'ttl_reserva_min', 'proxima_tanda_texto', 'whatsapp_contacto', 'llave_pago', 'titular_llave', 'msg_aviso_datos', 'nombre_venta', 'puntos_encuentro', 'producto_nombre', 'capacidad_oz'];
  assert.deepStrictEqual(Object.keys(d).sort(), campos.slice().sort());
  assert.strictEqual(d.stock_disponible, 4);
  assert.strictEqual(d.precio_cop, 5000);
  assert.deepStrictEqual(d.puntos_encuentro, ['Parque', 'Portería']); // recorta, descarta vacío

  // Borde 1: producto inactivo.
  const e1 = estadoBase(); e1.productos[0].activo = false; loteConStock(e1, 'L-001', 4);
  const d1 = Dominio.disponibilidad(e1, AHORA);
  assert.strictEqual(d1.producto_nombre, '');
  assert.strictEqual(d1.capacidad_oz, null);
  assert.strictEqual(d1.precio_cop, 0);
  assert.strictEqual(d1.acepta_pedidos, false);
  assert.strictEqual(d1.stock_disponible, 0);

  // Borde 2: precio inválido con producto activo (conserva nombre y capacidad).
  const e2 = estadoBase(); e2.productos[0].precio_cop = '5.000'; loteConStock(e2, 'L-001', 4);
  const d2 = Dominio.disponibilidad(e2, AHORA);
  assert.strictEqual(d2.producto_nombre, 'Arroz mediano');
  assert.strictEqual(d2.capacidad_oz, 12);
  assert.strictEqual(d2.precio_cop, 0);
  assert.strictEqual(d2.acepta_pedidos, false);

  // Borde 3: stock inconsistente (acepta falso, stock 0, precio real).
  const e3 = estadoBase();
  e3.movimientos.push({ mov_id: 'M-1', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: '', pedido_id: '', cantidad: 3, costo_cop: '', nota: '' });
  const d3 = Dominio.disponibilidad(e3, AHORA);
  assert.strictEqual(d3.acepta_pedidos, false);
  assert.strictEqual(d3.stock_disponible, 0);
  assert.strictEqual(d3.precio_cop, 5000);

  // Borde 4: solo config.acepta_pedidos falso -> stock real.
  const e4 = estadoBase(); e4.config.acepta_pedidos = false; loteConStock(e4, 'L-001', 4);
  const d4 = Dominio.disponibilidad(e4, AHORA);
  assert.strictEqual(d4.acepta_pedidos, false);
  assert.strictEqual(d4.stock_disponible, 4);
});

test('P48: ttl_reserva_min de Config; vida_util_horas 72 -> 48; SIN_STOCK no mueve stock; no muta la entrada', () => {
  // ttl de Config = 45.
  const e = estadoBase(); e.config.ttl_reserva_min = 45;
  loteConStock(e, 'L-001', 3);
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA);
  assert.strictEqual(r.reservado_hasta, AHORA + 45 * MIN);

  // vida_util_horas 72 -> vence a las 48.
  const e2 = estadoBase(); e2.config.vida_util_horas = 72;
  const coc = Dominio.coccion(e2, { fila: { lote_id: '', volumen_neto_ml: 900, costo_total_lote_cop: 1000, cocinado_en: AHORA }, filaNum: 2 }, AHORA);
  assert.strictEqual(coc.cambios.actualizar[0].cambios.vence_en, AHORA + 48 * H);

  // SIN_STOCK no mueve stock.
  const e3 = estadoBase(); loteConStock(e3, 'L-001', 3);
  const antes = Dominio._saldoVigente(e3, AHORA);
  const ss = Dominio.ventaRapida(e3, { fila: { tipo: 'SIN_STOCK', cantidad: 2, procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(ss.ok, true);
  assert.ok(!ss.cambios.insertar.movimientos);
  assert.strictEqual(Dominio._saldoVigente(e3, AHORA), antes);

  // No muta la entrada.
  const e4 = estadoBase(); loteConStock(e4, 'L-001', 5);
  const snapshot = JSON.stringify(e4);
  Dominio.crearPedido(e4, payloadPedido({ cantidad: 2 }), AHORA);
  assert.strictEqual(JSON.stringify(e4), snapshot);
});

test('P49: PUNTO_ENCUENTRO con un punto de la lista -> creado; punto ajeno o lista vacía -> rechazado', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const ok = Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Parque', idempotency_key: 'clave-de-prueba-pe01' }), AHORA);
  assert.strictEqual(ok.ok, true);
  const ajeno = Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Otro lado', telefono: '3004445555', idempotency_key: 'clave-de-prueba-pe02' }), AHORA);
  assert.strictEqual(ajeno.ok, false);
  const e2 = estadoBase(); e2.config.puntos_encuentro = '   | ';
  loteConStock(e2, 'L-001', 3);
  const vacia = Dominio.crearPedido(e2, payloadPedido({ entrega_tipo: 'PUNTO_ENCUENTRO', apto_torre: 'Parque', idempotency_key: 'clave-de-prueba-pe03' }), AHORA);
  assert.strictEqual(vacia.ok, false);
});

// --------------------------------------------------------------------------
// Pruebas añadidas por el parche final (sin tocar P1–P49).
// --------------------------------------------------------------------------

test('P50: Item corrupto en pedido apartado -> disponibilidad falsa y stock 0; detención en crearPedido/confirmar/entregar', () => {
  function conItemCorrupto() {
    const e = estadoBase();
    loteConStock(e, 'L-001', 10);
    // Pedido CONFIRMADO (aparta) con Item de cantidad texto.
    e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-cor1', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN, entregado_en: '' });
    e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: '2', con_pasas: false, precio_unit_cop: 5000 });
    return e;
  }
  // disponibilidad: borde 3.
  const d = Dominio.disponibilidad(conItemCorrupto(), AHORA);
  assert.strictEqual(d.acepta_pedidos, false);
  assert.strictEqual(d.stock_disponible, 0);
  assert.strictEqual(d.precio_cop, 5000);
  // crearPedido nuevo se detiene.
  assert.strictEqual(Dominio.crearPedido(conItemCorrupto(), payloadPedido({ cantidad: 1, telefono: '3009990000', idempotency_key: 'clave-de-prueba-nvo1' }), AHORA).ok, false);
  // confirmar el propio pedido corrupto se detiene (Item inválido).
  assert.strictEqual(Dominio.confirmar(conItemCorrupto(), { pedido_id: 'P-0001' }, AHORA).ok, false);
  // entregar se detiene y no marca ENTREGADO.
  const ee = conItemCorrupto();
  ee.pedidos[0].estado_pago = 'VERIFICADO';
  const en = Dominio.entregar(ee, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(en.ok, false);
  assert.strictEqual(ee.pedidos[0].estado_pedido, 'CONFIRMADO'); // no cambió a ENTREGADO
});

test('P51: cantidad_con_pasas vacío/espacios -> crearPedido rechaza; undefined/null -> 0; VENTA con "" -> 0', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: '', idempotency_key: 'clave-de-prueba-cp01' }), AHORA).ok, false);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: ' ', idempotency_key: 'clave-de-prueba-cp02' }), AHORA).ok, false);
  const rU = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: undefined, idempotency_key: 'clave-de-prueba-cp03' }), AHORA);
  assert.strictEqual(rU.ok, true);
  assert.strictEqual(rU.resumen, '2 MEDIANO (sin pasas)');
  const rN = Dominio.crearPedido(e, payloadPedido({ cantidad: 2, cantidad_con_pasas: null, telefono: '3008887777', idempotency_key: 'clave-de-prueba-cp04' }), AHORA);
  assert.strictEqual(rN.ok, true);
  assert.strictEqual(rN.resumen, '2 MEDIANO (sin pasas)');
  // VENTA con cantidad_con_pasas '' -> 0.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 5);
  const v = Dominio.ventaRapida(e2, { fila: { tipo: 'VENTA', cantidad: 2, cantidad_con_pasas: '', medio_pago: 'EFECTIVO', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.cambios.insertar.items.length, 1);
  assert.strictEqual(v.cambios.insertar.items[0].con_pasas, false);
});

test('P52: yaHecho en Venta_rapida: clave prefijo (VR-2-<seg> vs VR-2-<seg>0) y otro tipo no colisionan', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 10);
  // seg deriva de un timestamp válido (>= inicio_sistema).
  const seg = Math.floor(AHORA / 1000);
  // Notas previas AJUSTE cuyas claves TIENEN como prefijo textual a 'VR-2-<seg>'
  // pero NO son esa clave: 'VR-2-<seg>0' (seg con un 0 extra) y 'VR-2-<seg>9 cuadre'.
  e.movimientos.push({ mov_id: 'M-9000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'AJUSTE', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 1, costo_cop: '', nota: 'VR-2-' + seg + '0' });
  e.movimientos.push({ mov_id: 'M-9001', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'AJUSTE', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 1, costo_cop: '', nota: 'VR-2-' + seg + '9 cuadre' });
  // Fila 2, hora seg*1000 -> clave exacta VR-2-<seg>. No debe tomarse como ya hecha.
  const r = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: 1, nota: 'otro', procesado_en: '', hora: seg * 1000 }, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, true);
  assert.ok(r.cambios.insertar.movimientos && r.cambios.insertar.movimientos.length === 1);
  // Otro tipo (MERMA) con la MISMA clave exacta que un AJUSTE existente no colisiona.
  e.movimientos.push({ mov_id: 'M-9002', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'AJUSTE', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: 1, costo_cop: '', nota: 'VR-5-' + seg });
  const r2 = Dominio.ventaRapida(e, { fila: { tipo: 'MERMA', cantidad: 1, nota: 'm', procesado_en: '', hora: seg * 1000 }, filaNum: 5 }, AHORA);
  assert.strictEqual(r2.ok, true);
  assert.ok(r2.cambios.insertar.movimientos && r2.cambios.insertar.movimientos.length === 1);
  // Mismo tipo y misma clave exacta sí se detecta (solo marca la fila).
  const r3 = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: 1, nota: 'x', procesado_en: '', hora: seg * 1000 }, filaNum: 5 }, AHORA);
  assert.strictEqual(r3.ok, true);
  assert.deepStrictEqual(r3.cambios.insertar, {});
});

test('P53: _vrVentaCompletar con Items+Pago VERIFICADO y producto inactivo/cantidad distinta -> completa por Items sin duplicar; solo Pago de otro estado -> exige medio_pago', () => {
  const hora = AHORA;
  const claveVR = 'VR-2-' + Math.floor(hora / 1000);
  // Items (2 vasos) + Pago VERIFICADO ya escritos; falta ENTREGA y estados. Producto inactivo.
  const e = estadoBase();
  e.productos[0].activo = false;
  loteConStock(e, 'L-001', 5);
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: '', metodo_previsto: 'EFECTIVO', canal: 'PRESENCIAL', idempotency_key: claveVR, total_calculado_cop: 10000, resumen: '', entregado_en: '' });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  e.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: hora, monto_cop: 10000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  // fila.cantidad distinta (5) y producto inactivo: mandan los Items.
  const r = Dominio.ventaRapida(e, { fila: { tipo: 'VENTA', cantidad: 5, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.pedido_id, 'P-0001');
  assert.strictEqual(r.total_cop, 10000); // de los Items
  assert.ok(!r.cambios.insertar.items || r.cambios.insertar.items.length === 0);
  assert.ok(!r.cambios.insertar.pagos || r.cambios.insertar.pagos.length === 0); // ya hay VERIFICADO
  assert.strictEqual(r.cambios.insertar.movimientos.reduce((s, m) => s + Math.abs(m.cantidad), 0), 2);

  // Solo hay Pago en otro estado (DEVUELTO): sin Items, exige medio_pago y crea VERIFICADO.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 5);
  e2.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: '', metodo_previsto: 'EFECTIVO', canal: 'PRESENCIAL', idempotency_key: claveVR, total_calculado_cop: '', resumen: '', entregado_en: '' });
  e2.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: hora, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'DEVUELTO', referencia_manual: '' });
  // Sin medio_pago válido -> rechazo.
  const bad = Dominio.ventaRapida(e2, { fila: { tipo: 'VENTA', cantidad: 1, medio_pago: 'TARJETA', procesado_en: '', hora: hora }, filaNum: 2 }, AHORA);
  assert.strictEqual(bad.ok, false);
  // Con medio_pago válido -> crea Pago VERIFICADO e Items.
  const good = Dominio.ventaRapida(e2, { fila: { tipo: 'VENTA', cantidad: 1, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, AHORA);
  assert.strictEqual(good.ok, true);
  assert.strictEqual(good.cambios.insertar.pagos.length, 1);
  assert.strictEqual(good.cambios.insertar.pagos[0].estado, 'VERIFICADO');
  assert.strictEqual(good.cambios.insertar.items.length, 1);
});

test('P54: verificado sobre ENTREGADO mantiene ENTREGADO; recuperación sobre CANCELADO mantiene CANCELADO y avisa; total corrupto -> rechazado', () => {
  // ENTREGADO: estado_pago PENDIENTE (raro pero posible); mantiene ENTREGADO.
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'ENTREGADO', estado_pago: 'PENDIENTE', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-ent1', total_calculado_cop: 5000, entregado_en: AHORA });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  const v = Dominio.verificado(e, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(v.ok, true);
  assert.strictEqual(v.estado_pedido, 'ENTREGADO');
  assert.strictEqual(v.cambios.actualizar[0].cambios.estado_pedido, undefined); // no se promueve

  // Recuperación sobre CANCELADO: hay VERIFICADO en Pagos pero estado_pago PENDIENTE y pedido CANCELADO.
  const e2 = estadoBase();
  loteConStock(e2, 'L-001', 3);
  e2.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CANCELADO', estado_pago: 'PENDIENTE', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-can9', total_calculado_cop: 5000 });
  e2.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  e2.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  const v2 = Dominio.verificado(e2, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(v2.ok, true);
  assert.strictEqual(v2.estado_pedido, 'CANCELADO');
  assert.strictEqual(v2.cambios.actualizar[0].cambios.estado_pedido, undefined);
  assert.match(v2.mensaje, /cancelado/);

  // total_calculado_cop corrupto -> rechazado (camino normal).
  const e3 = estadoBase();
  loteConStock(e3, 'L-001', 3);
  e3.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-tot1', total_calculado_cop: '5.000', reservado_hasta: AHORA + 30 * MIN });
  e3.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  assert.strictEqual(Dominio.verificado(e3, { pedido_id: 'P-0001' }, AHORA).ok, false);
});

test('P55: devuelto con Pagos.monto_cop "5.000" -> rechazado (sin fallback)', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'ENTREGADO', estado_pago: 'VERIFICADO', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-dv01', total_calculado_cop: 5000, entregado_en: AHORA });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  e.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: '5.000', metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  const d = Dominio.devuelto(e, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(d.ok, false);
});

test('P56: lote_id " L-001 " y referencia_id " MEDIANO " con espacios -> validan, suman y descuentan igual', () => {
  const e = estadoBase();
  // Lote con id con espacios.
  e.lotes.push({ lote_id: ' L-001 ', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: AHORA + 24 * H, volumen_neto_ml: 1500, vasos_a_envasar: 5, costo_total_lote_cop: 1000, nota: '', mensaje: '' });
  // ENVASADO con referencia y lote con espacios.
  e.movimientos.push({ mov_id: 'M-0001', negocio_id: 'arroz-2026', creado_en: AHORA - H, tipo: 'ENVASADO', referencia_id: ' MEDIANO ', lote_id: ' L-001 ', pedido_id: '', cantidad: 5, costo_cop: '', nota: '' });
  // §4 no se detiene (el lote existe tras recortar) y saldo = 5.
  assert.strictEqual(Dominio._validarMovimientosMediano(e).ok, true);
  assert.strictEqual(Dominio._saldoVigente(e, AHORA), 5);
  // Un pedido confirma y entrega 2; descuenta igual.
  const r = Dominio.crearPedido(e, payloadPedido({ cantidad: 2 }), AHORA); aplicar(e, r);
  const v = Dominio.verificado(e, { pedido_id: r.pedido_id }, AHORA); aplicar(e, v);
  const en = Dominio.entregar(e, { pedido_id: r.pedido_id }, AHORA);
  assert.strictEqual(en.ok, true);
  assert.strictEqual(en.cambios.insertar.movimientos.reduce((s, m) => s + Math.abs(m.cantidad), 0), 2);
  aplicar(e, en);
  assert.strictEqual(Dominio._saldoVigente(e, AHORA), 3);
});

test('P57: MERMA con vence_en vacío queda tras los vencidos con fecha real y antes de los vigentes (sin NaN)', () => {
  const e = estadoBase();
  // L-001: vencido con fecha real (AHORA - 2h). No vigente.
  loteConStock(e, 'L-001', 3, AHORA - 2 * H);
  // L-002: vence_en vacío. No vigente, pero ordena como Infinity (después de los vencidos con fecha).
  e.lotes.push({ lote_id: 'L-002', negocio_id: 'arroz-2026', cocinado_en: AHORA - H, vence_en: '', volumen_neto_ml: 900, vasos_a_envasar: 3, costo_total_lote_cop: 1000, nota: '', mensaje: '' });
  e.movimientos.push({ mov_id: 'M-5000', negocio_id: 'arroz-2026', creado_en: AHORA - H, tipo: 'ENVASADO', referencia_id: 'MEDIANO', lote_id: 'L-002', pedido_id: '', cantidad: 3, costo_cop: '', nota: '' });
  // L-003: vigente.
  loteConStock(e, 'L-003', 3, AHORA + 10 * H);

  // Merma de 5: 3 del vencido con fecha (L-001), luego 2 del de vence_en vacío (L-002).
  const r = Dominio.ventaRapida(e, { fila: { tipo: 'MERMA', cantidad: 5, nota: 'daño', procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(r.ok, true);
  // Sin NaN en ninguna cantidad.
  for (const m of r.cambios.insertar.movimientos) {
    assert.strictEqual(typeof m.cantidad, 'number');
    assert.strictEqual(isNaN(m.cantidad), false);
  }
  // Orden: primero L-001 (vencido con fecha), luego L-002 (vence_en vacío). L-003 (vigente) no se toca.
  assert.strictEqual(r.cambios.insertar.movimientos[0].lote_id, 'L-001');
  const porLote = {};
  r.cambios.insertar.movimientos.forEach((m) => { porLote[m.lote_id] = (porLote[m.lote_id] || 0) + Math.abs(m.cantidad); });
  assert.strictEqual(porLote['L-001'], 3);
  assert.strictEqual(porLote['L-002'], 2);
  assert.strictEqual(porLote['L-003'], undefined);
});

test('P58: AJUSTE nota true, apto_torre true, nota_cliente true, telefono true -> rechazados / null', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  // AJUSTE con nota booleana.
  const aj = Dominio.ventaRapida(e, { fila: { tipo: 'AJUSTE', cantidad: 1, nota: true, procesado_en: '', hora: '' }, filaNum: 2 }, AHORA);
  assert.strictEqual(aj.ok, false);
  // crearPedido con apto_torre booleano.
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ entrega_tipo: 'APARTAMENTO', apto_torre: true, idempotency_key: 'clave-de-prueba-ap99' }), AHORA).ok, false);
  // crearPedido con nota_cliente booleana.
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ nota_cliente: true, idempotency_key: 'clave-de-prueba-nc99' }), AHORA).ok, false);
  // _normalizarTelefono(true) -> null.
  assert.strictEqual(Dominio._normalizarTelefono(true), null);
});

test('P59: recuperación entregar con faltan<=0 y entregado_en previo -> conserva entregado_en', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  const previo = AHORA - 2 * H;
  // Pedido con ENTREGA completa (2) pero estado_pedido aún CONFIRMADO; entregado_en ya escrito.
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'VERIFICADO', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-rec1', total_calculado_cop: 10000, entregado_en: previo });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  e.movimientos.push({ mov_id: 'M-5000', negocio_id: 'arroz-2026', creado_en: previo, tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-0001', cantidad: -2, costo_cop: '', nota: '' });
  const r = Dominio.entregar(e, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.cambios.insertar, {}); // sin stock nuevo
  assert.strictEqual(r.cambios.actualizar[0].cambios.estado_pedido, 'ENTREGADO');
  assert.strictEqual(r.cambios.actualizar[0].cambios.entregado_en, previo); // conserva el previo
});

test('P60: verificado se detiene si otro pedido apartado tiene Item corrupto (no promueve a CONFIRMADO)', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 10);
  // Otro pedido CONFIRMADO (aparta) con Item de cantidad texto.
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'VERIFICADO', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3000000001', idempotency_key: 'clave-de-prueba-ap60', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  e.pagos.push({ pago_id: 'PG-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: 'VERIFICADO', referencia_manual: '' });
  e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: '2', con_pasas: false, precio_unit_cop: 5000 });
  // Pedido objetivo NUEVO, Items válidos, pago pendiente.
  e.pedidos.push({ pedido_id: 'P-0002', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3000000002', idempotency_key: 'clave-de-prueba-obj60', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  e.items.push({ item_id: 'I-0002', pedido_id: 'P-0002', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  // verificado va a leer stock para decidir CONFIRMADO; se detiene por el Item corrupto apartado.
  const v = Dominio.verificado(e, { pedido_id: 'P-0002' }, AHORA);
  assert.strictEqual(v.ok, false);
});

test('P61: pedido_id y Pagos.estado con espacios -> apartan, no duplican Items/pago/devolución y bloquean cancelar', () => {
  // (a) Web: reintento incompleto con Items cuyo pedido_id lleva espacios -> no duplica Items.
  const eW = estadoBase();
  loteConStock(eW, 'L-001', 5);
  eW.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-0001', total_calculado_cop: '', resumen: '' });
  eW.items.push({ item_id: 'I-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  const rW = Dominio.crearPedido(eW, payloadPedido({ cantidad: 2, idempotency_key: 'clave-de-prueba-0001' }), AHORA);
  assert.strictEqual(rW.ok, true);
  assert.strictEqual(rW.pedido_id, 'P-0001');
  assert.ok(!rW.cambios.insertar.items || rW.cambios.insertar.items.length === 0); // no duplica Items
  assert.strictEqual(rW.total_calculado_cop, 10000);

  // (a') El pedido con Item de pedido_id con espacios aparta correctamente.
  const eAp = estadoBase();
  loteConStock(eAp, 'L-001', 2);
  eAp.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'CONFIRMADO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-ap61', total_calculado_cop: 10000, reservado_hasta: AHORA + 30 * MIN });
  eAp.items.push({ item_id: 'I-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  assert.strictEqual(Dominio._disponible(eAp, AHORA, null), 0); // aparta los 2

  // (b) Presencial: reintento incompleto con Pago ' VERIFICADO ' -> no duplica pago.
  const hora = AHORA;
  const claveVR = 'VR-2-' + Math.floor(hora / 1000);
  const eP = estadoBase();
  loteConStock(eP, 'L-001', 5);
  eP.pedidos.push({ pedido_id: 'P-0001', estado_pedido: '', estado_pago: '', metodo_previsto: 'EFECTIVO', canal: 'PRESENCIAL', idempotency_key: claveVR, total_calculado_cop: 10000, resumen: '', entregado_en: '' });
  eP.items.push({ item_id: 'I-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 2, con_pasas: false, precio_unit_cop: 5000 });
  eP.pagos.push({ pago_id: 'PG-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', registrado_en: hora, monto_cop: 10000, metodo_real: 'EFECTIVO', estado: ' VERIFICADO ', referencia_manual: '' });
  const rP = Dominio.ventaRapida(eP, { fila: { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, AHORA);
  assert.strictEqual(rP.ok, true);
  assert.ok(!rP.cambios.insertar.items || rP.cambios.insertar.items.length === 0); // no duplica Items
  assert.ok(!rP.cambios.insertar.pagos || rP.cambios.insertar.pagos.length === 0); // no duplica pago (estado con espacios)

  // (c) devuelto no duplica cuando ya hay ' DEVUELTO ' con pedido_id con espacios.
  const eD = estadoBase();
  loteConStock(eD, 'L-001', 3);
  eD.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'ENTREGADO', estado_pago: 'DEVUELTO', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-dev61', total_calculado_cop: 5000, entregado_en: AHORA });
  eD.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  eD.pagos.push({ pago_id: 'PG-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: ' VERIFICADO ', referencia_manual: '' });
  eD.pagos.push({ pago_id: 'PG-0002', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: ' DEVUELTO ', referencia_manual: '' });
  const d = Dominio.devuelto(eD, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(d.ok, false); // ya hay DEVUELTO (con espacios) y estado_pago DEVUELTO

  // (d) cancelar bloquea con ' VERIFICADO ' sin devolver (pedido_id con espacios).
  const eC = estadoBase();
  loteConStock(eC, 'L-001', 3);
  eC.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-can61', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  eC.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 1, con_pasas: false, precio_unit_cop: 5000 });
  eC.pagos.push({ pago_id: 'PG-0001', pedido_id: ' P-0001 ', negocio_id: 'arroz-2026', registrado_en: AHORA, monto_cop: 5000, metodo_real: 'EFECTIVO', estado: ' VERIFICADO ', referencia_manual: '' });
  const c = Dominio.cancelar(eC, { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(c.ok, false);
});

// --------------------------------------------------------------------------
// Prompt 2.5 (contrato v7): P62-P66.
// --------------------------------------------------------------------------

test('P62: disponibilidad recorta textos de Config y producto_nombre (espacios -> "")', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  e.config.nombre_venta = '   ';          // solo espacios -> ''
  e.config.whatsapp_contacto = '  3001  '; // recorta
  e.config.llave_pago = '   ';            // -> ''
  e.productos[0].nombre = '  Arroz  ';    // producto_nombre -> 'Arroz'
  const d = Dominio.disponibilidad(e, AHORA);
  assert.strictEqual(d.nombre_venta, '');
  assert.strictEqual(d.whatsapp_contacto, '3001');
  assert.strictEqual(d.llave_pago, '');
  assert.strictEqual(d.producto_nombre, 'Arroz');
  // producto_nombre con solo espacios -> ''.
  const e2 = estadoBase(); loteConStock(e2, 'L-001', 3);
  e2.productos[0].nombre = '   ';
  assert.strictEqual(Dominio.disponibilidad(e2, AHORA).producto_nombre, '');
});

test('P63: idempotency_key que empieza por "-" -> rechazada antes de buscar', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  // La clave existe como pedido completo, pero igual debe rechazarse por formato.
  e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', canal: 'WEB', telefono: '3001234567', idempotency_key: '-123456789012345', total_calculado_cop: 5000, reservado_hasta: AHORA + 30 * MIN });
  const r = Dominio.crearPedido(e, payloadPedido({ idempotency_key: '-123456789012345' }), AHORA);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.pedido_id, null);
  assert.strictEqual(r.total_calculado_cop, 0);
});

test('P64: recuperación parcial de entregar (faltan > 0)', () => {
  // Base: pedido 3 vasos, 2 entregados (ENTREGA previa), falta 1.
  function base(estadoPago, estadoPedido, entregadoEn) {
    const e = estadoBase();
    loteConStock(e, 'L-001', 5);
    e.pedidos.push({ pedido_id: 'P-0001', estado_pedido: estadoPedido, estado_pago: estadoPago, metodo_previsto: 'EFECTIVO', canal: 'WEB', telefono: '3001234567', idempotency_key: 'clave-de-prueba-p640', total_calculado_cop: 15000, reservado_hasta: AHORA + 30 * MIN, entregado_en: entregadoEn });
    e.items.push({ item_id: 'I-0001', pedido_id: 'P-0001', negocio_id: 'arroz-2026', producto_id: 'MEDIANO', cantidad: 3, con_pasas: false, precio_unit_cop: 5000 });
    e.movimientos.push({ mov_id: 'M-5000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-0001', cantidad: -2, costo_cop: '', nota: '' });
    return e;
  }
  // Pago no verificado -> rechazado.
  assert.strictEqual(Dominio.entregar(base('PENDIENTE', 'CONFIRMADO', ''), { pedido_id: 'P-0001' }, AHORA).ok, false);
  // CANCELADO -> rechazado (aunque hubiera pago).
  assert.strictEqual(Dominio.entregar(base('VERIFICADO', 'CANCELADO', ''), { pedido_id: 'P-0001' }, AHORA).ok, false);
  // ENTREGADO sin entregado_en, pago VERIFICADO, saldo vigente suficiente (quedan 3, falta 1) -> ok.
  const okRes = Dominio.entregar(base('VERIFICADO', 'ENTREGADO', ''), { pedido_id: 'P-0001' }, AHORA);
  assert.strictEqual(okRes.ok, true);
  assert.strictEqual(okRes.cambios.insertar.movimientos.reduce((s, m) => s + Math.abs(m.cantidad), 0), 1);
  // Mismo caso pero sin saldo vigente suficiente -> rechazado por saldo vigente.
  const eSin = base('VERIFICADO', 'ENTREGADO', '');
  // Vaciar el lote salvo lo ya entregado: dejar saldo 0 restando el resto.
  eSin.movimientos.push({ mov_id: 'M-5001', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'MERMA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: '', cantidad: -3, costo_cop: '', nota: '' });
  assert.strictEqual(Dominio.entregar(eSin, { pedido_id: 'P-0001' }, AHORA).ok, false);
});

test('P65: fila ENTREGA MEDIANO con cantidad positiva (+2) -> stock inconsistente (sin Math.abs)', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 5);
  // ENTREGA corrupta: cantidad positiva.
  e.movimientos.push({ mov_id: 'M-7000', negocio_id: 'arroz-2026', creado_en: AHORA, tipo: 'ENTREGA', referencia_id: 'MEDIANO', lote_id: 'L-001', pedido_id: 'P-9', cantidad: 2, costo_cop: '', nota: '' });
  // _validarMovimientosMediano detiene.
  const chk = Dominio._validarMovimientosMediano(e);
  assert.strictEqual(chk.ok, false);
  // Operaciones de §4 se detienen: disponibilidad y crearPedido.
  const d = Dominio.disponibilidad(e, AHORA);
  assert.strictEqual(d.acepta_pedidos, false);
  assert.strictEqual(d.stock_disponible, 0);
  assert.strictEqual(Dominio.crearPedido(e, payloadPedido({ cantidad: 1 }), AHORA).ok, false);
});

test('P66: ventaRapida con hora vacía y ahoraMs < inicio_sistema -> rechazada', () => {
  const e = estadoBase();
  loteConStock(e, 'L-001', 3);
  const antesDelInicio = INICIO - H; // ahoraMs anterior al inicio del sistema
  const r = Dominio.ventaRapida(e, { fila: { tipo: 'MUESTRA', cantidad: 1, nota: '', procesado_en: '', hora: '' }, filaNum: 2 }, antesDelInicio);
  assert.strictEqual(r.ok, false);
});

test('P67: VENTA sobre presencial CANCELADO -> ok:false, sin sellar total_cop ni procesado_en', () => {
  const hora = AHORA;
  const claveVR = 'VR-2-' + Math.floor(hora / 1000);

  // Caso A: presencial cancelado tras corte en paso 1 (estado_pago: '').
  const eA = estadoBase();
  loteConStock(eA, 'L-001', 5);
  eA.pedidos.push({
    pedido_id: 'P-0001', estado_pedido: 'CANCELADO', estado_pago: '',
    metodo_previsto: 'EFECTIVO', canal: 'PRESENCIAL', idempotency_key: claveVR,
    total_calculado_cop: 10000, resumen: '2 MEDIANO (sin pasas)', entregado_en: '',
  });
  const rA = Dominio.ventaRapida(eA, { fila: { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, hora);
  assert.strictEqual(rA.ok, false);
  assert.deepStrictEqual(rA.cambios.insertar, {});
  assert.deepStrictEqual(rA.cambios.actualizar, []);
  assert.match(rA.mensaje, /cancel/i);

  // Caso B: estado_pedido con espacios ' CANCELADO ' (tras _norm sigue siendo CANCELADO).
  const eB = estadoBase();
  loteConStock(eB, 'L-001', 5);
  eB.pedidos.push({
    pedido_id: 'P-0001', estado_pedido: ' CANCELADO ', estado_pago: 'DEVUELTO',
    metodo_previsto: 'EFECTIVO', canal: 'PRESENCIAL', idempotency_key: claveVR,
    total_calculado_cop: 10000, resumen: '2 MEDIANO (sin pasas)', entregado_en: '',
  });
  const rB = Dominio.ventaRapida(eB, { fila: { tipo: 'VENTA', cantidad: 2, medio_pago: 'EFECTIVO', procesado_en: '', hora: hora }, filaNum: 2 }, hora);
  assert.strictEqual(rB.ok, false);
  assert.deepStrictEqual(rB.cambios.insertar, {});
  assert.deepStrictEqual(rB.cambios.actualizar, []);
  assert.match(rB.mensaje, /cancel/i);
});
