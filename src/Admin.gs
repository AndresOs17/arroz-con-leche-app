/**
 * Admin.gs — Panel de caja (contrato v10, §11.1 y §11.2: etapa 1A).
 *
 * Sin funciones públicas: todo termina en `_`. La única entrada es
 * `adminEjecutar` (Code.gs), que delega en `adminDespachar_`.
 *
 * El panel no tiene reglas propias: escribe en Venta_rapida la fila que
 * escribiría una persona y llama al mismo manejador que la casilla
 * (`codeAlEditarVentaRapida_`). Las reglas de negocio viven en Dominio; aquí
 * solo se valida el acceso y la forma de lo que se escribe en la hoja.
 *
 * Propiedades del script: ADMIN_TOKEN y VENDEDOR_TOKEN (mínimo 32 caracteres).
 * Nunca se registran tokens ni `datos`.
 */

var ADMIN_TOKEN_MIN_ = 32;
var ADMIN_RE_REQ_ID_ = /^[A-Za-z0-9][A-Za-z0-9-]{15,63}$/;
var ADMIN_RE_ATENDIDO_ = /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ][A-Za-zÁÉÍÓÚÜÑáéíóúüñ ]{1,19}$/;
var ADMIN_NOTA_MAX_ = 200;

var ADMIN_MSJ_ACCESO_ = 'Clave no válida. Pídele la clave a Andrés.';
var ADMIN_MSJ_FALLO_ = 'No sé si se guardó. Toca Reintentar; no se duplica.';

// Columnas de Venta_rapida que el panel escribe o lee. Si falta una, setValues
// perdería el dato en silencio: se rechaza antes de escribir.
var ADMIN_VR_COLS_ = ['listo_check', 'tipo', 'cantidad', 'cantidad_con_pasas', 'medio_pago', 'total_cop',
  'atendido_por', 'nota', 'hora', 'procesado_en', 'mensaje', 'req_id'];

// Tipos que cada rol puede anotar. En 1A ambos roles solo VENTA y SIN_STOCK;
// MUESTRA, MERMA y compra se habilitan en 1B.
var ADMIN_TIPOS_POR_ROL_ = {
  DUENO: ['VENTA', 'SIN_STOCK'],
  VENDEDOR: ['VENTA', 'SIN_STOCK'],
};

// Tabla cerrada de acciones (se consulta con hasOwnProperty).
var ADMIN_ACCIONES_ = {
  estado: { escribe: false, validar: adminValidarEstado_, ejecutar: adminEjecutarEstado_ },
  anotar: { escribe: true, validar: adminValidarAnotar_, ejecutar: adminEjecutarAnotar_ },
};

// --------------------------------------------------------------------------
// Entrada: token -> rol -> acción -> datos -> candado (si escribe) -> openById
// --------------------------------------------------------------------------

function adminDespachar_(token, accion, datos) {
  var lock = null;
  var tieneLock = false;
  var nombreAccion = '';
  try {
    var rol = adminRol_(token);
    if (rol === null) return adminRespuesta_(false, ADMIN_MSJ_ACCESO_, null);

    if (typeof accion !== 'string' || !Object.prototype.hasOwnProperty.call(ADMIN_ACCIONES_, accion)) {
      return adminRespuesta_(false, 'Acción no permitida.', null);
    }
    nombreAccion = accion;
    var def = ADMIN_ACCIONES_[accion];

    var d = adminDatosPlano_(datos);
    if (d === null) return adminRespuesta_(false, 'Solicitud inválida.', null);
    var val = def.validar(rol, d);
    if (!val.ok) return adminRespuesta_(false, val.mensaje, null);

    var ahoraMs = Date.now();
    if (def.escribe) {
      lock = LockService.getScriptLock();
      tieneLock = lock.tryLock(10000);
      if (!tieneLock) throw new Error('Candado ocupado.');
    }
    var ss = codeAbrirLibro_();
    return def.ejecutar(ss, rol, val.datos, ahoraMs);
  } catch (err) {
    // Solo la acción (ya validada) y el error; nunca el token ni `datos`.
    console.error('adminEjecutar' + (nombreAccion ? ' ' + nombreAccion : '') + ': ' +
      (err && err.message ? err.message : 'error'));
    throw new Error(ADMIN_MSJ_FALLO_);
  } finally {
    if (tieneLock) {
      try { SpreadsheetApp.flush(); } catch (eFlush) {}
      lock.releaseLock();
    }
  }
}

function adminRespuesta_(ok, mensaje, datos) {
  return { ok: ok, mensaje: mensaje, datos: datos === undefined ? null : datos };
}

// --------------------------------------------------------------------------
// Acceso
// --------------------------------------------------------------------------

// 'DUENO', 'VENDEDOR' o null. Sin ADMIN_TOKEN válido nadie entra como dueño;
// un VENDEDOR_TOKEN vacío o corto se ignora.
function adminRol_(token) {
  var props = PropertiesService.getScriptProperties();
  var dueno = adminTokenConfigurado_(props.getProperty('ADMIN_TOKEN'));
  var vendedor = adminTokenConfigurado_(props.getProperty('VENDEDOR_TOKEN'));
  var dado = typeof token === 'string' ? token.trim() : '';
  // Se comparan las dos claves siempre, sin atajos.
  var esDueno = adminIgualesTiempoConstante_(dado, dueno);
  var esVendedor = adminIgualesTiempoConstante_(dado, vendedor);
  if (esDueno) return 'DUENO';
  if (esVendedor) return 'VENDEDOR';
  return null;
}

function adminTokenConfigurado_(valor) {
  if (typeof valor !== 'string') return null;
  var t = valor.trim();
  return t.length >= ADMIN_TOKEN_MIN_ ? t : null;
}

// El tiempo depende solo del largo de la clave configurada, no de dónde difiere.
function adminIgualesTiempoConstante_(dado, esperado) {
  if (esperado === null || typeof dado !== 'string' || dado.length < ADMIN_TOKEN_MIN_) return false;
  var dif = dado.length ^ esperado.length;
  for (var i = 0; i < esperado.length; i++) {
    var c = i < dado.length ? dado.charCodeAt(i) : 0;
    dif |= c ^ esperado.charCodeAt(i);
  }
  return dif === 0;
}

// --------------------------------------------------------------------------
// Validación de datos (forma de lo que se escribe; las reglas son de Dominio)
// --------------------------------------------------------------------------

// Objeto plano o {} si no hay. Arreglos, fechas, texto u objetos con clase -> null.
function adminDatosPlano_(datos) {
  if (datos === undefined || datos === null) return {};
  if (typeof datos !== 'object' || Object.prototype.toString.call(datos) !== '[object Object]') return null;
  var proto = Object.getPrototypeOf(datos);
  if (proto !== null && Object.getPrototypeOf(proto) !== null) return null;
  return datos;
}

function adminCampo_(d, nombre) {
  return Object.prototype.hasOwnProperty.call(d, nombre) ? d[nombre] : undefined;
}

function adminTextoNFC_(v) {
  var t = v.trim();
  return typeof t.normalize === 'function' ? t.normalize('NFC') : t;
}

// atendido_por: 2 a 20 letras y espacios (tildes, ü y ñ), empieza por letra.
function adminNombreValido_(v) {
  if (typeof v !== 'string') return null;
  var t = adminTextoNFC_(v);
  return ADMIN_RE_ATENDIDO_.test(t) ? t : null;
}

function adminValidarEstado_(rol, d) {
  var nombre = adminCampo_(d, 'atendido_por');
  if (nombre === undefined || nombre === null) nombre = '';
  if (typeof nombre !== 'string') return { ok: false, mensaje: 'Solicitud inválida.' };
  return { ok: true, datos: { atendido_por: adminTextoNFC_(nombre) } };
}

function adminValidarAnotar_(rol, d) {
  var reqId = adminCampo_(d, 'req_id');
  if (typeof reqId !== 'string' || !ADMIN_RE_REQ_ID_.test(reqId)) {
    return { ok: false, mensaje: 'Identificador de envío inválido.' };
  }

  var tipo = adminCampo_(d, 'tipo');
  tipo = typeof tipo === 'string' ? tipo.trim() : '';
  var permitidos = Object.prototype.hasOwnProperty.call(ADMIN_TIPOS_POR_ROL_, rol) ? ADMIN_TIPOS_POR_ROL_[rol] : [];
  if (permitidos.indexOf(tipo) === -1) return { ok: false, mensaje: 'Ese tipo no se puede anotar desde la caja.' };

  var atendido = adminNombreValido_(adminCampo_(d, 'atendido_por'));
  if (atendido === null) return { ok: false, mensaje: 'Escribe tu nombre: de 2 a 20 letras.' };

  var nota = adminCampo_(d, 'nota');
  if (nota === undefined || nota === null) nota = '';
  if (typeof nota !== 'string') return { ok: false, mensaje: 'La nota debe ser texto.' };
  nota = nota.trim();
  if (nota.length > ADMIN_NOTA_MAX_) return { ok: false, mensaje: 'La nota puede tener hasta 200 caracteres.' };

  // Las cantidades se escriben como número; Dominio decide si son válidas.
  var cantidad = adminCampo_(d, 'cantidad');
  if (typeof cantidad !== 'number' || !isFinite(cantidad)) return { ok: false, mensaje: 'La cantidad debe ser un número.' };

  var conPasas = '';
  var medio = '';
  if (tipo === 'VENTA') {
    conPasas = adminCampo_(d, 'cantidad_con_pasas');
    if (conPasas === undefined || conPasas === null) conPasas = '';
    if (conPasas !== '' && (typeof conPasas !== 'number' || !isFinite(conPasas))) {
      return { ok: false, mensaje: 'Los vasos con pasas deben ser un número.' };
    }
    medio = adminCampo_(d, 'medio_pago');
    if (typeof medio !== 'string') return { ok: false, mensaje: 'Elige Efectivo o Llave.' };
    medio = medio.trim();
  }

  return {
    ok: true,
    datos: {
      req_id: reqId,
      tipo: tipo,
      cantidad: cantidad,
      cantidad_con_pasas: conPasas,
      medio_pago: Dominio._blindarTexto(medio),
      atendido_por: Dominio._blindarTexto(atendido),
      nota: Dominio._blindarTexto(nota),
    },
  };
}

// --------------------------------------------------------------------------
// Acciones
// --------------------------------------------------------------------------

function adminEjecutarEstado_(ss, rol, d, ahoraMs) {
  return adminEstado_(ss, rol, d, ahoraMs);
}

function adminEjecutarAnotar_(ss, rol, d, ahoraMs) {
  return adminAnotar_(ss, d, ahoraMs);
}

// estado { atendido_por }: lo que necesita la caja. El vendedor no recibe otros totales.
function adminEstado_(ss, rol, d, ahoraMs) {
  if (typeof ahoraMs !== 'number' || !isFinite(ahoraMs)) ahoraMs = Date.now();
  var estado = repoLeerEstado_(ss);
  var disp = Dominio.disponibilidad(estado, ahoraMs);
  // Stock corrupto, no "tienda web cerrada": se calcula aparte de acepta_pedidos.
  var inconsistente = !Dominio._validarMovimientosMediano(estado).ok ||
    !Dominio._validarItemsApartados(estado, ahoraMs, null).ok;
  var nombre = d && typeof d.atendido_por === 'string' ? d.atendido_por : '';
  return adminRespuesta_(true, '', {
    rol: rol,
    stock_disponible: disp.stock_disponible,
    precio_cop: disp.precio_cop,
    pasas_activas: disp.pasas_activas,
    llave_pago: disp.llave_pago,
    titular_llave: disp.titular_llave,
    stock_inconsistente: inconsistente,
    mi_efectivo_hoy: adminMiEfectivoHoy_(estado, nombre, ahoraMs),
  });
}

// Efectivo cobrado hoy (día de Bogotá, UTC-5) por quien atiende. Excluye lo devuelto.
// repoLeerEstado_ ya entrega las fechas como números (repoNormalizarCelda_).
function adminMiEfectivoHoy_(estado, nombre, ahoraMs) {
  var norm = function (v) {
    var t = String(v === null || v === undefined ? '' : v).trim();
    if (typeof t.normalize === 'function') t = t.normalize('NFC');
    return t.toLowerCase();
  };
  var dia = function (ms) { return Math.floor((ms - 5 * 3600000) / 86400000); };
  var yo = norm(nombre);
  if (!yo) return 0;
  var hoy = dia(ahoraMs);
  return estado.pedidos.reduce(function (suma, p) {
    var total = Dominio._num(p.total_calculado_cop), cuando = Dominio._aMs(p.entregado_en);
    var mio = Dominio._norm(p.canal) === 'PRESENCIAL' && Dominio._norm(p.estado_pedido) === 'ENTREGADO' &&
      Dominio._norm(p.estado_pago) === 'VERIFICADO' && Dominio._norm(p.metodo_previsto) === 'EFECTIVO' &&
      norm(p.atendido_por) === yo && total !== null &&
      typeof cuando === 'number' && dia(cuando) === hoy;
    return mio ? suma + total : suma;
  }, 0);
}

// Fila de Venta_rapida con ese req_id (recortado), o -1.
function adminFilaPorReq_(hoja, enc, reqId) {
  var col = repoColIndice_(enc, 'req_id');
  var alto = hoja.getMaxRows() - 1;
  if (col < 0 || alto < 1) return -1;
  var v = hoja.getRange(2, col, alto, 1).getValues();
  for (var i = 0; i < v.length; i++) if (String(v[i][0]).trim() === reqId) return i + 2;
  return -1;
}

// Primera fila sin datos en ninguna columna que no sea _check, o -1.
function adminPrimeraFilaVacia_(hoja, enc) {
  var alto = hoja.getMaxRows() - 1;
  if (alto < 1) return -1;
  var v = hoja.getRange(2, 1, alto, enc.length).getValues();
  for (var i = 0; i < v.length; i++) {
    var ocupada = enc.some(function (h, c) { return !codeTerminaEnCheck_(h) && !codeCeldaVacia_(v[i][c]); });
    if (!ocupada) return i + 2;
  }
  return -1;
}

// d = { req_id, tipo, cantidad, cantidad_con_pasas, medio_pago, atendido_por, nota } ya validado.
function adminAnotar_(ss, d, ahoraMs) {
  if (typeof ahoraMs !== 'number' || !isFinite(ahoraMs)) ahoraMs = Date.now();
  var hoja = repoHoja_(ss, 'Venta_rapida'), enc = repoEncabezados_(hoja);
  var faltan = ADMIN_VR_COLS_.filter(function (n) { return repoColIndice_(enc, n) < 0; });
  if (faltan.length) {
    return adminRespuesta_(false, 'Faltan columnas en Venta_rapida: ' + faltan.join(', ') + '. No se anotó nada.', null);
  }

  // Si hay fila con ese req_id se retoma; si no, una sola escritura: la fila queda completa o no queda.
  var fila = adminFilaPorReq_(hoja, enc, d.req_id);
  if (fila < 0) {
    fila = adminPrimeraFilaVacia_(hoja, enc);
    if (fila < 0) {
      return adminRespuesta_(false, 'No quedan filas libres en Venta_rapida (filas: ' + hoja.getMaxRows() +
        '). No se anotó nada.', null);
    }
    var esVenta = d.tipo === 'VENTA';
    var valores = {
      listo_check: false, req_id: d.req_id, tipo: d.tipo, cantidad: d.cantidad,
      cantidad_con_pasas: esVenta ? d.cantidad_con_pasas : '', medio_pago: esVenta ? d.medio_pago : '',
      atendido_por: d.atendido_por, nota: d.nota,
    };
    hoja.getRange(fila, 1, 1, enc.length).setValues([enc.map(function (h) {
      return Object.prototype.hasOwnProperty.call(valores, h) ? valores[h] : '';
    })]);
  }

  var colListo = repoColIndice_(enc, 'listo_check');
  var leer = function () {
    var v = hoja.getRange(fila, 1, 1, enc.length).getValues()[0];
    return function (n) { return v[repoColIndice_(enc, n) - 1]; };
  };
  var celda = leer();
  if (codeCeldaVacia_(celda('procesado_en'))) {
    codeAlEditarVentaRapida_(ss, hoja, fila, colListo, enc);
    celda = leer();
  }
  var ok = !codeCeldaVacia_(celda('procesado_en'));
  // listo_check = TRUE solo si quedó procesado_en (Resumen cuenta las filas marcadas).
  if (ok) hoja.getRange(fila, colListo).setValue(true);

  var estado = repoLeerEstado_(ss), pedido = null;
  if (ok && String(celda('tipo')).trim() === 'VENTA') {
    var clave = 'VR-' + fila + '-' + Math.floor(codeCeldaAMs_(celda('hora')) / 1000);
    pedido = estado.pedidos.filter(function (p) { return p.idempotency_key === clave; })[0] || null;
  }
  var mensaje = celda('mensaje');
  mensaje = codeCeldaVacia_(mensaje) ? (ok ? 'Anotado.' : 'No se pudo anotar.') : String(mensaje).trim();
  return adminRespuesta_(ok, mensaje, {
    pedido_id: pedido ? String(pedido.pedido_id) : null,
    total_cop: pedido ? Dominio._num(pedido.total_calculado_cop) : null,
    stock_disponible: Dominio.disponibilidad(estado, ahoraMs).stock_disponible,
  });
}
