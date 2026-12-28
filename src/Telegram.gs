/**
 * Telegram.gs — Alertas en texto plano para venta-v1.
 *
 * Todas las funciones terminan en `_`. Un fallo de Telegram NUNCA lanza
 * excepción ni cancela un pedido: siempre devuelve { ok, error? }.
 *
 * Secretos en PropertiesService (nunca en el código):
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID.
 */

// Envía un mensaje de texto plano. Devuelve { ok:true } o { ok:false, error }.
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
      return { ok: false, error: 'HTTP ' + codigo + ': ' + resp.getContentText() };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// Construye el texto de aviso de un pedido nuevo (texto plano).
function telegramTextoPedido_(resultado, datos) {
  var lineas = [];
  lineas.push('Nuevo pedido ' + (resultado.pedido_id || ''));
  if (resultado.estado_pedido) lineas.push('Estado: ' + resultado.estado_pedido);
  if (resultado.resumen) lineas.push('Resumen: ' + resultado.resumen);
  if (datos && datos.cliente_nombre) lineas.push('Cliente: ' + datos.cliente_nombre);
  if (datos && datos.telefono) lineas.push('Tel: ' + datos.telefono);
  if (datos && datos.entrega_tipo) lineas.push('Entrega: ' + datos.entrega_tipo);
  if (datos && datos.apto_torre) lineas.push('Lugar: ' + datos.apto_torre);
  if (typeof resultado.total_calculado_cop === 'number') {
    lineas.push('Total: ' + resultado.total_calculado_cop);
  }
  return lineas.join('\n');
}
