# Contrato de datos y reglas: venta-v1 (v7)

## 1. Alcance
- Un producto: `MEDIANO`. `negocio_id` = `arroz-2026`.
- Una olla base; pasas como topping.
- Pago EFECTIVO o LLAVE, verificado a mano. **Sin fiado.**
- Sin preventa: sin stock, el pedido queda `EN_ESPERA`.
- Descuentos y reseñas quedan **fuera de v1**: el total es siempre `cantidad × precio_cop` (un descuento manual descuadraría `Pagos`).
- Por defecto: máximo 4 vasos, vida útil 48 h y reserva de 30 min; manda lo que diga §2. La reserva es el plazo para confirmar y pagar, no para recoger.
- Despliegue: Apps Script V8 (`src/appsscript.json`). En el editor web de Apps Script, `src/Dominio.js` se pega como `Dominio.gs`. Paleta y estilo visual pertenecen exclusivamente al Prompt 3 (no inventar colores ni textos fijos en código fuera del Prompt 3).

## 2. Pestañas y columnas
- `Config`: clave, valor, descripcion
- `Productos`: producto_id, negocio_id, nombre, capacidad_oz, precio_cop, activo
- `Insumos`: insumo_id, negocio_id, nombre, unidad, costo_unitario_ref_cop, activo
- `Lotes`: coccion_check, envasar_check, lote_id, negocio_id, cocinado_en, vence_en, volumen_neto_ml, vasos_a_envasar, costo_total_lote_cop, nota, mensaje
- `Movimientos`: mov_id, negocio_id, creado_en, tipo, referencia_id, lote_id, pedido_id, cantidad, costo_cop, nota
- `Pedidos`: confirmar_check, verificado_check, entregar_check, cancelar_check, devuelto_check, pedido_id, cliente_nombre, resumen, total_calculado_cop, metodo_previsto, estado_pedido, estado_pago, mensaje, telefono, entrega_tipo, apto_torre, canal, creado_en, reservado_hasta, entregado_en, nota_cliente, alerta_enviada, idempotency_key, negocio_id, atendido_por
- `Items`: item_id, pedido_id, negocio_id, producto_id, cantidad, con_pasas, precio_unit_cop
- `Pagos`: pago_id, pedido_id, negocio_id, registrado_en, monto_cop, metodo_real, estado, referencia_manual
- `Venta_rapida`: listo_check, tipo, cantidad, cantidad_con_pasas, medio_pago, total_cop, hora, atendido_por, nota, procesado_en, mensaje

`Resumen`, `Costo_beneficio` y `Leeme` no se tocan.

- **Nota operativa sobre `Resumen`:** sus fórmulas usan `Venta_rapida!$J$2:$J$1000=""` y `$A$2:$A$1000=TRUE`. Si una fila `VENTA` falla a mitad de camino (ya escribió `Pagos`/`Movimientos` pero `procesado_en` sigue vacío y `listo_check` quedó `TRUE`), `Resumen` doble-cuenta caja y vasos hasta que la fila se reintente y selle.
- `Config`: las del archivo más `inicio_sistema` (fecha y hora en que empieza a operar `alEditar`), `nombre_venta` y `puntos_encuentro`. Al leer `Config`, `whatsapp_contacto`, `llave_pago`, `titular_llave`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta` y `puntos_encuentro` se normalizan siempre a string recortado (tolerando si Sheets guardó `whatsapp_contacto` como número).
- `puntos_encuentro`: texto separado por `|`. Se recorta cada punto y se descartan los vacíos, repetidos o de más de 30 caracteres.
- **Filas, casillas y formato de hoja:**
  - `Items` debe tener filas de datos vacías (nunca solo la fila 1 de encabezados).
  - En el archivo base las casillas `_check` llegan hasta la fila 200 y cuentan como contenido: **no usar `appendRow` ni `getLastRow`**. Escribir en la primera fila cuya clave esté vacía (`pedido_id`, `lote_id`, `tipo`, `item_id`, `pago_id`, `mov_id`).
  - No mezclar filas con casilla y sin casilla en `Pedidos`, `Lotes` o `Venta_rapida` (si se amplía de 200 a 500, extender las casillas). Los mensajes de falta de espacio reportan `hoja.getMaxRows()`, nunca `200` fijo.
  - Columnas ID, `telefono`, `idempotency_key`, `apto_torre`, `cliente_nombre` y `nota_cliente` deben llevar formato de texto plano (`@`) en la hoja. En `Config`, aplicar `@` únicamente a las celdas de valor de `whatsapp_contacto` y `llave_pago` (nunca a toda la columna, para no convertir números como `ml_por_vaso` en texto).
- Booleanos (`acepta_pedidos`, `pasas_activas`, `Productos.activo`, `Items.con_pasas`): aceptar `TRUE`/`FALSE` booleano o texto, siempre con `_esVerdadero`.
- **Precio:** sale de `Productos`, fila `MEDIANO`, `precio_cop`; esa fila debe estar `activo`. No existe `precio_cop` en `Config`.
- **Config:** el dominio lee de `estado.config`: `max_vasos_por_pedido` (si no es válido, 4), `ttl_reserva_min` (si no, 30), `vida_util_horas` (si no, 48; nunca más de 48) y `ml_por_vaso` (obligatorio para envasar).
- **Números:** solo vale un valor de tipo `number` y finito. Se rechazan texto (`''`, `' '`, `'5.000'`), booleanos, `NaN` e `Infinity`. Aplica a precio, capacidad, Config, payload, filas de Lotes y Venta_rapida y cantidades de Items y Movimientos. Una celda mal formateada debe fallar a la vista, no cobrar 5 pesos.
- Los textos se recortan (`trim`) antes de validarlos. Al leer pestañas, `RepoSheets` recorta `pedido_id`, `item_id`, `pago_id`, `mov_id`, `lote_id`, `referencia_id`, `producto_id`, `negocio_id`, `estado`, `estado_pedido`, `estado_pago`, `tipo`, `canal`, `idempotency_key`, `metodo_previsto` y `metodo_real`, y evalúa la columna clave ya recortada.
- Fechas: en la hoja, fecha real; en el dominio, milisegundos; hacia el navegador, texto ISO o `null` (`google.script.run` no devuelve `Date`).
- `alerta_enviada`: fecha y hora real (`Date` en la hoja) del envío exitoso de Telegram; vacía si no se ha enviado. **No** guardar booleano `TRUE`.
- `estado_pedido`: `EN_ESPERA`, `NUEVO`, `CONFIRMADO`, `ENTREGADO`, `CANCELADO` (no existe `LISTO`).
- `estado_pago`: `PENDIENTE`, `VERIFICADO`, `DEVUELTO`. `Pagos.estado`: `VERIFICADO`, `DEVUELTO`.
- `canal`: `WEB`, `PRESENCIAL`. `entrega_tipo`: `RECOGER`, `APARTAMENTO`, `PUNTO_ENCUENTRO`.

## 3. Forma del dominio y separación de capas
- `src/Dominio.js`: JavaScript puro (sin APIs de Google ni de Node, sin `import`/`export`, sin campos `#`, sin `new Date()` sin argumentos). Cada operación recibe `(estado, datos, ahoraMs)`; `estado` tiene `config`, `productos`, `lotes`, `movimientos`, `pedidos`, `items` y `pagos`. Devuelve `{ ok, mensaje, cambios: { insertar, actualizar } }`. No muta la entrada. Si `ok` es falso, no hay cambios. Todo vive en `const Dominio = { ... }` (sin funciones sueltas de nivel superior). Compara estados e IDs usando `_norm()`/`_trim()`. Describe el **estado final deseado** (no emite `actualizar` artificiales de 3 pasos sobre pedidos recién creados). `datos` es la entrada de la acción; para Lotes y Venta_rapida, `datos.fila` es el contenido de la fila y `datos.filaNum` su número. Excepción: `disponibilidad` devuelve un objeto plano (§6).
- IDs: `P-0001`, `L-001`, `I-0001`, `PG-0001`, `M-0001`; el siguiente es el máximo del número tras el guion + 1 (comparación numérica). Para `P-`, el máximo se busca en Pedidos, Items, Pagos y Movimientos.
- `src/RepoSheets.gs`: acceso a Sheets siempre por nombre de encabezado (fila 1), sin funciones públicas (todo termina en `_`). Ejecuta el protocolo físico de escritura de 3 pasos (§8) mediante la función pura `repoPlanificarCambios_(cambios)` (sin APIs de Google, testeable en Node con `vm`).
- `src/Telegram.gs`: texto plano sin `parse_mode`, `try/catch`, `muteHttpExceptions`, todo termina en `_`. Valida HTTP 200–299 **y** `JSON.parse(body).ok === true`. Construye el texto desde la fila saneada, nunca desde `datos` crudos. Un fallo nunca cancela un pedido ni lanza excepción.
- `src/Code.gs`: únicas funciones públicas `doGet`, `obtenerDisponibilidad`, `crearPedido` y `alEditar`. Todo lo demás termina en `_`.
- `src/index.html` (Prompt 3): un solo archivo para `HtmlService`, sin React/Next/CDNs/npm.

## 4. Stock
| Movimiento | Signo | referencia_id | lote_id |
|---|---|---|---|
| ENVASADO | + | MEDIANO | obligatorio |
| ENTREGA | − | MEDIANO | obligatorio |
| MERMA | − | MEDIANO | obligatorio |
| AJUSTE | + o − (nota obligatoria) | MEDIANO | obligatorio |
| MUESTRA | + | VASITO_14 | vacío |
| COMPRA (se escribe a mano) | + | insumo_id | vacío |

`CONSUMO_LOTE` no se genera en v1.

- Una fila `MEDIANO` con `cantidad` no numérica detiene la operación.
- Una fila `ENTREGA` `MEDIANO` debe tener `cantidad < 0`; si tiene `cantidad >= 0` (o no numérica), detiene la operación como stock inconsistente (**no usar `Math.abs`** para enmascararla).
- Al leer `Movimientos`, **no descartar en silencio** una fila con `referencia_id` = `MEDIANO` (tras `trim`) cuya clave `mov_id` esté vacía: debe incluirse para que §4 detenga la operación con mensaje claro.
- Saldo de un lote = suma de `cantidad` `MEDIANO` con ese `lote_id`. Vigente si `ahora < vence_en`.
- Una fila `MEDIANO` sin `lote_id`, o con uno inexistente, **detiene la operación** con mensaje. No se adivina.
- La detención anterior aplica a toda operación que lea o mueva stock: `crearPedido`, `confirmar`, `verificado`, `entregar`, `envasar`, `VENTA`, `MERMA`, `AJUSTE` y `disponibilidad`. No aplica a `cancelar`, `devuelto`, `cocción`, `MUESTRA` ni `SIN_STOCK`.
- Aparta: `CONFIRMADO`, o `NUEVO` con `ahora < reservado_hasta`.
- `disponible` = max(0, saldo de lotes vigentes − vasos apartados).
- FEFO: ordenar por `vence_en`, `cocinado_en`, `lote_id`; repartir con un movimiento por lote. Si no alcanza, rechazar todo.
- `MERMA` toma primero lotes vencidos, luego FEFO. En `Dominio.js` (para mantener `P57`), un lote con saldo y `vence_en` vacío queda tras los vencidos con fecha real y antes de los vigentes (sin `NaN`). La guarda operativa que detiene `MERMA` ante `vence_en` vacío o inválido vive en `Code.gs` (§7).
- `AJUSTE` negativo usa FEFO sobre vigentes; positivo va al lote vigente **con fila `ENVASADO`** que vence primero (desempate: `cocinado_en`, `lote_id`), aunque su saldo sea 0.

## 5. `crearPedido(payload)`
Recibe: `idempotency_key`, `cliente_nombre`, `telefono`, `entrega_tipo`, `apto_torre`, `cantidad`, `cantidad_con_pasas`, `metodo_previsto`, `nota_cliente`, `website_trap`.

Devuelve siempre (cuando no lanza excepción): `ok`, `pedido_id`, `estado_pedido`, `total_calculado_cop`, `reservado_hasta`, `resumen`, `mensaje`.

**Rechazo de dominio (`ok:false`) vs fallo de infraestructura (excepción):**
- Si `datos` no es un objeto, o falla cualquier validación/regla de negocio o stock inconsistente, devuelve `ok:false` sin lanzar error (`null` en textos y fechas, `0` en `total_calculado_cop`).
- Si falla el bloqueo (`!lock.tryLock(10000)`) u ocurre un error inesperado de infraestructura (Sheets, propiedades faltantes, error no controlado), `crearPedido` **lanza excepción** (`throw new Error(...)`) con mensaje saneado (sin concatenar el `err` interno; registrar detalle solo en `console.error`). Así el cliente conserva `idempotency_key` ante fallo/timeout y solo la rota ante `ok:false`.

Orden de validación:
1. `website_trap` con contenido: `ok:false`, `"No pudimos registrar tu pedido. Escríbenos por WhatsApp"`, sin cambios ni aviso.
2. `idempotency_key`: 16 a 64 caracteres `/^[A-Za-z0-9][A-Za-z0-9-]{15,63}$/` (**sin empezar por `-` ni por `VR-`**); esto se valida **antes** de buscarla. Si ya existe y el pedido está completo, devolver ese recibo (aunque la web esté cerrada). Si está incompleto, completarlo según §8.
3. `acepta_pedidos` verdadero y `precio_cop` > 0 (en `Productos`, activo).
4. `cliente_nombre`: 2 a 60 caracteres tras recortar, medidos antes de anteponer `'`. `telefono`: obligatorio; quitar espacios, guiones, paréntesis y `+57` (o `57` si hay 12 dígitos); queda como texto de 10 dígitos que empieza por `3`.
5. `entrega_tipo` y `metodo_previsto` en sus listas. Si es `APARTAMENTO` o `PUNTO_ENCUENTRO`, `apto_torre` es obligatorio (1 a 30 tras recortar, se guarda blindado). En `PUNTO_ENCUENTRO` debe ser exactamente uno de `puntos_encuentro`; si la lista está vacía, se rechaza. `nota_cliente` máx. 200 caracteres tras recortar, medidos antes de anteponer `'`.
6. `cantidad`: entero de 1 a `max_vasos_por_pedido`. `cantidad_con_pasas`: entero de 0 a `cantidad` (en `crearPedido`, solo `undefined` y `null` valen 0); si es > 0 y `pasas_activas` es falso, rechazar.
7. Un solo pedido activo con `canal` `WEB` (`NUEVO` vigente o `EN_ESPERA`) por teléfono. Uno `CONFIRMADO` no bloquea.

Resultado:
- Con stock: `NUEVO`, `reservado_hasta` = ahora + `ttl_reserva_min`. Sin stock: `EN_ESPERA`, `reservado_hasta` vacío.
- `Items`: una fila por variante. `resumen`: `"2 MEDIANO (sin pasas)"`, `"2 MEDIANO (1 con pasas)"`, `"2 MEDIANO (2 con pasas)"`.
- El total lo calcula el servidor: `cantidad × precio_cop`, sin recargo por pasas ni impuestos.
- Texto de usuario que empiece por `=`, `+`, `-`, `@`, tabulador o retorno se guarda con `'` delante.

Alerta por Telegram:
- Se envía **fuera** del bloqueo (§8) si se insertó un pedido nuevo **o** si se completó un pedido `WEB` incompleto cuya celda `alerta_enviada` estaba vacía. No se reenvía en recibos de pedidos ya completos.
- Texto plano tomado de la fila saneada: `pedido_id`, `estado_pedido`, `resumen`, `cliente_nombre`, `telefono`, `entrega_tipo`, `apto_torre`, `metodo_previsto`, `nota_cliente` (si existe) y `total_calculado_cop`.

## 6. Otras funciones públicas y manifiesto
- `src/appsscript.json`: `timeZone: "America/Bogota"`, `dependencies: {}`, `exceptionLogging: "STACKDRIVER"`, `runtimeVersion: "V8"`, `webapp: { executeAs: "USER_DEPLOYING", access: "ANYONE_ANONYMOUS" }`.
- `doGet(e)`: sirve `index` (`index.html`) con `addMetaTag('viewport', 'width=device-width, initial-scale=1')`.
- `obtenerDisponibilidad()`: devuelve únicamente `acepta_pedidos`, `pasas_activas`, `stock_disponible`, `precio_cop`, `max_vasos_por_pedido`, `ttl_reserva_min`, `proxima_tanda_texto`, `whatsapp_contacto`, `llave_pago`, `titular_llave`, `msg_aviso_datos`, `nombre_venta`, `puntos_encuentro` (arreglo), `producto_nombre`, `capacidad_oz`.
- El dominio expone `Dominio.disponibilidad(estado, ahoraMs)` devolviendo exactamente esos 15 campos. Textos ausentes o de solo espacios (`trim`): `''` (incluye `producto_nombre`).
  - Producto inexistente o inactivo: `producto_nombre` `''`, `capacidad_oz` `null`, `precio_cop` `0`, `acepta_pedidos` falso, `stock_disponible` `0`.
  - Precio inválido con producto activo: igual, pero conserva `producto_nombre` y `capacidad_oz`. Capacidad vacía o inválida: `null`, sin cerrar.
  - Stock inconsistente: `acepta_pedidos` falso y `stock_disponible` `0`; el precio sigue siendo el real.
  - Solo `config.acepta_pedidos` falso: `stock_disponible` es el real.

### 6.1 Contrato de interfaz web (`src/index.html` — SOLO para Prompt 3; NO implementar en Prompt 2.5)
- Pantalla única celular primero; textos vacíos tras `.trim()` ocultan su bloque (`llave_pago`, `whatsapp_contacto`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta`, `producto_nombre`). Sin bloque vacío de foto si no existe foto real.
- `idempotency_key`: generada con `crypto.getRandomValues` (nunca `Math.random`), 16–64 caracteres `[A-Za-z0-9-]`, **sin empezar por `-` ni por `VR-`**. Se crea al enviar si no existe.
- Persistencia (`localStorage` en `try/catch` con copia en memoria):
  - Antes de llamar a `crearPedido`, guardar envío pendiente con `guardado_en` = hora del **primer** envío de esa clave (reintentar no la cambia) y bloquear el formulario.
  - `ok:true`: guardar solo `pedido_id`, `estado_pedido`, `total_calculado_cop`, `reservado_hasta`, `resumen`, `metodo_previsto`, `guardado_en` y `vence_local`; borrar el pendiente.
  - `ok:false` del intento vigente: borrar pendiente y clave, desbloquear y mostrar mensaje con formulario intacto.
  - Fallo/excepción/timeout: **conservar** pendiente y clave; mostrar reintentar.
  - Numerar los intentos: ignorar fallos y `ok:false` de intentos anteriores.
  - Al abrir: descartar pendiente > 6 h y recibo > 48 h. Con recibo, mostrar `"Guardado: el estado puede haber cambiado"`.
- `vence_local` (`calcularVence(reservadoHasta, ttlMin, referenciaMs)`): si `reservado_hasta` es nulo o inválido → `null` (nunca pagable). Si `ttl_reserva_min > 0` → `guardado_en + ttl_reserva_min × 60000`; si no → `reservado_hasta`. Vencido si `ahora >= vence_local`. La hora mostrada (`Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit', hour12: true })`) es ese mismo `vence_local`.
- Recibo: `NUEVO` vigente + `LLAVE` muestra llave seleccionable, titular, Copiar (con respaldo si falla `clipboard`), hora límite y aviso `"Envía el comprobante por WhatsApp. Si ya pagaste, no transfieras otra vez"`. `NUEVO` con `reservado_hasta` nulo/inválido nunca es pagable. Un estado `"cerrado"` o un fallo al consultar disponibilidad nunca reemplazan un recibo/pendiente visible; al llegar disponibilidad nueva, redibuja también el recibo visible. Reevaluar vencimiento al volver a la pestaña.
- WhatsApp: quitar espacios, guiones, paréntesis y `+`; 10 dígitos con `3` → anteponer `57`; 12 con `57` → igual; otro formato → ocultar botón.
- `cantidad > stock_disponible > 0`: avisar que todo el pedido quedaría en espera y ofrecer `"Pedir solo N"`.

## 7. `alEditar`
- Disparador **instalable** (no se llama `onEdit`).
- Validar **antes de pedir el lock**: `if (!e || !e.range || typeof e.range.getSheet !== 'function') return;`.
- Solo actúa en columnas `_check`, fila ≥ 2, al quedar marcada (`TRUE` booleano o texto `'TRUE'` tras `trim` y mayúsculas).
- **Rangos multicelda** (`getNumRows() > 1 || getNumColumns() > 1`): si la hoja es `Pedidos`, `Lotes` o `Venta_rapida`, omitir fila 1, desmarcar **solo** las celdas `_check` dentro del rango (sin tocar datos de otras columnas), escribir `'Edita una casilla a la vez.'` en `mensaje` de esas filas y salir sin invocar `Dominio`.
- Si la acción falla, desmarca y explica en `mensaje`. Desmarcar no deshace.
- Si `!lock.tryLock(10000)` u ocurre un error inesperado: nunca propagar excepción; registrar en `console.error`, y en mejor esfuerzo (`try/catch`, sin sobrescribir la fila entera) desmarcar solo la casilla editada y escribir un aviso breve en `mensaje`.

### Pedidos
Validar que exista columna `pedido_id`; si está vacío tras `trim()`, desmarcar, escribir `'La fila no tiene pedido_id.'` y salir sin leer el resto de pestañas.

| Casilla | Exige | Efecto |
|---|---|---|
| confirmar | `NUEVO` o `EN_ESPERA`; `disponible` sin contar el propio ≥ vasos | `CONFIRMADO` |
| verificado | `estado_pago` `PENDIENTE` y no `CANCELADO` (recuperación: §8; en recuperación sobre `CANCELADO` conserva `CANCELADO` y avisa devolver) | Fila `VERIFICADO` en `Pagos` (`metodo_real` = `metodo_previsto`) y `estado_pago` `VERIFICADO`. Si ya estaba `CONFIRMADO` o `ENTREGADO`, sigue así. Si no, y `disponible` sin contar el propio ≥ vasos, `CONFIRMADO`; si no alcanza, conserva el estado y avisa `"devolver o reprogramar"` |
| entregar | `estado_pago` `VERIFICADO`; no `CANCELADO` ni ya entregado (recuperación: §8). Si aparta (o es recuperación parcial con `estado_pedido` `'ENTREGADO'` sin `entregado_en`), `saldo vigente ≥ vasos` (o `faltan`); si no, `disponible ≥ vasos` | Movimientos `ENTREGA`, `ENTREGADO`, `entregado_en` |
| cancelar | no `ENTREGADO`, `estado_pago` distinto de `VERIFICADO` y sin un `VERIFICADO` sin devolver en `Pagos`; si ya está `CANCELADO`, sin cambios y con mensaje | `CANCELADO` |
| devuelto | `estado_pago` `VERIFICADO` (recuperación: §8) | Fila nueva `DEVUELTO` (mismo monto positivo) y `estado_pago` `DEVUELTO`. Si no estaba entregado, `CANCELADO` |

`Pagos` solo crece. **Una devolución nunca reingresa vasos.**

### Lotes
- `coccion`: si la fila ya tiene `lote_id`, no cambia nada y lo dice en `mensaje`. Si no: `volumen_neto_ml > 0` y `costo_total_lote_cop` escrito (`≥ 0`). Vacío no es cero. Asigna `lote_id` y `negocio_id`; respeta `cocinado_en` si ya está escrito (no puede ser futuro), si no usa ahora; `vence_en` = `cocinado_en` + `vida_util_horas`.
- `envasar`: lote con `lote_id` y vigente; sin `ENVASADO` previo; vasos entero `> 0`; `ml_por_vaso` número finito `> 0`; `vasos × ml_por_vaso ≤ volumen_neto_ml`. Crea `ENVASADO`.

### Venta_rapida (`listo_check`)
- Primero verificar `procesado_en`: si tiene valor, desmarcar y escribir `'La fila ya fue procesada.'` sin tocar `hora` ni correr la guarda de `MERMA`.
- Si `procesado_en` y `hora` están ambas vacías: en `Code.gs`, fijar `hora = Math.floor(Date.now() / 1000) * 1000`, escribirla en la celda `hora` (`Date`) y llamar `SpreadsheetApp.flush()` **antes** de `Dominio.ventaRapida`. Si `hora` ya tiene valor (válido o inválido), **no pisarla**.
- Si `hora` existe y es anterior a `inicio_sistema`, o en llamada directa a `Dominio.ventaRapida` con `hora` vacía y `ahoraMs < inicio_sistema`, se rechaza. Si tiene un valor que no es fecha, o falta `inicio_sistema`, se rechaza.
- Para `tipo === 'MERMA'`, `Code.gs` ejecuta `codeMermaLoteFechaDudosa_` (lote con saldo `MEDIANO` cuyo `vence_en` esté vacío o inválido) **después** de comprobar `procesado_en` vacío y que no exista ya un movimiento `MERMA` con la clave `VR-<fila>-<hora_seg>`, y sin ocultar errores de `_validarMovimientosMediano`.
- `cantidad` entera `> 0` (`AJUSTE` admite negativo, no cero). En `VENTA`, `0 ≤ cantidad_con_pasas ≤ cantidad` y vacío es `0`; en otros tipos se ignora.
- `AJUSTE` positivo sin lote vigente ya envasado se rechaza. `AJUSTE` negativo solo descuenta de vigentes (para vencidos, `MERMA`).

| tipo | Efecto |
|---|---|
| VENTA | Exige precio válido (§2), `medio_pago` (`EFECTIVO` o `LLAVE`, queda como `metodo_real`) y `disponible` (no toma vasos apartados). Crea Pedido `PRESENCIAL` (`ENTREGADO`, `VERIFICADO`), `Items`, `Pago` y `ENTREGA`. Calcula `total_cop` |
| SIN_STOCK | Solo registra la demanda |
| MUESTRA | Movimiento `MUESTRA`; no descuenta vasos |
| MERMA / AJUSTE | Movimientos según §4 |

Todos, si salen bien, llenan `procesado_en`.

## 8. Concurrencia, persistencia segura y reintentos
- `crearPedido` y `alEditar`: `getScriptLock()`, `tryLock(10000)`, `SpreadsheetApp.flush()` antes de `lock.releaseLock()` en `finally`. Telegram se envía **fuera** del bloqueo.
- Al marcar `alerta_enviada` fuera del bloqueo, escribir **únicamente esa celda** con `new Date(Date.now())`, verificando que el `pedido_id` de esa fila siga coincidiendo (no usar `repoActualizarFilaNum_` para no pisar cambios concurrentes de `alEditar`). Sin reintento automático sobre pedidos ya completos.
- Abrir el libro (`SpreadsheetApp.openById` usando la propiedad `SHEET_ID`) **una sola vez** por invocación de `crearPedido`, `obtenerDisponibilidad` o `alEditar`.
- **Protocolo físico de 3 pasos (Opción C en `RepoSheets.gs`):** no hay transacciones en Sheets. `repoPlanificarCambios_(cambios)` (función pura) ordena la escritura así:
  1. **Paso 1 (`insertarPedidos`):** escribir filas nuevas en `Pedidos` completas con `idempotency_key`, omitiendo `estado_pedido` y `reservado_hasta`. En canal `WEB` se conserva `estado_pago: 'PENDIENTE'`. En canal `PRESENCIAL` se omiten **además** `estado_pago` y `entregado_en` hasta el paso 3a.
  2. **Paso 2 (`insertarHijas`):** `Items`, `Pagos`, `Movimientos` y `Lotes` (en ese orden), en **un solo `setValues` por pestaña**, saltando huecos pequeños para hallar el primer bloque contiguo libre (en `Movimientos`, una fila sin `mov_id` con `tipo` no vacío cuenta como ocupada). Si no hay bloque contiguo libre, **lanzar error** (prohibido caer a inserción 1×1 y prohibido hacer `getValues` por fila dentro de un bucle).
  3. **Paso 3a (`actualizarPedidos`):** cerrar las columnas omitidas del paso 1 (usando el `filaNum` ya conocido, fusionando si `Dominio` también actualiza ese `pedido_id`) y aplicar actualizaciones de pedidos existentes.
  4. **Paso 3b (`actualizarOtras`):** aplicar actualizaciones de otras pestañas y **siempre al final `Venta_rapida`** (`hora`, `total_cop`, `procesado_en`).
- `repoActualizarFilaNum_` escribe únicamente las columnas presentes en `cambios` (sin releer ni reescribir la fila entera, para no activar fórmulas desde texto del cliente); agrupa columnas vecinas y escribe al final el tramo que contenga columnas de sellado (`estado_pedido`, `lote_id`, `procesado_en`). `repoFilaDePedido_('')` (o solo espacios) devuelve `-1` de inmediato.
- Un pedido con `estado_pedido` vacío está incompleto: no aparta ni cuenta como activo. Un reintento con la misma clave lo completa con el mismo `pedido_id`, sin repetir filas ya escritas.
- Pedido incompleto: `confirmar`, `verificado`, `entregar` y `devuelto` lo rechazan; `cancelar` sí lo permite (también para `PRESENCIAL` incompleto, ya que no tiene `estado_pago = 'VERIFICADO'` ni fila en `Pagos`). `confirmar`, `verificado` y `entregar` también rechazan un pedido sin `Items`.
- Pedido `WEB` incompleto reintentado (mismo `pedido_id`): si ya tiene `Items`, mandan ellos y no se agrega ninguno; total y resumen salen de ellos y el stock se reevalúa. Si no tiene, el payload pasa todas las validaciones de §5 como si fuera nuevo.
- Sobre pedidos existentes, escribir las filas hijas antes que el estado.
- **Recuperación:** la fila hija existe pero `Pedidos` está desactualizado. No se agrega otra fila, se completa `Pedidos` y `ok:true`. Si `Pedidos` ya refleja el estado, `ok:false` sin cambios. Desactualizado significa:
  - `verificado`: hay `VERIFICADO` y `estado_pago` es `PENDIENTE`.
  - `devuelto`: hay `DEVUELTO` y `estado_pago` no es `DEVUELTO`, o `estado_pedido` no es `CANCELADO` ni `ENTREGADO`.
  - `entregar`: hay `ENTREGA` y `estado_pedido` no es `ENTREGADO`, o falta `entregado_en`.
- `ENTREGA` ya escrita: comparar sus vasos con los del pedido (`Items`). Si están todos (`faltan <= 0`), completar estados sin validar stock (conservando `entregado_en` si ya es válido). Si faltan (`faltan > 0`), **exigir `estado_pago === 'VERIFICADO'` y `estado_pedido !== 'CANCELADO'`** antes de validar y descontar solo la diferencia.
- `Venta_rapida`: antes de todo (si `procesado_en` y `hora` están vacías), escribir `hora` truncada a segundos enteros en la fila y hacer `flush()`. La clave es `VR-<fila>-<hora en segundos enteros>`. Para `VENTA` es la `idempotency_key`; para `MUESTRA`, `MERMA` y `AJUSTE` va al inicio de `nota` del movimiento (seguida de fin o espacio).
- `VENTA` reintentada con pedido incompleto: mismo `pedido_id`, se agregan solo las filas que falten y se completa. Si el pedido está completo, o el movimiento con la clave ya existe, y falta `procesado_en`: `ok:true` y solo se marca la fila.
- No ordenar ni borrar filas en las pestañas operativas.

## 9. Datos personales
Nombre, teléfono y apartamento se borran el 15 de enero de 2027, también en las copias. En el navegador del cliente (Prompt 3), un envío pendiente se descarta a las 6 h y un recibo sin datos personales a las 48 h.

## 10. Pruebas de aceptación
`[D]`: `node --test tests/dominio.test.js`. `[R]`: `node --test tests/repo.test.js` y `tests/regresion_repo.test.js` (Node `vm`, sin `npm`). `[H]`: hoja `PRUEBAS` o desplegado. `[F]`: **Prompt 3 (por crear; NO crear en Prompt 2.5)**.

### 10.1 Pruebas `[D]` — `tests/dominio.test.js`
**Existentes v6 (`P1–P49`):**

| # | Tipo | Situación → resultado |
|---|---|---|
| P1 | D | 5 disponibles, pide 3 → `NUEVO`, quedan 2 |
| P2 | D | 2 disponibles, pide 3 → `EN_ESPERA` sin `reservado_hasta`, quedan 2 |
| P3 | D, H | Misma `idempotency_key` → un pedido, un aviso; también con la web cerrada devuelve el recibo |
| P4 | D | `NUEVO` a los 31 min → libera vasos |
| P5 | D | Confirmar `NUEVO` vencido sin stock → rechazado |
| P6 | D | Entregar sin pago verificado → rechazado |
| P7 | D | Cancelar un pagado → rechazado |
| P8 | H | Dos celulares, último vaso → un `NUEVO` y un `EN_ESPERA` |
| P9 | D | Lote de 48 h o más → no disponible |
| P10 | D | `cantidad` 0, -1, 1.5 o 5 → rechazada |
| P11 | D | Segundo pedido activo, mismo teléfono → rechazado |
| P12 | D | Cambiar precio en `Productos` → un pedido nuevo usa el nuevo; el anterior y su devolución conservan el original |
| P13 | D | Entregar un `ENTREGADO` → `ok:false`, sin descontar. `ENTREGA` completa o parcial con `Pedidos` sin actualizar → `ok:true` y total exacto (caso: lote 3, 2 entregados, pedido 3) |
| P14 | H | Funciones públicas con basura desde la consola → sin cambios |
| P15 | D | Lotes 2 y 5, entregar 3 → 2 del que vence antes y 1 del otro |
| P16 | H | `acepta_pedidos` falso → no entra pedido, WhatsApp visible |
| P17 | D | Pagar un `NUEVO` vencido sin stock → pago registrado, estado igual, aviso |
| P18 | H | Token de Telegram malo → el pedido se guarda |
| P19 | D | `EN_ESPERA` confirmado y entregado → el stock baja |
| P20 | D | Nombre `=1+1` → guardado como texto |
| P21 | D | `MUESTRA` → vasos `MEDIANO` sin cambio |
| P22 | H | Casillas desde la app móvil de Sheets → responden |
| P23 | D | 2 vasos, 1 con pasas → dos `Items` y resumen correcto |
| P24 | D | `cantidad_con_pasas > cantidad`, o pasas inactivas → rechazado |
| P25 | D | Fila `MEDIANO` sin `lote_id` o con cantidad de texto → las operaciones públicas de §4 se detienen |
| P26 | D | `MERMA` con un lote vencido y otro vigente → sale primero del vencido |
| P27 | D | Devolver: sin entregar → `CANCELADO` y libera; entregado → sin movimiento; la fila `VERIFICADO` no cambia |
| P28 | D | `Venta_rapida` ya procesada o anterior a `inicio_sistema` → sin cambios |
| P29 | D | Envasar de más o dos veces → rechazado |
| P30 | D | Venta presencial no puede tomar vasos apartados |
| P31 | D | Honeypot lleno → `ok:false` sin cambios |
| P32 | D | `APARTAMENTO` o `PUNTO_ENCUENTRO` sin `apto_torre`, teléfono inválido o método desconocido → rechazado |
| P33 | D | 2 disponibles, `NUEVO` vigente por 2, se verifica el pago → `CONFIRMADO` |
| P34 | D | Segundo devuelto o segundo verificado ya reflejado → `ok:false`, una sola fila |
| P35 | D | Marcar `coccion` en un lote con `lote_id` → nada cambia |
| P36 | D | Pedido incompleto reintentado → mismo `pedido_id`, sin filas repetidas; otro pedido nuevo no reutiliza ese id |
| P37 | D | Precio solo en `Productos` → funciona; producto inactivo → rechazado |
| P38 | D | `VENTA` con pedido incompleto reintentada → mismo `pedido_id`, sin filas repetidas |
| P39 | D | `VENTA`, `MUESTRA`, `MERMA` o `AJUSTE` ya escritos sin `procesado_en` → `ok:true`, solo marca la fila |
| P40 | D | `VERIFICADO` o `DEVUELTO` escritos y `Pedidos` sin actualizar → sin fila nueva, se completa; cancelar con `VERIFICADO` sin devolver → rechazado |
| P41 | D | Pedido incompleto o sin `Items` → confirmar, verificado y entregar rechazan |
| P42 | D | Web incompleto: con `Items` y payload distinto → no agrega `Items` (`con_pasas` `"FALSE"` cuenta como falso); sin `Items` y cantidad 99 → rechazado |
| P43 | D | `datos` null, nombre o apto de espacios, clave `VR-` (aunque exista), `max_vasos_por_pedido` ausente y pide 50 → rechazados |
| P44 | D | Precio `"5.000"`, costo `" "` o `true`, volumen no numérico o infinito → rechazados; cocción escribe `negocio_id`; envasar lee `ml_por_vaso` de `Config` |
| P45 | D | Sin `inicio_sistema`, u `hora` con texto → rechazado |
| P46 | D | `AJUSTE` positivo va al envasado que vence primero (aun con saldo 0), nunca al no envasado; negativo FEFO; nota de espacios rechazada |
| P47 | D | `disponibilidad`: exactamente los 15 campos de §6; los cuatro casos de borde; `puntos_encuentro` como arreglo limpio |
| P48 | D | `ttl_reserva_min` de `Config`; `vida_util_horas` 72 → vence a las 48; `SIN_STOCK` no mueve stock; ninguna operación muta la entrada |
| P49 | D | `PUNTO_ENCUENTRO` con un punto de la lista → pedido creado; punto ajeno o lista vacía → rechazado |

**Existentes en `tests/dominio.test.js` (`P50–P61`, conservar intactas):**
- `P50–P53`: ya implementadas en `tests/dominio.test.js`; no modificar ni debilitar.
- `P54`: `verificado` sobre `ENTREGADO` mantiene `ENTREGADO`; recuperación sobre `CANCELADO` mantiene `CANCELADO` y avisa; total corrupto → rechazado.
- `P55`: `devuelto` con `Pagos.monto_cop` `"5.000"` → rechazado (sin fallback).
- `P56`: `lote_id` `" L-001 "` y `referencia_id` `" MEDIANO "` con espacios → validan, suman y descuentan igual.
- `P57`: `MERMA` con `vence_en` vacío queda tras los vencidos con fecha real y antes de los vigentes (sin `NaN`).
- `P58`: `AJUSTE` nota `true`, `apto_torre` `true`, `nota_cliente` `true`, `telefono` `true` → rechazados / `null`.
- `P59`: recuperación `entregar` con `faltan <= 0` y `entregado_en` previo → conserva `entregado_en`.
- `P60`: `verificado` se detiene si otro pedido apartado tiene Item corrupto (no promueve a `CONFIRMADO`).
- `P61`: `pedido_id` y `Pagos.estado` con espacios → apartan, no duplican Items/pago/devolución y bloquean `cancelar`.

**Nuevas en Prompt 2.5 y cierre de backend (`P62–P67`):**

| # | Tipo | Situación → resultado |
|---|---|---|
| P62 | D | `disponibilidad`: textos de `Config` y `producto_nombre` con espacios (`'   '` → `''`, `'  Arroz  '` → `'Arroz'`) |
| P63 | D | `idempotency_key` empezando por `-` (`'-123456789012345'`) → rechazada antes de buscar |
| P64 | D | Recuperación parcial de `entregar` (`faltan > 0`): rechazada si `estado_pago !== 'VERIFICADO'` o `estado_pedido === 'CANCELADO'`; si `estado_pedido === 'ENTREGADO'` sin `entregado_en` y pago `VERIFICADO`, valida `saldo vigente ≥ faltan` |
| P65 | D | Fila `ENTREGA` `MEDIANO` corrupta con `cantidad` positiva (`+2`) → detiene operación como stock inconsistente (no aplica `Math.abs`) |
| P66 | D | `ventaRapida` con `hora` vacía y `ahoraMs < inicio_sistema` → rechazada |
| P67 | D | `VENTA` sobre un pedido presencial `CANCELADO` → rechazada, sin cambios ni `procesado_en` |

### 10.2 Pruebas `[R]` — `tests/repo.test.js` y `tests/regresion_repo.test.js` (Node `vm`)
| # | Tipo | Situación → resultado |
|---|---|---|
| R1 | R | `repoPlanificarCambios_` `WEB` nuevo: paso 1 omite `estado_pedido` y `reservado_hasta` (conserva `estado_pago: 'PENDIENTE'`); paso 2 `Items`; paso 3a cierra `estado_pedido` y `reservado_hasta` |
| R2 | R | `repoPlanificarCambios_` `PRESENCIAL` nuevo: paso 1 omite `estado_pedido`, `reservado_hasta`, `estado_pago` y `entregado_en`; paso 2 `Items`/`Pagos`/`Movimientos`; paso 3a cierra `Pedidos`; paso 3b sella `Venta_rapida` (`procesado_en`) |
| R3 | R | Corte simulado tras paso 1 (`WEB` y `PRESENCIAL`): `cancelar` sí permite cancelar; `confirmar`, `verificado`, `entregar` y `devuelto` rechazan |
| R4 | R | Corte simulado tras paso 2 (`WEB` y `PRESENCIAL`): reintento completa con el mismo `pedido_id` sin duplicar filas |
| R5 | R | `repoInsertarLote_` usa un solo `setValues` por pestaña, no hace `getValues` dentro del bucle y lanza error si no hay bloque contiguo libre (sin fallback 1×1) |
| R6 | R | `repoFilaDePedido_('')` y `'   '` devuelven `-1`; `repoLeerPestana_` recorta claves y no oculta fila `Movimientos` `MEDIANO` sin `mov_id`; recorta `idempotency_key`, `mov_id`, `item_id`, `pago_id`, `negocio_id` |
| R7 | R | `crearPedido` lanza excepción saneada (nunca `ok:false` ni `err` interno) ante `!tryLock(10000)` y fallo de Sheets; `alEditar` no propaga, loguea, desmarca y avisa |
| R8 | R | `crearPedido` envía Telegram **fuera** del lock; alerta también al completar `WEB` incompleto con `alerta_enviada` vacía; usa fila saneada con `metodo_previsto` y `nota_cliente`; valida `JSON.parse(body).ok === true`; escribe `alerta_enviada` como `Date` verificando `pedido_id` sin pisar otras columnas; fallo de Telegram no cancela pedido |
| R9 | R | `alEditar` con `e.range` sin `getSheet` sale antes del lock; rango multicelda desmarca solo `_check` y escribe `'Edita una casilla a la vez.'` sin llamar `Dominio`; `pedido_id` vacío en `Pedidos` desmarca y no lee las 7 pestañas |
| R10 | R | `codeAlEditarVentaRapida_` revisa `procesado_en` antes que todo; si `hora` está vacía, persiste `hora` en segundos enteros + `flush()` antes de `Dominio.ventaRapida` sin pisar `hora` existente; `codeMermaLoteFechaDudosa_` corre tras `procesado_en` y clave existente |
| R11 | R | `openById` se invoca una sola vez por ejecución en `crearPedido`; `src/Code.gs` expone exactamente 4 funciones sin `_` (`doGet`, `obtenerDisponibilidad`, `crearPedido`, `alEditar`) |
| R12 | R | `VENTA` sobre presencial `CANCELADO` → desmarca, no sella `total_cop` ni `procesado_en`, mensaje con el motivo |

**Regresiones de `RepoSheets.gs` (`tests/regresion_repo.test.js`):**

| # | Tipo | Situación → resultado |
|---|---|---|
| G1 | R | Actualizar un pedido no reescribe las celdas de texto del cliente |
| G2 | R | Un hueco de una fila no bloquea una inserción de dos |
| G3 | R | Una `COMPRA` sin `mov_id` no se sobrescribe |

### 10.3 Pruebas `[H]` — Hoja `PRUEBAS` y despliegue real
Además de `P3`, `P8`, `P14`, `P16`, `P18` y `P22` de §10.1:

| # | Tipo | Situación → resultado |
|---|---|---|
| H1 | H | `Items` con filas de datos vacías (`2–200` o `2–500`), formato `@` en columnas ID, `telefono`, `idempotency_key`, `apto_torre`, `cliente_nombre`, `nota_cliente` y solo en las celdas de valor de `Config.whatsapp_contacto` y `Config.llave_pago`, `nombre_venta` real y `ml_por_vaso` del lote 1 |
| H2 | H | Flujo `WEB` feliz: `estado_pedido=NUEVO`, `estado_pago=PENDIENTE`, `reservado_hasta` en hora de Bogotá, Telegram con `metodo_previsto` y `nota_cliente`, `alerta_enviada` con fecha/hora real (no `TRUE`) |
| H3 | H | Ciclo `Pedidos` (`confirmar` → `verificado` → `entregar`) y error visible (`cancelar` sobre `ENTREGADO` se desmarca y deja mensaje) |
| H4 | H | Pegar `TRUE` en rango multicelda `A2:B3` de `Pedidos` → desmarca solo `_check` y avisa `'Edita una casilla a la vez.'`; casilla en fila sin `pedido_id` se desmarca rápido |
| H5 | H | `Lotes` (`coccion` + `envasar`) + `Venta_rapida` `VENTA` sin `hora` → `hora` en segundos enteros, `Pedidos` `ENTREGADO`/`VERIFICADO`, `Pagos`, `Movimientos`, `procesado_en` y `Resumen` sin doble conteo |
| H6 | H | Corte manual en `Pedidos` (fila presencial con `VR-<fila>-<hora_seg>`, `estado_pedido`/`estado_pago`/`entregado_en` vacíos): `cancelar_check` la cancela; o `listo_check` en `Venta_rapida` la completa sin duplicar |

### 10.4 Pruebas `[F]` — Frontend `src/index.html` y `tests/front.test.js` (**PENDIENTES: crear en Prompt 3, NO en Prompt 2.5**)
| # | Tipo | Situación → resultado |
|---|---|---|
| F1 | F | `generarClave(cripto)`: 16–64 chars `[A-Za-z0-9-]`, nunca empieza por `-` ni por `VR-`, usa `crypto.getRandomValues` |
| F2 | F | `numeroWhatsapp(texto)`: limpia espacios/guiones/paréntesis/`+`; 10 dígitos con `3` → `57...`; 12 con `57` → igual; otro → oculta botón |
| F3 | F | `validar(datos, disponibilidad)`: `trim` antes de medir; `cantidad > stock_disponible > 0` avisa y ofrece `"Pedir solo N"`; `APARTAMENTO`, `PUNTO_ENCUENTRO` y pasas inactivas |
| F4 | F | `armarPayload(datos, disponibilidad, clave)`: campos exactos de §5, sin total enviado por cliente |
| F5 | F | `calcularVence(reservadoHasta, ttlMin, referenciaMs)`: `reservado_hasta` nulo/inválido → `null` (nunca pagable); con `ttlMin > 0` usa `guardado_en + ttlMin × 60000` (mismo `guardado_en` al reintentar); sin `ttlMin` usa `reservado_hasta`; vencido si `ahora >= venceLocalMs` |
| F6 | F | `vistaRecibo(respuesta, metodo, ahoraMs, venceLocalMs)`: cada fila del recibo; reloj adelantado en primer envío y en reintento |
| F7 | F | Textos vacíos tras `.trim()` ocultan su bloque (`llave_pago`, `whatsapp_contacto`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta`, `producto_nombre`) |
| F8 | F | Clave se conserva tras fallo/timeout/excepción y cambia solo tras `ok:false` o `"Hacer otro pedido"`; intentos numerados ignoran respuestas tardías; caducidad 6 h pendiente / 48 h recibo; `localStorage` con respaldo en memoria |
| F9 | F | `"Cerrado"` o fallo de disponibilidad no reemplazan un recibo/pendiente visible; al llegar disponibilidad nueva sí redibuja el recibo; reevalúa vencimiento al volver a la pestaña |
| F10 | F | Hora formateada en `America/Bogota` (`es-CO`, `hour12: true`); Copiar llave con respaldo si falla `clipboard` |
| F11 | H/F | Desplegado en celular real (incógnito sin sesión Google): timeout/modo avión conserva clave, botón WhatsApp funciona y contraste legible al sol |

**Publicar** solo si todo pasa. Corte técnico: 30 de diciembre de 2026, 3:00 p. m.