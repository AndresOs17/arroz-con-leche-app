/**
 * RepoSheets.gs — Acceso a Google Sheets para venta-v1 (contrato v6).
 *
 * Lee y escribe SIEMPRE por nombre de encabezado (fila 1), nunca por índice
 * fijo. Todas las funciones terminan en `_` (nada público aquí).
 *
 * Normalización al leer:
 *   - Date -> milisegundos (getTime()). Celda vacía -> ''.
 *   - Config: ciertos campos de texto se fuerzan a string recortado.
 *   - Resto de pestañas: se recortan IDs y estados.
 *
 * Al escribir:
 *   - ms (number con pinta de fecha) -> Date en columnas de fecha.
 *   - No se usan appendRow ni getLastRow: se escribe en la primera fila cuya
 *     columna clave esté vacía (las casillas llegan hasta la fila 200).
 */

// --------------------------------------------------------------------------
// Constantes de estructura
// --------------------------------------------------------------------------

// Columnas de fecha por pestaña (se convierten ms <-> Date).
var REPO_COLS_FECHA_ = {
  Pedidos: ['creado_en', 'reservado_hasta', 'entregado_en'],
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
  pedido_id: true, lote_id: true, referencia_id: true, producto_id: true,
  estado: true, estado_pedido: true, estado_pago: true, tipo: true, canal: true,
};

// --------------------------------------------------------------------------
// Acceso base
// --------------------------------------------------------------------------

function repoLibro_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('Falta la propiedad de script SPREADSHEET_ID.');
  return SpreadsheetApp.openById(id);
}

function repoHoja_(nombre) {
  var hoja = repoLibro_().getSheetByName(nombre);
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

// --------------------------------------------------------------------------
// Normalización de valores
// --------------------------------------------------------------------------

// Celda de la hoja -> valor de dominio.
function repoNormalizarCelda_(valor) {
  if (valor instanceof Date) return valor.getTime();
  if (valor === null || valor === undefined) return '';
  return valor;
}

// Aplica recortes y coerciones de texto según la pestaña.
function repoNormalizarFila_(nombreHoja, fila) {
  if (nombreHoja === 'Config') return fila; // Config se maneja aparte.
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
// Solo filas con contenido en la columna clave (si la pestaña tiene clave).
function repoLeerPestana_(nombreHoja) {
  var hoja = repoHoja_(nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  var altoDatos = hoja.getMaxRows() - 1;
  if (ancho < 1 || altoDatos < 1) return [];

  var datos = hoja.getRange(2, 1, altoDatos, ancho).getValues();
  var clave = REPO_CLAVE_[nombreHoja] || null;
  var out = [];

  for (var r = 0; r < datos.length; r++) {
    var fila = {};
    var vacia = true;
    for (var c = 0; c < ancho; c++) {
      var v = repoNormalizarCelda_(datos[r][c]);
      fila[encabezados[c]] = v;
      if (v !== '' && v !== null && v !== undefined) vacia = false;
    }
    if (vacia) continue;
    if (clave && (fila[clave] === '' || fila[clave] === null || fila[clave] === undefined)) {
      continue; // sin clave: no cuenta como fila de datos
    }
    out.push(repoNormalizarFila_(nombreHoja, fila));
  }
  return out;
}

// Config como objeto plano { clave: valor }.
function repoLeerConfig_() {
  var hoja = repoHoja_('Config');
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
      valor = (valor === '' ? '' : String(valor).trim());
    }
    cfg[clave] = valor;
  }
  return cfg;
}

// Estado completo para el dominio.
function repoLeerEstado_() {
  return {
    config: repoLeerConfig_(),
    productos: repoLeerPestana_('Productos'),
    lotes: repoLeerPestana_('Lotes'),
    movimientos: repoLeerPestana_('Movimientos'),
    pedidos: repoLeerPestana_('Pedidos'),
    items: repoLeerPestana_('Items'),
    pagos: repoLeerPestana_('Pagos'),
  };
}

// --------------------------------------------------------------------------
// Escritura — utilidades
// --------------------------------------------------------------------------

// Primera fila (1-based absoluta) cuya columna clave está vacía, buscando en
// todo el rango de datos (fila 2 en adelante). No usa getLastRow.
function repoPrimeraFilaLibre_(hoja, encabezados, nombreHoja) {
  var clave = REPO_CLAVE_[nombreHoja];
  var colClave = repoColIndice_(encabezados, clave);
  if (colClave < 0) throw new Error('No se encontró la columna clave ' + clave + ' en ' + nombreHoja);
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) throw new Error('La pestaña ' + nombreHoja + ' no tiene filas de datos.');
  var valores = hoja.getRange(2, colClave, alto, 1).getValues();
  for (var i = 0; i < valores.length; i++) {
    var v = valores[i][0];
    if (v === '' || v === null || v === undefined) return i + 2;
  }
  return -1; // sin espacio libre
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
// se dejan vacías aunque la fila-objeto traiga valor (para el orden seguro).
// Devuelve el número de fila usada, o -1 si no había espacio.
function repoInsertarFila_(nombreHoja, filaObj, omitir) {
  var hoja = repoHoja_(nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var filaNum = repoPrimeraFilaLibre_(hoja, encabezados, nombreHoja);
  if (filaNum < 0) throw new Error('Sin filas libres en ' + nombreHoja + ' (hasta la fila 200).');
  omitir = omitir || {};
  var ancho = encabezados.length;
  var destino = hoja.getRange(filaNum, 1, 1, ancho);
  var actuales = destino.getValues()[0];
  for (var c = 0; c < ancho; c++) {
    var col = encabezados[c];
    if (omitir[col]) continue;
    if (Object.prototype.hasOwnProperty.call(filaObj, col)) {
      actuales[c] = repoValorCelda_(nombreHoja, col, filaObj[col]);
    }
  }
  destino.setValues([actuales]);
  return filaNum;
}

// Inserta en lote varias filas-objeto de la MISMA pestaña con un solo setValues
// cuando es posible (bloque contiguo desde la primera libre).
function repoInsertarLote_(nombreHoja, filas) {
  if (!filas || filas.length === 0) return;
  var hoja = repoHoja_(nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  var inicio = repoPrimeraFilaLibre_(hoja, encabezados, nombreHoja);
  if (inicio < 0) throw new Error('Sin filas libres en ' + nombreHoja + '.');

  // Verifica que haya un bloque contiguo libre del tamaño necesario; si la
  // clave de alguna fila intermedia está ocupada, cae a inserción una por una.
  var colClave = repoColIndice_(encabezados, REPO_CLAVE_[nombreHoja]);
  var alto = hoja.getMaxRows() - 1;
  var disponibles = hoja.getRange(2, colClave, alto, 1).getValues();
  var contiguoOk = true;
  for (var k = 0; k < filas.length; k++) {
    var idx = (inicio - 2) + k;
    if (idx >= disponibles.length) { contiguoOk = false; break; }
    var vv = disponibles[idx][0];
    if (!(vv === '' || vv === null || vv === undefined)) { contiguoOk = false; break; }
  }

  if (!contiguoOk) {
    for (var f = 0; f < filas.length; f++) repoInsertarFila_(nombreHoja, filas[f], null);
    return;
  }

  var matriz = [];
  for (var r = 0; r < filas.length; r++) {
    var destino = hoja.getRange(inicio + r, 1, 1, ancho).getValues()[0];
    for (var c2 = 0; c2 < ancho; c2++) {
      var col2 = encabezados[c2];
      if (Object.prototype.hasOwnProperty.call(filas[r], col2)) {
        destino[c2] = repoValorCelda_(nombreHoja, col2, filas[r][col2]);
      }
    }
    matriz.push(destino);
  }
  hoja.getRange(inicio, 1, filas.length, ancho).setValues(matriz);
}

// Aplica un objeto de cambios a una fila ya existente, identificada por el
// número de fila (1-based). Escribe solo las columnas presentes en `cambios`.
function repoActualizarFilaNum_(nombreHoja, filaNum, cambios) {
  var hoja = repoHoja_(nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var ancho = encabezados.length;
  var rango = hoja.getRange(filaNum, 1, 1, ancho);
  var fila = rango.getValues()[0];
  for (var c = 0; c < ancho; c++) {
    var col = encabezados[c];
    if (Object.prototype.hasOwnProperty.call(cambios, col)) {
      fila[c] = repoValorCelda_(nombreHoja, col, cambios[col]);
    }
  }
  rango.setValues([fila]);
}

// Localiza la fila (1-based) de un pedido por pedido_id (recortado). -1 si no.
function repoFilaDePedido_(pedidoId) {
  var hoja = repoHoja_('Pedidos');
  var encabezados = repoEncabezados_(hoja);
  var colId = repoColIndice_(encabezados, 'pedido_id');
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) return -1;
  var ids = hoja.getRange(2, colId, alto, 1).getValues();
  var objetivo = String(pedidoId).trim();
  for (var i = 0; i < ids.length; i++) {
    if (String(ids[i][0]).trim() === objetivo) return i + 2;
  }
  return -1;
}

// Escribe un mensaje en la columna `mensaje` de una fila concreta.
function repoEscribirMensajeFila_(nombreHoja, filaNum, mensaje) {
  var hoja = repoHoja_(nombreHoja);
  var encabezados = repoEncabezados_(hoja);
  var col = repoColIndice_(encabezados, 'mensaje');
  if (col < 0) return;
  hoja.getRange(filaNum, col).setValue(mensaje === null || mensaje === undefined ? '' : mensaje);
}

// Escribe un mensaje en la fila de un pedido (por pedido_id).
function repoEscribirMensajePedido_(pedidoId, mensaje) {
  var filaNum = repoFilaDePedido_(pedidoId);
  if (filaNum > 0) repoEscribirMensajeFila_('Pedidos', filaNum, mensaje);
}

// --------------------------------------------------------------------------
// Aplicación de los cambios del dominio en orden seguro
// --------------------------------------------------------------------------

// Aplica cambios = { insertar: {...}, actualizar: [...] } respetando el orden:
//   1) Pedidos nuevos: fila completa salvo estado_pedido y reservado_hasta.
//   2) items, pagos, movimientos, lotes en lote (un setValues por pestaña).
//   3) actualizar (estado_pedido, estado_pago, reservado_hasta, entregado_en...).
// Devuelve un mapa { 'P-xxxx': filaNum } de los pedidos insertados.
function repoAplicarCambios_(cambios) {
  var insertar = (cambios && cambios.insertar) || {};
  var actualizar = (cambios && cambios.actualizar) || [];
  var filasPedidoInsertado = {};

  // 1) Pedidos nuevos primero (incompletos hasta el paso 3).
  if (insertar.pedidos && insertar.pedidos.length) {
    for (var i = 0; i < insertar.pedidos.length; i++) {
      var ped = insertar.pedidos[i];
      var filaNum = repoInsertarFila_('Pedidos', ped, { estado_pedido: true, reservado_hasta: true });
      if (ped.pedido_id) filasPedidoInsertado[String(ped.pedido_id).trim()] = filaNum;
    }
  }

  // 2) Hijas en lote.
  if (insertar.items && insertar.items.length) repoInsertarLote_('Items', insertar.items);
  if (insertar.pagos && insertar.pagos.length) repoInsertarLote_('Pagos', insertar.pagos);
  if (insertar.movimientos && insertar.movimientos.length) repoInsertarLote_('Movimientos', insertar.movimientos);
  if (insertar.lotes && insertar.lotes.length) repoInsertarLote_('Lotes', insertar.lotes);

  // 3) Actualizaciones al final.
  for (var a = 0; a < actualizar.length; a++) {
    var act = actualizar[a];
    var hoja = act.hoja;
    var cambiosFila = act.cambios || {};
    if (hoja === 'Pedidos') {
      var fp = (act.pedido_id && filasPedidoInsertado[String(act.pedido_id).trim()]) || repoFilaDePedido_(act.pedido_id);
      if (fp && fp > 0) repoActualizarFilaNum_('Pedidos', fp, cambiosFila);
    } else if (typeof act.fila === 'number') {
      repoActualizarFilaNum_(hoja, act.fila, cambiosFila);
    }
  }

  return filasPedidoInsertado;
}
