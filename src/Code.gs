/**
 * Code.gs — Punto de entrada de venta-v1 (Apps Script V8).
 *
 * ÚNICAS funciones públicas (sin `_`): doGet, obtenerDisponibilidad,
 * crearPedido, alEditar. Todo lo demás termina en `_`.
 *
 * La lógica vive en Dominio (Dominio.js). Aquí solo: leer estado (RepoSheets),
 * invocar al dominio, aplicar cambios en orden seguro, avisar por Telegram y
 * servir el HTML.
 */

// --------------------------------------------------------------------------
// Públicas
// --------------------------------------------------------------------------

function doGet() {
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
  return salida;
}

function obtenerDisponibilidad() {
  var estado = repoLeerEstado_();
  // Dominio.disponibilidad devuelve un objeto plano (sin Date).
  return Dominio.disponibilidad(estado, Date.now());
}

function crearPedido(datos) {
  var lock = LockService.getScriptLock();
  var conLock = false;
  try {
    conLock = lock.tryLock(10000);
    if (!conLock) {
      return codeRespuestaPedidoError_('Servicio ocupado, intenta de nuevo.');
    }

    var ahora = Date.now();
    var estado = repoLeerEstado_();
    var resultado = Dominio.crearPedido(estado, datos, ahora);

    if (resultado.ok) {
      var insertados = repoAplicarCambios_(resultado.cambios);
      SpreadsheetApp.flush();

      // Aviso por Telegram solo si es un pedido NUEVO (se insertó fila de
      // Pedidos), no en reintentos/recibos ni al completar incompletos.
      var huboPedidoNuevo = !!(resultado.cambios &&
        resultado.cambios.insertar &&
        resultado.cambios.insertar.pedidos &&
        resultado.cambios.insertar.pedidos.length);

      if (huboPedidoNuevo) {
        var envio = telegramEnviar_(telegramTextoPedido_(resultado, datos));
        if (envio && envio.ok && resultado.pedido_id) {
          codeMarcarAlertaEnviada_(resultado.pedido_id);
          SpreadsheetApp.flush();
        }
      }
    }

    return codeRespuestaPedidoNavegador_(resultado);
  } catch (err) {
    return codeRespuestaPedidoError_('No pudimos procesar tu pedido: ' + err);
  } finally {
    if (conLock) {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  }
}

function alEditar(e) {
  if (!e || !e.range) return;
  var lock = LockService.getScriptLock();
  var conLock = false;
  try {
    conLock = lock.tryLock(10000);
    if (!conLock) return;

    var hoja = e.range.getSheet();
    var nombre = hoja.getName();
    var fila = e.range.getRow();
    if (fila < 2) return;

    var col = e.range.getColumn();
    var encabezados = codeEncabezados_(hoja);
    var colNombre = encabezados[col - 1];
    if (!colNombre || colNombre.indexOf('_check') === -1) return; // solo columnas _check

    // Solo al quedar marcada.
    if (!codeEsMarcado_(e.range.getValue())) return;

    if (nombre === 'Pedidos') {
      codeAlEditarPedidos_(colNombre, hoja, fila, encabezados);
    } else if (nombre === 'Lotes') {
      codeAlEditarLotes_(colNombre, hoja, fila, encabezados);
    } else if (nombre === 'Venta_rapida') {
      codeAlEditarVentaRapida_(hoja, fila, encabezados);
    }
  } catch (err) {
    // Nunca propagar: registrar en log de Apps Script.
    try { console.error('alEditar: ' + err); } catch (e2) {}
  } finally {
    if (conLock) {
      SpreadsheetApp.flush();
      lock.releaseLock();
    }
  }
}

// --------------------------------------------------------------------------
// Auxiliares — respuestas al navegador
// --------------------------------------------------------------------------

function codeRespuestaPedidoNavegador_(r) {
  // reservado_hasta: ms -> ISO o null (google.script.run no devuelve Date).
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

function codeRespuestaPedidoError_(mensaje) {
  return {
    ok: false,
    pedido_id: null,
    estado_pedido: null,
    total_calculado_cop: 0,
    reservado_hasta: null,
    resumen: null,
    mensaje: mensaje,
  };
}

function codeMarcarAlertaEnviada_(pedidoId) {
  var filaNum = repoFilaDePedido_(pedidoId);
  if (filaNum < 0) return;
  var hoja = repoHoja_('Pedidos');
  var encabezados = repoEncabezados_(hoja);
  var col = repoColIndice_(encabezados, 'alerta_enviada');
  if (col < 0) return;
  hoja.getRange(filaNum, col).setValue(true);
}

// --------------------------------------------------------------------------
// Auxiliares — alEditar
// --------------------------------------------------------------------------

function codeEncabezados_(hoja) {
  var ancho = hoja.getLastColumn();
  if (ancho < 1) return [];
  return hoja.getRange(1, 1, 1, ancho).getValues()[0].map(function (h) { return String(h).trim(); });
}

function codeEsMarcado_(v) {
  if (v === true) return true;
  if (typeof v === 'string') return v.trim().toUpperCase() === 'TRUE';
  return false;
}

// Desmarca una casilla _check (poner FALSE) sin deshacer el efecto.
function codeDesmarcar_(hoja, fila, encabezados, colNombre) {
  var col = repoColIndice_(encabezados, colNombre);
  if (col > 0) hoja.getRange(fila, col).setValue(false);
}

// Lee la fila de una pestaña como objeto de dominio (celdas normalizadas).
function codeLeerFilaObjeto_(hoja, fila, encabezados) {
  var ancho = encabezados.length;
  var valores = hoja.getRange(fila, 1, 1, ancho).getValues()[0];
  var obj = {};
  for (var c = 0; c < ancho; c++) {
    obj[encabezados[c]] = repoNormalizarCelda_(valores[c]);
  }
  return obj;
}

// Despacho de las casillas de Pedidos.
function codeAlEditarPedidos_(colNombre, hoja, fila, encabezados) {
  var colId = repoColIndice_(encabezados, 'pedido_id');
  var pedidoId = String(hoja.getRange(fila, colId).getValue()).trim();
  var ahora = Date.now();
  var estado = repoLeerEstado_();
  var datos = { pedido_id: pedidoId };

  var resultado;
  if (colNombre === 'confirmar_check') resultado = Dominio.confirmar(estado, datos, ahora);
  else if (colNombre === 'verificado_check') resultado = Dominio.verificado(estado, datos, ahora);
  else if (colNombre === 'entregar_check') resultado = Dominio.entregar(estado, datos, ahora);
  else if (colNombre === 'cancelar_check') resultado = Dominio.cancelar(estado, datos, ahora);
  else if (colNombre === 'devuelto_check') resultado = Dominio.devuelto(estado, datos, ahora);
  else return;

  if (resultado.ok) {
    repoAplicarCambios_(resultado.cambios);
  } else {
    codeDesmarcar_(hoja, fila, encabezados, colNombre);
  }
  repoEscribirMensajeFila_('Pedidos', fila, resultado.mensaje);
}

// Despacho de las casillas de Lotes.
function codeAlEditarLotes_(colNombre, hoja, fila, encabezados) {
  var ahora = Date.now();
  var estado = repoLeerEstado_();
  var filaObj = codeLeerFilaObjeto_(hoja, fila, encabezados);
  var datos = { fila: filaObj, filaNum: fila };

  var resultado;
  if (colNombre === 'coccion_check') resultado = Dominio.coccion(estado, datos, ahora);
  else if (colNombre === 'envasar_check') resultado = Dominio.envasar(estado, datos, ahora);
  else return;

  if (resultado.ok) {
    repoAplicarCambios_(resultado.cambios);
  } else {
    codeDesmarcar_(hoja, fila, encabezados, colNombre);
  }
  repoEscribirMensajeFila_('Lotes', fila, resultado.mensaje);
}

// Despacho de la casilla listo_check de Venta_rapida.
function codeAlEditarVentaRapida_(hoja, fila, encabezados) {
  var ahora = Date.now();
  var estado = repoLeerEstado_();
  var filaObj = codeLeerFilaObjeto_(hoja, fila, encabezados);
  var tipo = typeof filaObj.tipo === 'string' ? filaObj.tipo.trim() : filaObj.tipo;

  // Deuda técnica de Prompt 1: MERMA se detiene si hay un lote con saldo cuyo
  // vence_en está vacío o es inválido (evita ordenar con fecha ambigua).
  if (tipo === 'MERMA') {
    var aviso = codeMermaLoteFechaDudosa_(estado, ahora);
    if (aviso) {
      codeDesmarcar_(hoja, fila, encabezados, 'listo_check');
      repoEscribirMensajeFila_('Venta_rapida', fila, aviso);
      return;
    }
  }

  var datos = { fila: filaObj, filaNum: fila };
  var resultado = Dominio.ventaRapida(estado, datos, ahora);

  if (resultado.ok) {
    repoAplicarCambios_(resultado.cambios);
  } else {
    codeDesmarcar_(hoja, fila, encabezados, 'listo_check');
  }
  repoEscribirMensajeFila_('Venta_rapida', fila, resultado.mensaje);
}

// Devuelve un aviso (string) si algún lote con saldo MEDIANO tiene vence_en
// vacío o no convertible a fecha; null si todo está bien.
function codeMermaLoteFechaDudosa_(estado, ahora) {
  // Saldo por lote (reutiliza la lógica del dominio para no divergir).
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
