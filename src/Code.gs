/**
 * Code.gs — Punto de entrada de venta-v1 (Apps Script V8, contrato v7).
 *
 * ÚNICAS funciones públicas (sin `_`): doGet, obtenerDisponibilidad,
 * crearPedido, alEditar y adminEjecutar (delega en Admin.gs). Todo lo demás
 * termina en `_`.
 *
 * Abre el libro (openById) UNA sola vez por invocación y pasa `ss` a los
 * helpers. La lógica de negocio vive en Dominio.
 *
 * Propiedad de script: SHEET_ID (id del libro de Google Sheets).
 */

// --------------------------------------------------------------------------
// Infraestructura
// --------------------------------------------------------------------------

function codeAbrirLibro_() {
  var id = PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  if (!id) throw new Error('Falta la propiedad de script SHEET_ID.');
  return SpreadsheetApp.openById(id);
}

// --------------------------------------------------------------------------
// Públicas
// --------------------------------------------------------------------------

function doGet(e) {
  // §6: con vista=admin se sirve el panel, sin datos (todo llega por adminEjecutar).
  if (e && e.parameter && e.parameter.vista === 'admin') {
    var panel = HtmlService.createHtmlOutputFromFile('admin');
    panel.addMetaTag('viewport', 'width=device-width, initial-scale=1');
    panel.setTitle('Caja');
    return panel;
  }

  var salida;
  try {
    salida = HtmlService.createHtmlOutputFromFile('index');
  } catch (err) {
    // Marcador mientras llega el Prompt 3 (aún no existe index.html).
    salida = HtmlService.createHtmlOutput(
      '<!doctype html><html><head><meta charset="utf-8"></head>' +
      '<body><p>Arroz con leche: pantalla en preparación.</p></body></html>'
    );
  }
  
  salida.addMetaTag('viewport', 'width=device-width, initial-scale=1');
  salida.setTitle('Arroz con leche de la tía');
  return salida;
}

function obtenerDisponibilidad() {
  try {
    var ss = codeAbrirLibro_();
    var estado = repoLeerEstado_(ss);
    return Dominio.disponibilidad(estado, Date.now());
  } catch (err) {
    console.error('obtenerDisponibilidad: ' + err);
    throw new Error('No pudimos leer la disponibilidad en este momento.');
  }
}

function crearPedido(payload) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) {
    throw new Error('Servicio ocupado, intenta de nuevo en unos segundos.');
  }

  var ahora = Date.now();
  var ss, res;
  var alerta = null; // { filaNum, pedidoId } para enviar fuera del lock

  try {
    ss = codeAbrirLibro_();
    var estado = repoLeerEstado_(ss);
    res = Dominio.crearPedido(estado, payload, ahora);

    // Rechazo de dominio: devolver recibo ok:false, sin excepción ni Telegram.
    if (!res.ok) {
      return codeRespuestaPedidoNavegador_(res);
    }

    // Decidir si se debe alertar: pedido nuevo insertado, o completar WEB
    // incompleto con alerta_enviada vacía. No en recibos ya completos.
    // Se evalúa en memoria ANTES de aplicar los cambios (el pedido debía estar
    // incompleto antes del reintento; un WEB ya completo no reenvía Telegram).
    var huboPedidoNuevo = !!(res.cambios && res.cambios.insertar &&
      res.cambios.insertar.pedidos && res.cambios.insertar.pedidos.length);
    var completoWebIncompleto = codeEsCompletarWebIncompleto_(estado, res, huboPedidoNuevo);

    var ejecucion = repoAplicarCambios_(ss, res.cambios);
    SpreadsheetApp.flush();

    if ((huboPedidoNuevo || completoWebIncompleto) && res.pedido_id) {
      var filaNum = ejecucion.filas[String(res.pedido_id).trim()];
      if (!filaNum) filaNum = repoFilaDePedido_(ss, res.pedido_id);
      if (filaNum && filaNum > 0) {
        alerta = { filaNum: filaNum, pedidoId: String(res.pedido_id).trim() };
      }
    }
  } catch (err) {
    console.error('crearPedido: ' + err);
    throw new Error('No pudimos procesar tu pedido en este momento.');
  } finally {
    try { SpreadsheetApp.flush(); } catch (eFlush) {}
    lock.releaseLock();
  }

  // Fuera del bloqueo: Telegram + marcar alerta_enviada (best-effort).
  if (alerta) {
    try {
      var fila = repoLeerFilaObjeto_(ss, 'Pedidos', alerta.filaNum);
      var envio = telegramEnviar_(telegramTextoPedido_(fila));
      if (envio && envio.ok) {
        repoMarcarAlertaEnviada_(ss, alerta.filaNum, alerta.pedidoId, new Date(Date.now()));
        SpreadsheetApp.flush();
      } else if (envio) {
        console.error('Telegram no envió: ' + envio.error);
      }
    } catch (errTel) {
      console.error('Telegram/alerta_enviada: ' + errTel);
    }
  }

  return codeRespuestaPedidoNavegador_(res);
}

function alEditar(e) {
  // Validar antes de pedir el lock.
  if (!e || !e.range || typeof e.range.getSheet !== 'function') return;

  var hoja, nombre;
  try {
    hoja = e.range.getSheet();
    nombre = hoja.getName();
  } catch (errSheet) {
    return;
  }
  if (nombre !== 'Pedidos' && nombre !== 'Lotes' && nombre !== 'Venta_rapida') return;

  var encabezados = codeEncabezados_(hoja);

  // Rango multicelda: desmarcar solo _check y avisar, sin invocar Dominio.
  if (e.range.getNumRows() > 1 || e.range.getNumColumns() > 1) {
    codeManejarMulticelda_(hoja, e.range, encabezados);
    return;
  }

  var fila = e.range.getRow();
  if (fila < 2) return;
  var col = e.range.getColumn();
  var colNombre = encabezados[col - 1];
  if (!colNombre || !codeTerminaEnCheck_(colNombre)) return;
  if (!codeEsMarcado_(e.range.getValue())) return;

  // Pedidos: exigir pedido_id no vacío antes de leer el resto de pestañas.
  if (nombre === 'Pedidos') {
    var colId = repoColIndice_(encabezados, 'pedido_id');
    if (colId < 0) { codeDesmarcar_(hoja, fila, col); return; }
    var pedidoId = String(hoja.getRange(fila, colId).getValue()).trim();
    if (pedidoId === '') {
      codeDesmarcar_(hoja, fila, col);
      codeEscribirMensaje_(hoja, fila, encabezados, 'La fila no tiene pedido_id.');
      return;
    }
  }

  var lock = LockService.getScriptLock();
  var tieneLock = false;
  try {
    tieneLock = lock.tryLock(10000);
    if (!tieneLock) {
      codeDesmarcar_(hoja, fila, col);
      codeEscribirMensaje_(hoja, fila, encabezados, 'Servicio ocupado, intenta de nuevo.');
      return;
    }
    var ss = codeAbrirLibro_();
    if (nombre === 'Pedidos') codeAlEditarPedidos_(ss, hoja, fila, col, colNombre, encabezados);
    else if (nombre === 'Lotes') codeAlEditarLotes_(ss, hoja, fila, col, colNombre, encabezados);
    else if (nombre === 'Venta_rapida') codeAlEditarVentaRapida_(ss, hoja, fila, col, encabezados);
  } catch (err) {
    console.error('alEditar: ' + err);
    try {
      codeDesmarcar_(hoja, fila, col);
      codeEscribirMensaje_(hoja, fila, encabezados, 'No se pudo procesar la casilla.');
    } catch (err2) {}
  } finally {
    try { SpreadsheetApp.flush(); } catch (eFlush) {}
    if (tieneLock) lock.releaseLock();
  }
}

// Panel de caja (§11). Token, rol, candado y validación viven en Admin.gs.
function adminEjecutar(token, accion, datos) {
  return adminDespachar_(token, accion, datos);
}

// --------------------------------------------------------------------------
// Auxiliares — respuestas al navegador
// --------------------------------------------------------------------------

function codeRespuestaPedidoNavegador_(r) {
  var reservado = null;
  if (typeof r.reservado_hasta === 'number' && isFinite(r.reservado_hasta)) {
    reservado = new Date(r.reservado_hasta).toISOString();
  }
  return {
    ok: r.ok,
    pedido_id: r.pedido_id,
    estado_pedido: r.estado_pedido,
    total_calculado_cop: r.total_calculado_cop,
    reservado_hasta: reservado,
    resumen: r.resumen,
    mensaje: r.mensaje,
  };
}

// ¿El resultado completa un pedido WEB que estaba INCOMPLETO (estado_pedido
// vacío) con alerta_enviada vacía? Se evalúa sobre el `estado` leído ANTES de
// aplicar los cambios (sin releer Sheets), para no reenviar Telegram a un
// pedido WEB ya completo que devolvió recibo (§5, §8).
function codeEsCompletarWebIncompleto_(estado, res, huboPedidoNuevo) {
  if (!res.pedido_id) return false;
  if (huboPedidoNuevo) return false; // pedido nuevo: ruta aparte
  var objetivo = String(res.pedido_id).trim();
  var previo = null;
  for (var i = 0; i < estado.pedidos.length; i++) {
    if (String(estado.pedidos[i].pedido_id).trim() === objetivo) { previo = estado.pedidos[i]; break; }
  }
  if (!previo) return false;
  if (String(previo.canal).trim() !== 'WEB') return false;
  if (!codeCeldaVacia_(previo.estado_pedido)) return false; // debía estar incompleto
  return codeCeldaVacia_(previo.alerta_enviada);            // y sin alerta previa
}

// --------------------------------------------------------------------------
// Auxiliares — alEditar comunes
// --------------------------------------------------------------------------

function codeEncabezados_(hoja) {
  var ancho = hoja.getLastColumn();
  if (ancho < 1) return [];
  return hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
}

function codeTerminaEnCheck_(nombre) {
  return typeof nombre === 'string' && nombre.length >= 6 &&
    nombre.substring(nombre.length - 6) === '_check';
}

function codeEsMarcado_(v) {
  if (v === true) return true;
  if (typeof v === 'string') return v.trim().toUpperCase() === 'TRUE';
  return false;
}

function codeDesmarcar_(hoja, fila, col) {
  hoja.getRange(fila, col).setValue(false);
}

function codeEscribirMensaje_(hoja, fila, encabezados, mensaje) {
  var col = repoColIndice_(encabezados, 'mensaje');
  if (col > 0) hoja.getRange(fila, col).setValue(mensaje);
}

// Rango multicelda: desmarca SOLO celdas _check (fila >= 2) y avisa en mensaje.
function codeManejarMulticelda_(hoja, rango, encabezados) {
  var filaIni = rango.getRow();
  var colIni = rango.getColumn();
  var nFilas = rango.getNumRows();
  var nCols = rango.getNumColumns();
  var colMensaje = repoColIndice_(encabezados, 'mensaje');

  for (var r = 0; r < nFilas; r++) {
    var filaAbs = filaIni + r;
    if (filaAbs < 2) continue; // omitir fila 1
    var tocoCheck = false;
    for (var c = 0; c < nCols; c++) {
      var colAbs = colIni + c;
      var nombreCol = encabezados[colAbs - 1];
      if (nombreCol && codeTerminaEnCheck_(nombreCol)) {
        hoja.getRange(filaAbs, colAbs).setValue(false);
        tocoCheck = true;
      }
    }
    if (tocoCheck && colMensaje > 0) {
      hoja.getRange(filaAbs, colMensaje).setValue('Edita una casilla a la vez.');
    }
  }
}

// --------------------------------------------------------------------------
// Auxiliares — despacho por pestaña
// --------------------------------------------------------------------------

function codeAlEditarPedidos_(ss, hoja, fila, col, colNombre, encabezados) {
  var colId = repoColIndice_(encabezados, 'pedido_id');
  var pedidoId = String(hoja.getRange(fila, colId).getValue()).trim();
  var ahora = Date.now();
  var estado = repoLeerEstado_(ss);
  var datos = { pedido_id: pedidoId };

  var res;
  if (colNombre === 'confirmar_check') res = Dominio.confirmar(estado, datos, ahora);
  else if (colNombre === 'verificado_check') res = Dominio.verificado(estado, datos, ahora);
  else if (colNombre === 'entregar_check') res = Dominio.entregar(estado, datos, ahora);
  else if (colNombre === 'cancelar_check') res = Dominio.cancelar(estado, datos, ahora);
  else if (colNombre === 'devuelto_check') res = Dominio.devuelto(estado, datos, ahora);
  else return;

  if (res.ok) {
    repoAplicarCambios_(ss, res.cambios);
  } else {
    codeDesmarcar_(hoja, fila, col);
  }
  codeEscribirMensaje_(hoja, fila, encabezados, res.mensaje);
}

function codeAlEditarLotes_(ss, hoja, fila, col, colNombre, encabezados) {
  var ahora = Date.now();
  var estado = repoLeerEstado_(ss);
  var filaObj = repoLeerFilaObjeto_(ss, 'Lotes', fila);
  var datos = { fila: filaObj, filaNum: fila };

  var res;
  if (colNombre === 'coccion_check') res = Dominio.coccion(estado, datos, ahora);
  else if (colNombre === 'envasar_check') res = Dominio.envasar(estado, datos, ahora);
  else return;

  if (res.ok) {
    repoAplicarCambios_(ss, res.cambios);
  } else {
    codeDesmarcar_(hoja, fila, col);
  }
  codeEscribirMensaje_(hoja, fila, encabezados, res.mensaje);
}

function codeAlEditarVentaRapida_(ss, hoja, fila, col, encabezados) {
  var colProcesado = repoColIndice_(encabezados, 'procesado_en');
  var colHora = repoColIndice_(encabezados, 'hora');

  // 1. procesado_en primero: si tiene valor, no hace nada más.
  var procesado = colProcesado > 0 ? hoja.getRange(fila, colProcesado).getValue() : '';
  if (!codeCeldaVacia_(procesado)) {
    codeDesmarcar_(hoja, fila, col);
    codeEscribirMensaje_(hoja, fila, encabezados, 'La fila ya fue procesada.');
    return;
  }

  // 2. Si procesado_en y hora están vacías: fijar hora en segundos enteros,
  //    escribirla como Date y flush ANTES de llamar a Dominio.
  var horaCelda = colHora > 0 ? hoja.getRange(fila, colHora).getValue() : '';
  if (codeCeldaVacia_(horaCelda) && colHora > 0) {
    var horaMs = Math.floor(Date.now() / 1000) * 1000;
    hoja.getRange(fila, colHora).setValue(new Date(horaMs));
    SpreadsheetApp.flush();
  }

  var estado = repoLeerEstado_(ss);
  var filaObj = repoLeerFilaObjeto_(ss, 'Venta_rapida', fila);
  var tipo = typeof filaObj.tipo === 'string' ? filaObj.tipo.trim() : filaObj.tipo;

  // 3. Guarda operativa de MERMA (tras procesado_en vacío y clave no existente).
  if (tipo === 'MERMA') {
    var horaMsFila = codeCeldaAMs_(filaObj.hora);
    if (typeof horaMsFila === 'number') {
      var claveVR = 'VR-' + fila + '-' + Math.floor(horaMsFila / 1000);
      if (!codeExisteMovimientoClave_(estado, 'MERMA', claveVR)) {
        // No ocultar errores de _validarMovimientosMediano.
        var chkMov = Dominio._validarMovimientosMediano(estado);
        if (!chkMov.ok) {
          codeDesmarcar_(hoja, fila, col);
          codeEscribirMensaje_(hoja, fila, encabezados, chkMov.mensaje);
          return;
        }
        var avisoMerma = codeMermaLoteFechaDudosa_(estado, Date.now());
        if (avisoMerma) {
          codeDesmarcar_(hoja, fila, col);
          codeEscribirMensaje_(hoja, fila, encabezados, avisoMerma);
          return;
        }
      }
    }
  }

  // 4. Llamar al dominio.
  var res = Dominio.ventaRapida(estado, { fila: filaObj, filaNum: fila }, Date.now());
  if (res.ok) {
    repoAplicarCambios_(ss, res.cambios);
  } else {
    codeDesmarcar_(hoja, fila, col);
  }
  codeEscribirMensaje_(hoja, fila, encabezados, res.mensaje);
}

function codeCeldaVacia_(v) {
  if (v === '' || v === null || v === undefined) return true;
  if (typeof v === 'string' && v.trim() === '') return true;
  return false;
}

function codeCeldaAMs_(v) {
  if (v instanceof Date) { var t = v.getTime(); return isNaN(t) ? null : t; }
  if (typeof v === 'number' && isFinite(v)) return v;
  return null;
}

// ¿Existe ya un movimiento de `tipo` cuya nota empieza por `clave` (fin o espacio)?
function codeExisteMovimientoClave_(estado, tipo, clave) {
  for (var i = 0; i < estado.movimientos.length; i++) {
    var m = estado.movimientos[i];
    var t = typeof m.tipo === 'string' ? m.tipo.trim() : m.tipo;
    if (t !== tipo) continue;
    if (typeof m.nota !== 'string') continue;
    var n = m.nota.trim();
    if (n === clave || n.indexOf(clave + ' ') === 0) return true;
  }
  return false;
}

// Aviso (string) si algún lote con saldo MEDIANO tiene vence_en vacío/inválido.
function codeMermaLoteFechaDudosa_(estado, ahora) {
  var saldos = Dominio._saldosPorLote(estado);
  for (var i = 0; i < estado.lotes.length; i++) {
    var l = estado.lotes[i];
    var id = typeof l.lote_id === 'string' ? l.lote_id.trim() : l.lote_id;
    var saldo = saldos[id] || 0;
    if (saldo <= 0) continue;
    var ms = Dominio._aMs(l.vence_en);
    if (typeof ms !== 'number') {
      return 'MERMA detenida: el lote ' + id + ' tiene saldo pero su vence_en está vacío o es inválido. ' +
        'Corrige vence_en antes de registrar la merma.';
    }
  }
  return null;
}
