'use strict';

// Texto del aviso de Telegram (contrato v7, §3 y §5). Carga solo src/Telegram.gs
// en un contexto vm. El Total sale en pesos ($10.000); el resto de líneas no cambia.

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');

const CODIGO = fs.readFileSync(path.join(__dirname, '..', 'src', 'Telegram.gs'), 'utf8');

function cargar(globales) {
  const ctx = vm.createContext(Object.assign({}, globales || {}));
  vm.runInContext(CODIGO, ctx, { filename: 'Telegram.gs' });
  return ctx;
}

const T = cargar();

const NOTA_COMPUESTA = 'Otro lugar: Salón comunal | Hora de entrega: Tarde (2 a 6 p. m.) | Sin canela';

const FILA = Object.freeze({
  pedido_id: 'P-0007',
  estado_pedido: 'NUEVO',
  resumen: '2 MEDIANO (1 con pasas)',
  cliente_nombre: 'Ana Pérez',
  telefono: '3001234567',
  entrega_tipo: 'PUNTO_ENCUENTRO',
  apto_torre: 'Otro lugar',
  metodo_previsto: 'LLAVE',
  nota_cliente: NOTA_COMPUESTA,
  total_calculado_cop: 10000,
});

function fila(cambios) {
  return Object.assign({}, FILA, cambios || {});
}

function lineas(f) {
  return T.telegramTextoPedido_(f).split('\n');
}

test('T7 Total en pesos con punto de miles; las demás líneas siguen iguales', () => {
  assert.equal(T.telegramTextoPedido_(FILA), [
    'Nuevo pedido P-0007',
    'Estado: NUEVO',
    'Resumen: 2 MEDIANO (1 con pasas)',
    'Cliente: Ana Pérez',
    'Tel: 3001234567',
    'Entrega: PUNTO_ENCUENTRO',
    'Lugar: Otro lugar',
    'Metodo: LLAVE',
    'Nota: ' + NOTA_COMPUESTA,
    'Total: $10.000',
  ].join('\n'));

  const casos = [
    [10000, 'Total: $10.000'], [1234567, 'Total: $1.234.567'], [5000, 'Total: $5.000'],
    [999, 'Total: $999'], [1000, 'Total: $1.000'], [12500.6, 'Total: $12.501'], [0, 'Total: $0'],
  ];
  for (const [total, linea] of casos) {
    const l = lineas(fila({ total_calculado_cop: total }));
    assert.equal(l[l.length - 1], linea, String(total));
  }
  // Lo que no es un número finito se imprime como texto (telegramTxt_), sin '$'.
  for (const otro of ['10000', ' 10.000 ', NaN, Infinity, true, null, undefined]) {
    assert.equal(T.telegramCOP_(otro), T.telegramTxt_(otro), String(otro));
  }
  assert.equal(lineas(fila({ total_calculado_cop: '10000' })).pop(), 'Total: 10000');
  // Total vacío: sin línea Total, como antes.
  for (const vacio of ['', '   ', null, undefined]) {
    assert.ok(!lineas(fila({ total_calculado_cop: vacio })).some((l) => l.startsWith('Total:')), String(vacio));
  }
  // telegramCOP_ se usa solo en la línea Total (definición + un uso).
  assert.equal((CODIGO.match(/telegramCOP_\(/g) || []).length, 2);
  assert.ok(!/\.toLocaleString\s*\(/.test(CODIGO), 'sin llamadas a toLocaleString');
});

test('T7 Nota en texto plano: hora sola, texto solo o compuesta; vacía se omite', () => {
  const notaDe = (nota) => lineas(fila({ nota_cliente: nota })).filter((l) => l.startsWith('Nota:'));
  assert.deepEqual(notaDe('Hora de entrega: Tarde (2 a 6 p. m.)'), ['Nota: Hora de entrega: Tarde (2 a 6 p. m.)']);
  assert.deepEqual(notaDe('sin canela'), ['Nota: sin canela']);
  assert.deepEqual(notaDe('Otro lugar: X | Hora de entrega: Y | Z'), ['Nota: Otro lugar: X | Hora de entrega: Y | Z']);
  assert.deepEqual(notaDe('<b>hola</b> *sin* _canela_'), ['Nota: <b>hola</b> *sin* _canela_'], 'sin escapes: texto plano');
  for (const vacia of ['', '   ', null, undefined]) {
    const l = lineas(fila({ nota_cliente: vacia }));
    assert.ok(!l.some((x) => x.startsWith('Nota:')), 'nota ' + JSON.stringify(vacia));
    assert.equal(l.length, 9, 'las otras 9 líneas siguen');
    assert.equal(l[6], 'Lugar: Otro lugar');
    assert.equal(l[8], 'Total: $10.000');
  }
  assert.ok(lineas(FILA).includes('Lugar: Otro lugar'));
});

test('T7 se envía en texto plano: sin parse_mode', () => {
  const llamadas = [];
  const props = { TELEGRAM_BOT_TOKEN: 'token-x', TELEGRAM_CHAT_ID: 'chat-x' };
  const ctx = cargar({
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] || null }) },
    UrlFetchApp: {
      fetch: (url, opciones) => {
        llamadas.push({ url, opciones });
        return { getResponseCode: () => 200, getContentText: () => '{"ok":true}' };
      },
    },
  });
  const texto = ctx.telegramTextoPedido_(FILA);
  const r = ctx.telegramEnviar_(texto);
  assert.equal(r.ok, true);
  assert.equal(llamadas.length, 1);
  const cuerpo = JSON.parse(llamadas[0].opciones.payload);
  assert.deepEqual(Object.keys(cuerpo).sort(), ['chat_id', 'disable_web_page_preview', 'text']);
  assert.equal(cuerpo.text, texto);
  assert.ok(cuerpo.text.includes('Total: $10.000'));
  assert.ok(!/parse_mode\s*:/.test(CODIGO), 'Telegram.gs no fija parse_mode');
});
