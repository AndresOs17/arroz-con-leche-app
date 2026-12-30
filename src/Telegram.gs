/**
 * Telegram.gs — Alertas en texto plano para venta-v1 (contrato v7).
 *
 * Sin funciones públicas: todo termina en `_`. Un fallo de Telegram NUNCA
 * lanza excepción ni cancela un pedido: siempre devuelve { ok, error? }.
 *
 * Secretos en PropertiesService (nunca en el código):
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
 */

// Envía un mensaje de texto plano. Valida HTTP 200-299 Y JSON.parse(body).ok.
// Devuelve { ok:true } o { ok:false, error }.
function telegramEnviar_(texto) {
  try {
    var props = PropertiesService.getScriptProperties();
    var token = props.getProperty('TELEGRAM_BOT_TOKEN');
    var chatId = props.getProperty('TELEGRAM_CHAT_ID');
    if (!token || !chatId) {
      return { ok: false, error: 'Falta TELEGRAM_BOT_TOKEN o TELEGRAM_CHAT_ID.' };
    }

    var url = 'https://api.telegram.org/bot' + token + '/sendMessage';
    var opciones = {
      method: 'post',
      muteHttpExceptions: true,
      contentType: 'application/json',
      // Texto plano: sin parse_mode.
      payload: JSON.stringify({
        chat_id: chatId,
        text: String(texto === null || texto === undefined ? '' : texto),
        disable_web_page_preview: true,
      }),
    };

    var resp = UrlFetchApp.fetch(url, opciones);
    var codigo = resp.getResponseCode();
    if (codigo < 200 || codigo >= 300) {
      return { ok: false, error: 'HTTP ' + codigo };
    }
    var cuerpo = resp.getContentText();
    var json;
    try {
      json = JSON.parse(cuerpo);
    } catch (eParse) {
      return { ok: false, error: 'Respuesta no es JSON.' };
    }
    if (!json || json.ok !== true) {
      return { ok: false, error: 'Telegram respondió ok:false.' };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: 'Fallo de red o API.' };
  }
}

// Construye el texto de aviso en texto plano, EXCLUSIVAMENTE desde la fila
// saneada del pedido (nunca desde los datos crudos del cliente).
function telegramTextoPedido_(fila) {
  fila = fila || {};
  var lineas = [];
  lineas.push('Nuevo pedido ' + telegramTxt_(fila.pedido_id));
  if (!telegramVacio_(fila.estado_pedido)) lineas.push('Estado: ' + telegramTxt_(fila.estado_pedido));
  if (!telegramVacio_(fila.resumen)) lineas.push('Resumen: ' + telegramTxt_(fila.resumen));
  if (!telegramVacio_(fila.cliente_nombre)) lineas.push('Cliente: ' + telegramTxt_(fila.cliente_nombre));
  if (!telegramVacio_(fila.telefono)) lineas.push('Tel: ' + telegramTxt_(fila.telefono));
  if (!telegramVacio_(fila.entrega_tipo)) lineas.push('Entrega: ' + telegramTxt_(fila.entrega_tipo));
  if (!telegramVacio_(fila.apto_torre)) lineas.push('Lugar: ' + telegramTxt_(fila.apto_torre));
  if (!telegramVacio_(fila.metodo_previsto)) lineas.push('Metodo: ' + telegramTxt_(fila.metodo_previsto));
  if (!telegramVacio_(fila.nota_cliente)) lineas.push('Nota: ' + telegramTxt_(fila.nota_cliente));
  if (!telegramVacio_(fila.total_calculado_cop)) lineas.push('Total: ' + telegramCOP_(fila.total_calculado_cop));
  return lineas.join('\n');
}

function telegramVacio_(v) {
  if (v === '' || v === null || v === undefined) return true;
  if (typeof v === 'string' && v.trim() === '') return true;
  return false;
}

function telegramTxt_(v) {
  if (v === null || v === undefined) return '';
  return (typeof v === 'string') ? v.trim() : String(v);
}

// Pesos sin decimales con punto de miles: 10000 -> "$10.000". Sin toLocaleString
// (depende del entorno). Lo que no sea un número finito se imprime como texto.
function telegramCOP_(v) {
  if (typeof v !== 'number' || !isFinite(v)) return telegramTxt_(v);
  var n = Math.round(v);
  var signo = n < 0 ? '-' : '';
  var cifras = String(n < 0 ? -n : n);
  var grupos = '';
  while (cifras.length > 3) {
    grupos = '.' + cifras.slice(cifras.length - 3) + grupos;
    cifras = cifras.slice(0, cifras.length - 3);
  }
  return signo + '$' + cifras + grupos;
}
