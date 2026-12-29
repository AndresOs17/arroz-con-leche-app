/**
 * RepoSheets.gs — Acceso a Google Sheets para venta-v1 (contrato v7).
 *
 * Sin funciones públicas: todo termina en `_`. Acceso SIEMPRE por nombre de
 * encabezado (fila 1). Prohibido appendRow / getLastRow. Recibe el `ss` ya
 * abierto (no llama openById por pestaña).
 *
 * El protocolo físico de 3 pasos (§8) se planifica con la función PURA
 * `repoPlanificarCambios_(cambios)` (sin APIs de Google, testeable en Node vm)
 * y lo ejecuta `repoEjecutarPlan_(ss, plan)`.
 */

// --------------------------------------------------------------------------
// Constantes de estructura
// --------------------------------------------------------------------------

// Columnas de fecha por pestaña (se convierten ms <-> Date).
var REPO_COLS_FECHA_ = {
  Pedidos: ['creado_en', 'reservado_hasta', 'entregado_en', 'alerta_enviada'],
  Lotes: ['cocinado_en', 'vence_en'],
  Movimientos: ['creado_en'],
  Pagos: ['registrado_en'],
  Venta_rapida: ['hora', 'procesado_en'],
};

// Columna clave para decidir la primera fila libre al insertar.
var REPO_CLAVE_ = {
  Pedidos: 'pedido_id',
  Items: 'item_id',
  Pagos: 'pago_id',
  Movimientos: 'mov_id',
  Lotes: 'lote_id',
  Venta_rapida: 'tipo',
};

// Campos de Config que deben llegar como string recortado.
var REPO_CONFIG_TEXTO_ = [
  'whatsapp_contacto', 'llave_pago', 'titular_llave', 'proxima_tanda_texto',
  'msg_aviso_datos', 'nombre_venta', 'puntos_encuentro',
];

// Campos a recortar (string) en pestañas que no son Config.
var REPO_CAMPOS_RECORTAR_ = {
  pedido_id: true, item_id: true, pago_id: true, mov_id: true, lote_id: true,
  referencia_id: true, producto_id: true, negocio_id: true, estado: true,
  estado_pedido: true, estado_pago: true, tipo: true, canal: true,
  idempotency_key: true, metodo_previsto: true, metodo_real: true,
};

// --------------------------------------------------------------------------
// Acceso base
// --------------------------------------------------------------------------

function repoHoja_(ss, nombre) {
  var hoja = ss.getSheetByName(nombre);
  if (!hoja) throw new Error('No existe la pestaña: ' + nombre);
  return hoja;
}

// Encabezados de la fila 1 (recortados).
function repoEncabezados_(hoja) {
  var ancho = hoja.getLastColumn();
  if (ancho < 1) return [];
  var fila = hoja.getRange(1, 1, 1, ancho).getValues()[0];
  return fila.map(function (h) { return String(h).trim(); });
}

// Índice (1-based) de una columna por su encabezado, o -1.
function repoColIndice_(encabezados, nombre) {
  for (var i = 0; i < encabezados.length; i++) {
    if (encabezados[i] === nombre) return i + 1;
  }
  return -1;
}

function repoEsVacio_(v) {
  return v === '' || v === null || v === undefined;
}

// --------------------------------------------------------------------------
// Normalización de valores
// --------------------------------------------------------------------------

// Celda de la hoja -> valor de dominio. Date válido -> ms; inválido/vacío -> ''.
function repoNormalizarCelda_(valor) {
  if (valor instanceof Date) {
    var t = valor.getTime();
    return isNaN(t) ? '' : t;
  }
  if (valor === null || valor === undefined) return '';
  return valor;
}

// Aplica recortes/coerciones de texto según la pestaña (no Config).
function repoNormalizarFila_(nombreHoja, fila) {
  for (var k in fila) {
    if (!Object.prototype.hasOwnProperty.call(fila, k)) continue;
    if (REPO_CAMPOS_RECORTAR_[k] && typeof fila[k] === 'string') {
      fila[k] = fila[k].trim();
    }
  }
  return fila;
}

// --------------------------------------------------------------------------
// Lectura
// --------------------------------------------------------------------------

// Lee una pestaña como arreglo de objetos {encabezado: valor}.
// Regla §4: en Movimientos NO se descarta una fila con referencia_id = MEDIANO
// (tras trim) aunque su clave (mov_id) esté vacía.
function repoLeerPestana_(ss, nombreHoja) {
  var hoja = repoHoja_(ss, nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  var altoDatos = hoja.getMaxRows() - 1;
  if (ancho < 1 || altoDatos < 1) return [];

  var datos = hoja.getRange(2, 1, altoDatos, ancho).getValues();
  var clave = REPO_CLAVE_[nombreHoja] || null;
  var colRef = repoColIndice_(encabezados, 'referencia_id');
  var out = [];

  for (var r = 0; r < datos.length; r++) {
    var fila = {};
    var vacia = true;
    for (var c = 0; c < ancho; c++) {
      var v = repoNormalizarCelda_(datos[r][c]);
      fila[encabezados[c]] = v;
      if (!repoEsVacio_(v)) vacia = false;
    }
    if (vacia) continue;
    repoNormalizarFila_(nombreHoja, fila);

    // Movimientos: nunca descartar en silencio un MEDIANO (tras trim) sin mov_id.
    var esMedianoSinClave = false;
    if (nombreHoja === 'Movimientos' && colRef > 0) {
      var ref = fila.referencia_id;
      if (typeof ref === 'string' && ref.trim() === 'MEDIANO' && repoEsVacio_(fila.mov_id)) {
        esMedianoSinClave = true;
      }
    }
    if (!esMedianoSinClave && clave && repoEsVacio_(fila[clave])) continue;
    out.push(fila);
  }
  return out;
}

// Lee una fila concreta (1-based) de una pestaña como objeto saneado.
function repoLeerFilaObjeto_(ss, nombreHoja, filaNum) {
  var hoja = repoHoja_(ss, nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  if (ancho < 1) return {};
  var valores = hoja.getRange(filaNum, 1, 1, ancho).getValues()[0];
  var obj = {};
  for (var c = 0; c < ancho; c++) obj[encabezados[c]] = repoNormalizarCelda_(valores[c]);
  return repoNormalizarFila_(nombreHoja, obj);
}

// Config como objeto plano { clave: valor }.
function repoLeerConfig_(ss) {
  var hoja = repoHoja_(ss, 'Config');
  var encabezados = repoEncabezados_(hoja);
  var colClave = repoColIndice_(encabezados, 'clave');
  var colValor = repoColIndice_(encabezados, 'valor');
  if (colClave < 0 || colValor < 0) throw new Error('Config necesita columnas clave y valor.');

  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) return {};
  var ancho = encabezados.length;
  var datos = hoja.getRange(2, 1, alto, ancho).getValues();

  var cfg = {};
  for (var r = 0; r < datos.length; r++) {
    var clave = String(datos[r][colClave - 1]).trim();
    if (clave === '') continue;
    var valor = repoNormalizarCelda_(datos[r][colValor - 1]);
    if (REPO_CONFIG_TEXTO_.indexOf(clave) !== -1) {
      valor = repoEsVacio_(valor) ? '' : String(valor).trim();
    }
    cfg[clave] = valor;
  }
  return cfg;
}

// Estado completo para el dominio.
function repoLeerEstado_(ss) {
  return {
    config: repoLeerConfig_(ss),
    productos: repoLeerPestana_(ss, 'Productos'),
    lotes: repoLeerPestana_(ss, 'Lotes'),
    movimientos: repoLeerPestana_(ss, 'Movimientos'),
    pedidos: repoLeerPestana_(ss, 'Pedidos'),
    items: repoLeerPestana_(ss, 'Items'),
    pagos: repoLeerPestana_(ss, 'Pagos'),
  };
}

// Localiza la fila (1-based) de un pedido por pedido_id (recortado). -1 si no,
// o si el pedido_id es vacío/solo espacios.
function repoFilaDePedido_(ss, pedidoId) {
  if (typeof pedidoId !== 'string' && typeof pedidoId !== 'number') return -1;
  var objetivo = String(pedidoId).trim();
  if (objetivo === '') return -1;
  var hoja = repoHoja_(ss, 'Pedidos');
  var encabezados = repoEncabezados_(hoja);
  var colId = repoColIndice_(encabezados, 'pedido_id');
  if (colId < 0) return -1;
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) return -1;
  var ids = hoja.getRange(2, colId, alto, 1).getValues();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === objetivo) return i + 2;
  }
  return -1;
}

// --------------------------------------------------------------------------
// Planificación PURA del protocolo de 3 pasos (§8) — sin APIs de Google
// --------------------------------------------------------------------------

// Columnas omitidas en el paso 1 al insertar un pedido nuevo, según canal.
function repoColsOmitidasPedido_(ped) {
  var canal = (ped && typeof ped.canal === 'string') ? ped.canal.trim() : ped.canal;
  if (canal === 'PRESENCIAL') {
    return { estado_pedido: true, reservado_hasta: true, estado_pago: true, entregado_en: true };
  }
  // WEB (y cualquier otro): conserva estado_pago PENDIENTE, omite estado y reserva.
  return { estado_pedido: true, reservado_hasta: true };
}

// Divide un cambios de Dominio en un plan de 3 pasos.
// Devuelve { insertarPedidos, insertarHijas, actualizarPedidos, actualizarOtras }.
//   insertarPedidos: [{ fila, cerrar }]  (cerrar = columnas omitidas a sellar en 3a)
//   insertarHijas:   { Items, Pagos, Movimientos, Lotes }  (arreglos, en orden)
//   actualizarPedidos: [{ pedido_id, cambios, nuevo }]  (nuevo = si vino de insertar)
//   actualizarOtras:  [{ hoja, fila, cambios }]  (Venta_rapida siempre al final)
function repoPlanificarCambios_(cambios) {
  var insertar = (cambios && cambios.insertar) || {};
  var actualizar = (cambios && cambios.actualizar) || [];

  var plan = {
    insertarPedidos: [],
    insertarHijas: { Items: [], Pagos: [], Movimientos: [], Lotes: [] },
    actualizarPedidos: [],
    actualizarOtras: [],
  };

  // Paso 1: pedidos nuevos (fila completa salvo columnas omitidas).
  var pedidosNuevos = insertar.pedidos || [];
  for (var i = 0; i < pedidosNuevos.length; i++) {
    var ped = pedidosNuevos[i];
    var cerrar = repoColsOmitidasPedido_(ped);
    // Lo que se "cierra" en 3a son las columnas omitidas que la fila sí trae.
    var cambiosCierre = {};
    for (var col in cerrar) {
      if (Object.prototype.hasOwnProperty.call(ped, col)) cambiosCierre[col] = ped[col];
    }
    plan.insertarPedidos.push({ fila: ped, omitir: cerrar });
    plan.actualizarPedidos.push({ pedido_id: String(ped.pedido_id).trim(), cambios: cambiosCierre, nuevo: true });
  }

  // Paso 2: hijas en orden fijo.
  if (insertar.items) plan.insertarHijas.Items = insertar.items.slice();
  if (insertar.pagos) plan.insertarHijas.Pagos = insertar.pagos.slice();
  if (insertar.movimientos) plan.insertarHijas.Movimientos = insertar.movimientos.slice();
  if (insertar.lotes) plan.insertarHijas.Lotes = insertar.lotes.slice();

  // Paso 3: repartir actualizaciones entre pedidos (3a) y otras (3b).
  for (var a = 0; a < actualizar.length; a++) {
    var act = actualizar[a];
    if (act.hoja === 'Pedidos') {
      var pid = String(act.pedido_id).trim();
      // Fusiona con el cierre si el pedido también fue insertado.
      var fusionado = null;
      for (var k = 0; k < plan.actualizarPedidos.length; k++) {
        if (plan.actualizarPedidos[k].pedido_id === pid) { fusionado = plan.actualizarPedidos[k]; break; }
      }
      if (fusionado) {
        for (var c2 in act.cambios) {
          if (Object.prototype.hasOwnProperty.call(act.cambios, c2)) fusionado.cambios[c2] = act.cambios[c2];
        }
      } else {
        plan.actualizarPedidos.push({ pedido_id: pid, cambios: act.cambios || {}, nuevo: false });
      }
    } else {
      plan.actualizarOtras.push({ hoja: act.hoja, fila: act.fila, cambios: act.cambios || {} });
    }
  }

  // Venta_rapida siempre al final del paso 3b.
  plan.actualizarOtras.sort(function (x, y) {
    var xv = x.hoja === 'Venta_rapida' ? 1 : 0;
    var yv = y.hoja === 'Venta_rapida' ? 1 : 0;
    return xv - yv;
  });

  return plan;
}

// --------------------------------------------------------------------------
// Escritura — utilidades
// --------------------------------------------------------------------------

// Primera fila (1-based absoluta) cuya columna clave está vacía (ya recortada).
// No usa getLastRow. -1 si no hay espacio.
function repoPrimeraFilaLibre_(hoja, encabezados, nombreHoja) {
  var clave = REPO_CLAVE_[nombreHoja];
  var colClave = repoColIndice_(encabezados, clave);
  if (colClave < 0) throw new Error('No se encontró la columna clave ' + clave + ' en ' + nombreHoja);
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) return -1;
  var valores = hoja.getRange(2, colClave, alto, 1).getValues();
  for (var i = 0; i < valores.length; i++) {
    var v = valores[i][0];
    if (typeof v === 'string') v = v.trim();
    if (repoEsVacio_(v)) return i + 2;
  }
  return -1;
}

// Convierte un valor de dominio a valor de celda para `nombreHoja`/`col`.
function repoValorCelda_(nombreHoja, col, valor) {
  if (valor === null || valor === undefined) return '';
  var cols = REPO_COLS_FECHA_[nombreHoja] || [];
  if (cols.indexOf(col) !== -1 && typeof valor === 'number' && isFinite(valor)) {
    return new Date(valor);
  }
  return valor;
}

// Inserta una fila-objeto en la primera fila libre. `omitir` son columnas que
// quedan vacías aunque la fila traiga valor. Devuelve el número de fila usada.
function repoInsertarPedidoFila_(ss, filaObj, omitir) {
  var hoja = repoHoja_(ss, 'Pedidos');
  var encabezados = repoEncabezados_(hoja);
  var filaNum = repoPrimeraFilaLibre_(hoja, encabezados, 'Pedidos');
  if (filaNum < 0) throw new Error('Sin filas libres en Pedidos (maxRows=' + hoja.getMaxRows() + ').');
  omitir = omitir || {};
  var ancho = encabezados.length;
  var destino = hoja.getRange(filaNum, 1, 1, ancho);
  var actuales = destino.getValues()[0];
  for (var c = 0; c < ancho; c++) {
    var col = encabezados[c];
    if (omitir[col]) continue;
    if (Object.prototype.hasOwnProperty.call(filaObj, col)) {
      actuales[c] = repoValorCelda_('Pedidos', col, filaObj[col]);
    }
  }
  destino.setValues([actuales]);
  return filaNum;
}

// Inserta en lote filas-objeto de la MISMA pestaña con UN solo setValues en un
// bloque contiguo libre. Sin getValues por fila, sin fallback 1x1. Lanza error
// si no hay bloque contiguo del tamaño necesario.
function repoInsertarLote_(ss, nombreHoja, filas) {
  if (!filas || filas.length === 0) return;
  var hoja = repoHoja_(ss, nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) throw new Error('Sin filas de datos en ' + nombreHoja + ' (maxRows=' + hoja.getMaxRows() + ').');

  var colClave = repoColIndice_(encabezados, REPO_CLAVE_[nombreHoja]);
  if (colClave < 0) throw new Error('No se encontró la columna clave ' + REPO_CLAVE_[nombreHoja] + ' en ' + nombreHoja);
  var columnaClave = hoja.getRange(2, colClave, alto, 1).getValues();

  // Movimientos: una COMPRA escrita a mano (sin mov_id) NO es fila libre.
  if (nombreHoja === 'Movimientos') {
    var colTipo = repoColIndice_(encabezados, 'tipo');
    if (colTipo < 0) throw new Error('No se encontró la columna tipo en Movimientos');
    var tipos = hoja.getRange(2, colTipo, alto, 1).getValues();
    for (var t = 0; t < columnaClave.length; t++) {
      if (String(columnaClave[t][0]).trim() === '' && String(tipos[t][0]).trim() !== '') columnaClave[t][0] = 'OCUPADA';
    }
  }

  // Primer bloque contiguo libre del tamaño pedido (salta huecos pequeños).
  var inicio = -1;
  var libres = 0;
  for (var p = 0; p < columnaClave.length; p++) {
    var vp = columnaClave[p][0];
    if (typeof vp === 'string') vp = vp.trim();
    libres = repoEsVacio_(vp) ? libres + 1 : 0;
    if (libres === filas.length) { inicio = p - filas.length + 3; break; }
  }
  if (inicio < 0) throw new Error('Sin bloque contiguo libre en ' + nombreHoja + ' (maxRows=' + hoja.getMaxRows() + ').');

  // Construir la matriz solo en memoria (sin getValues dentro del bucle).
  var matriz = [];
  for (var r = 0; r < filas.length; r++) {
    var destino = [];
    for (var c = 0; c < ancho; c++) {
      var col = encabezados[c];
      destino.push(Object.prototype.hasOwnProperty.call(filas[r], col)
        ? repoValorCelda_(nombreHoja, col, filas[r][col]) : '');
    }
    matriz.push(destino);
  }
  hoja.getRange(inicio, 1, filas.length, ancho).setValues(matriz);
}

// Escribe SOLO las columnas de `cambios` (§8). Nunca relee ni reescribe la fila:
// reescribir texto de cliente ("=..", "-..") lo convierte en fórmula viva.
// Columnas vecinas van en una sola escritura; el tramo que sella va al final.
function repoActualizarFilaNum_(ss, nombreHoja, filaNum, cambios) {
  var hoja = repoHoja_(ss, nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var sellos = { estado_pedido: true, lote_id: true, procesado_en: true };
  var celdas = [];
  for (var col in cambios) {
    if (!Object.prototype.hasOwnProperty.call(cambios, col)) continue;
    var c = repoColIndice_(encabezados, col);
    if (c > 0) celdas.push({ c: c, col: col, v: repoValorCelda_(nombreHoja, col, cambios[col]) });
  }
  celdas.sort(function (a, b) { return a.c - b.c; });
  var tramos = [];
  for (var i = 0; i < celdas.length; i++) {
    var t = tramos[tramos.length - 1];
    if (!t || t.ini + t.vals.length !== celdas[i].c) {
      t = { ini: celdas[i].c, vals: [], sello: 0 };
      tramos.push(t);
    }
    t.vals.push(celdas[i].v);
    if (sellos[celdas[i].col]) t.sello = 1;
  }
  tramos.sort(function (a, b) { return a.sello - b.sello; });
  for (var k = 0; k < tramos.length; k++) {
    hoja.getRange(filaNum, tramos[k].ini, 1, tramos[k].vals.length).setValues([tramos[k].vals]);
  }
}

// Escribe un mensaje en la columna `mensaje` de una fila concreta.
function repoEscribirMensajeFila_(ss, nombreHoja, filaNum, mensaje) {
  var hoja = repoHoja_(ss, nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var col = repoColIndice_(encabezados, 'mensaje');
  if (col < 0) return;
  hoja.getRange(filaNum, col).setValue(repoEsVacio_(mensaje) ? '' : mensaje);
}

// Marca alerta_enviada (fecha real) escribiendo SOLO esa celda, tras verificar
// que el pedido_id de filaNum sigue coincidiendo (tras trim). No usa
// repoActualizarFilaNum_ para no pisar cambios concurrentes de alEditar.
function repoMarcarAlertaEnviada_(ss, filaNum, pedidoId, fechaDate) {
  var hoja = repoHoja_(ss, 'Pedidos');
  var encabezados = repoEncabezados_(hoja);
  var colId = repoColIndice_(encabezados, 'pedido_id');
  var colAlerta = repoColIndice_(encabezados, 'alerta_enviada');
  if (colId < 0 || colAlerta < 0) return;
  var actual = String(hoja.getRange(filaNum, colId).getValue()).trim();
  if (actual !== String(pedidoId).trim()) return;
  hoja.getRange(filaNum, colAlerta).setValue(fechaDate);
}

// --------------------------------------------------------------------------
// Ejecución del plan de 3 pasos. Devuelve { filas: { pedido_id -> filaNum } }.
// --------------------------------------------------------------------------

function repoEjecutarPlan_(ss, plan) {
  var filas = {};

  // Paso 1: pedidos nuevos (incompletos hasta 3a).
  for (var i = 0; i < plan.insertarPedidos.length; i++) {
    var ip = plan.insertarPedidos[i];
    var filaNum = repoInsertarPedidoFila_(ss, ip.fila, ip.omitir);
    if (ip.fila.pedido_id) filas[String(ip.fila.pedido_id).trim()] = filaNum;
  }

  // Paso 2: hijas en orden fijo (un setValues por pestaña).
  repoInsertarLote_(ss, 'Items', plan.insertarHijas.Items);
  repoInsertarLote_(ss, 'Pagos', plan.insertarHijas.Pagos);
  repoInsertarLote_(ss, 'Movimientos', plan.insertarHijas.Movimientos);
  repoInsertarLote_(ss, 'Lotes', plan.insertarHijas.Lotes);

  // Paso 3a: cerrar columnas omitidas y actualizaciones de pedidos existentes.
  for (var a = 0; a < plan.actualizarPedidos.length; a++) {
    var ap = plan.actualizarPedidos[a];
    if (!ap.cambios || Object.keys(ap.cambios).length === 0) continue;
    var fp = filas[ap.pedido_id];
    if (!fp) fp = repoFilaDePedido_(ss, ap.pedido_id);
    if (fp && fp > 0) {
      repoActualizarFilaNum_(ss, 'Pedidos', fp, ap.cambios);
      filas[ap.pedido_id] = fp;
    }
  }

  // Paso 3b: otras pestañas (Venta_rapida al final por el sort del plan).
  for (var b = 0; b < plan.actualizarOtras.length; b++) {
    var ao = plan.actualizarOtras[b];
    if (typeof ao.fila === 'number') {
      repoActualizarFilaNum_(ss, ao.hoja, ao.fila, ao.cambios);
    }
  }

  return { filas: filas };
}

// Planifica + ejecuta. Devuelve el mapa pedido_id -> filaNum.
function repoAplicarCambios_(ss, cambios) {
  var plan = repoPlanificarCambios_(cambios);
  return repoEjecutarPlan_(ss, plan);
}
