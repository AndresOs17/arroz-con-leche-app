'use strict';
// Regresiones de RepoSheets.gs: fórmulas por reescritura de fila, huecos en
// bloque contiguo y COMPRA escrita a mano sin mov_id.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ctx = {};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'src', 'RepoSheets.gs'), 'utf8'), ctx);

// Hoja mínima en memoria que además anota cada celda escrita.
function hojaFalsa(encabezados, filas, alto) {
  const celdas = [encabezados.slice()];
  for (let i = 0; i < alto - 1; i++) {
    const f = filas[i] || {};
    celdas.push(encabezados.map((h) => (h in f ? f[h] : '')));
  }
  const escritas = [];
  const hoja = {
    getLastColumn: () => encabezados.length,
    getMaxRows: () => alto,
    getRange(fila, col, nf = 1, nc = 1) {
      const escribir = (r, c, v) => { celdas[r][c] = v; escritas.push(encabezados[c]); };
      return {
        getValues: () => Array.from({ length: nf }, (_, i) =>
          Array.from({ length: nc }, (_, j) => celdas[fila - 1 + i][col - 1 + j])),
        getValue: () => celdas[fila - 1][col - 1],
        setValues: (m) => m.forEach((r, i) => r.forEach((v, j) => escribir(fila - 1 + i, col - 1 + j, v))),
        setValue: (v) => escribir(fila - 1, col - 1, v),
      };
    },
  };
  const celda = (nombre, fila) => celdas[fila - 1][encabezados.indexOf(nombre)];
  return { ss: { getSheetByName: () => hoja }, escritas, celda };
}

test('G1: actualizar un pedido no reescribe las celdas de texto del cliente', () => {
  const h = hojaFalsa(
    ['cliente_nombre', 'estado_pedido', 'estado_pago', 'nota_cliente'],
    [{ cliente_nombre: '=1+1', estado_pedido: 'NUEVO', estado_pago: 'PENDIENTE', nota_cliente: '=2+2' }],
    5
  );
  ctx.repoActualizarFilaNum_(h.ss, 'Pedidos', 2, { estado_pedido: 'CONFIRMADO', estado_pago: 'VERIFICADO' });
  assert.deepStrictEqual(h.escritas.slice().sort(), ['estado_pago', 'estado_pedido']);
  assert.strictEqual(h.celda('estado_pedido', 2), 'CONFIRMADO');
  assert.strictEqual(h.celda('estado_pago', 2), 'VERIFICADO');
});

test('G2: un hueco de una fila no bloquea una inserción de dos', () => {
  const h = hojaFalsa(['item_id', 'pedido_id'], [{ item_id: 'I-0001' }, {}, { item_id: 'I-0003' }], 10);
  ctx.repoInsertarLote_(h.ss, 'Items', [
    { item_id: 'I-0004', pedido_id: 'P-0002' },
    { item_id: 'I-0005', pedido_id: 'P-0002' },
  ]);
  assert.strictEqual(h.celda('item_id', 3), '');
  assert.strictEqual(h.celda('item_id', 5), 'I-0004');
  assert.strictEqual(h.celda('item_id', 6), 'I-0005');
});

test('G3: una COMPRA sin mov_id no se sobrescribe', () => {
  const h = hojaFalsa(
    ['mov_id', 'tipo', 'costo_cop'],
    [{ mov_id: 'M-0001', tipo: 'ENVASADO' }, { tipo: 'COMPRA', costo_cop: 30000 }],
    10
  );
  ctx.repoInsertarLote_(h.ss, 'Movimientos', [{ mov_id: 'M-0002', tipo: 'ENTREGA' }]);
  assert.strictEqual(h.celda('tipo', 3), 'COMPRA');
  assert.strictEqual(h.celda('costo_cop', 3), 30000);
  assert.strictEqual(h.celda('mov_id', 4), 'M-0002');
});
