# Contrato de datos y reglas: venta-v1 (v10)

## 1. Alcance
- Un producto: `MEDIANO`. `negocio_id` = `arroz-2026`.
- Una olla base; pasas como topping.
- Pago EFECTIVO o LLAVE, verificado a mano. **Sin fiado.**
- Sin preventa: sin stock, el pedido queda `EN_ESPERA`.
- Descuentos y reseñas quedan **fuera de v1**: el total es siempre `cantidad × precio_cop` (un descuento manual descuadraría `Pagos`).
- Por defecto: máximo 4 vasos, vida útil 48 h y reserva de 30 min; manda lo que diga §2. La reserva es el plazo para confirmar y pagar, no para recoger.
- Despliegue: Apps Script V8 (`src/appsscript.json`). En el editor web de Apps Script, `src/Dominio.js` se pega como `Dominio.gs`. Paleta, tipografía, textos fijos, galería y banderas de `src/index.html` obedecen exclusivamente a §6.1 (manteniendo la paleta crema/terracota existente, sin colores hex nuevos, ni fuentes ni CDNs externos).

## 2. Pestañas y columnas
- `Config`: clave, valor, descripcion
- `Productos`: producto_id, negocio_id, nombre, capacidad_oz, precio_cop, activo
- `Insumos`: insumo_id, negocio_id, nombre, unidad, costo_unitario_ref_cop, activo
- `Lotes`: coccion_check, envasar_check, lote_id, negocio_id, cocinado_en, vence_en, volumen_neto_ml, vasos_a_envasar, costo_total_lote_cop, nota, mensaje
- `Movimientos`: mov_id, negocio_id, creado_en, tipo, referencia_id, lote_id, pedido_id, cantidad, costo_cop, nota, req_id
- `Pedidos`: confirmar_check, verificado_check, entregar_check, cancelar_check, devuelto_check, pedido_id, cliente_nombre, resumen, total_calculado_cop, metodo_previsto, estado_pedido, estado_pago, mensaje, telefono, entrega_tipo, apto_torre, canal, creado_en, reservado_hasta, entregado_en, nota_cliente, alerta_enviada, idempotency_key, negocio_id, atendido_por
- `Items`: item_id, pedido_id, negocio_id, producto_id, cantidad, con_pasas, precio_unit_cop
- `Pagos`: pago_id, pedido_id, negocio_id, registrado_en, monto_cop, metodo_real, estado, referencia_manual
- `Venta_rapida`: listo_check, tipo, cantidad, cantidad_con_pasas, medio_pago, total_cop, hora, atendido_por, nota, procesado_en, mensaje, req_id

`Resumen`, `Costo_beneficio` y `Leeme` no se tocan.

- **Nota operativa sobre `Resumen`:** sus fórmulas usan `Venta_rapida!$J$2:$J$1000=""` y `$A$2:$A$1000=TRUE`. Si una fila `VENTA` falla a mitad de camino (ya escribió `Pagos`/`Movimientos` pero `procesado_en` sigue vacío y `listo_check` quedó `TRUE`), `Resumen` doble-cuenta caja y vasos hasta que la fila se reintente y selle.
- `Config`: las del archivo más `inicio_sistema` (fecha y hora en que empieza a operar `alEditar`), `nombre_venta` y `puntos_encuentro`. Al leer `Config`, `whatsapp_contacto`, `llave_pago`, `titular_llave`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta` y `puntos_encuentro` se normalizan siempre a string recortado (tolerando si Sheets guardó `whatsapp_contacto` como número).
- `puntos_encuentro`: texto separado por `|`. Se recorta cada punto y se descartan los vacíos, repetidos o de más de 30 caracteres. Admite la entrada reservada exacta `Otro lugar`: en la UI se muestra como `"Otro lugar (solo dentro del conjunto)"`, se guarda en `apto_torre` como `Otro lugar` y el detalle escrito por el cliente viaja en `nota_cliente` como segmento `Otro lugar: <texto>` (§6.1). El nombre del conjunto no se escribe en el código público; si se quiere mostrar, va en `Config`. Si `Otro lugar` falta en `puntos_encuentro`, el cliente no la inyecta (degradación limpia). **Excepción explícita para recogida:** la constante editable `RECOGER_DIRECCION` (`'Torre 8, apto 105'`) vive al inicio de `logica` en `src/index.html` (§6.1) para mostrarse en la tarjeta `"Recoger en mi apartamento"`; al ser `ANYONE_ANONYMOUS`, si el enlace circula fuera del conjunto debe vaciarse o moverse a `Config`.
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
- `src/Telegram.gs`: texto plano sin `parse_mode`, `try/catch`, `muteHttpExceptions`, todo termina en `_`. Valida HTTP 200–299 **y** `JSON.parse(body).ok === true`. Construye el texto desde la fila saneada, nunca desde `datos` crudos. Formatea únicamente la línea `Total` con `telegramCOP_(v)` (valida `typeof v === 'number' && isFinite(v)`, redondea y separa miles manualmente con `'.'` anteponiendo `'$'`, sin `toLocaleString`; para cualquier otro valor usa `telegramTxt_(v)`). Un fallo nunca cancela un pedido ni lanza excepción.
- `src/Code.gs`: únicas funciones públicas `doGet`, `obtenerDisponibilidad`, `crearPedido`, `alEditar` y `adminEjecutar`. Todo lo demás termina en `_`.
- Panel (§11): `src/Admin.gs` y `src/admin.html`.
- `src/index.html`: un solo archivo para `HtmlService`, sin React/Next/CDNs/npm, con exactamente 2 etiquetas `<script>` (`id="logica"` pura + script del DOM).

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
7. Un solo pedido activo con `canal` `WEB` (`NUEVO` vigente o `EN_ESPERA`) por teléfono. Uno `CONFIRMADO` no bloquea. Mensaje de rechazo usando el `ttl_reserva_min` válido de `Config` (respaldo `30`): `"Ya tienes un pedido pendiente con este celular. Si había vasos, se apartan " + ttl + " min; si no, sigue en espera. Escríbenos por WhatsApp para sumar más o cambiarlo."` (No revela si el pedido previo es `NUEVO` o `EN_ESPERA`.)

Resultado:
- Con stock: `NUEVO`, `reservado_hasta` = ahora + `ttl_reserva_min`. Sin stock: `EN_ESPERA`, `reservado_hasta` vacío.
- `Items`: una fila por variante. `resumen`: `"2 MEDIANO (sin pasas)"`, `"2 MEDIANO (1 con pasas)"`, `"2 MEDIANO (2 con pasas)"`.
- El total lo calcula el servidor: `cantidad × precio_cop`, sin recargo por pasas ni impuestos.
- Texto de usuario que empiece por `=`, `+`, `-`, `@`, tabulador o retorno se guarda con `'` delante.

Alerta por Telegram:
- Se envía **fuera** del bloqueo (§8) si se insertó un pedido nuevo **o** si se completó un pedido `WEB` incompleto cuya celda `alerta_enviada` estaba vacía. No se reenvía en recibos de pedidos ya completos.
- Texto plano tomado de la fila saneada: `pedido_id`, `estado_pedido`, `resumen`, `cliente_nombre`, `telefono`, `entrega_tipo`, `apto_torre`, `metodo_previsto`, `nota_cliente` (si no está vacía; puede contener los segmentos `Otro lugar: …` y `Hora de entrega: …` separados por `' | '`) y `total_calculado_cop` formateado en COP (`Total: $10.000`, sin afectar ninguna otra línea).

## 6. Otras funciones públicas y manifiesto
- `src/appsscript.json`: `timeZone: "America/Bogota"`, `dependencies: {}`, `exceptionLogging: "STACKDRIVER"`, `runtimeVersion: "V8"`, `webapp: { executeAs: "USER_DEPLOYING", access: "ANYONE_ANONYMOUS" }`.
- `doGet(e)`: con `e.parameter.vista === 'admin'` sirve `admin.html` (sin datos); en cualquier otro caso, `index.html`. Ambas con `addMetaTag('viewport', 'width=device-width, initial-scale=1')`.
- `obtenerDisponibilidad()`: devuelve únicamente `acepta_pedidos`, `pasas_activas`, `stock_disponible`, `precio_cop`, `max_vasos_por_pedido`, `ttl_reserva_min`, `proxima_tanda_texto`, `whatsapp_contacto`, `llave_pago`, `titular_llave`, `msg_aviso_datos`, `nombre_venta`, `puntos_encuentro` (arreglo), `producto_nombre`, `capacidad_oz`.
- El dominio expone `Dominio.disponibilidad(estado, ahoraMs)` devolviendo exactamente esos 15 campos. Textos ausentes o de solo espacios (`trim`): `''` (incluye `producto_nombre`).
  - Producto inexistente o inactivo: `producto_nombre` `''`, `capacidad_oz` `null`, `precio_cop` `0`, `acepta_pedidos` falso, `stock_disponible` `0`.
  - Precio inválido con producto activo: igual, pero conserva `producto_nombre` y `capacidad_oz`. Capacidad vacía o inválida: `null`, sin cerrar.
  - Stock inconsistente: `acepta_pedidos` falso y `stock_disponible` `0`; el precio sigue siendo el real.
  - Solo `config.acepta_pedidos` falso: `stock_disponible` es el real.

### 6.1 Contrato de interfaz web (`src/index.html` — v9)
- **Constantes configurables (al inicio de `logica`, exportadas en `Interfaz`):**
  - `FLAGS_DEFECTO = { puntoEncuentro: false, hora: false }`.
  - `RECOGER_DIRECCION = 'Torre 8, apto 105'` (app `ANYONE_ANONYMOUS`; si el enlace circula fuera del conjunto, vaciarla o moverla a `Config`).
  - `FOTOS_PRODUCTO = []` (hasta 3 objetos `{ src, alt }`; objetivo 720–800 px de ancho, WebP calidad ~70, ≤ 45–50 KB antes de pasar a Base64).
- **Resolución de `flags`:** las funciones puras que aceptan `flags` opcional completan cada clave booleana faltante desde `FLAGS_DEFECTO` (`{ puntoEncuentro: flags && typeof flags.puntoEncuentro === 'boolean' ? flags.puntoEncuentro : FLAGS_DEFECTO.puntoEncuentro, hora: flags && typeof flags.hora === 'boolean' ? flags.hora : FLAGS_DEFECTO.hora }`), de modo que un objeto parcial como `{ hora: true }` nunca convierta la otra clave en `undefined`.
- **Diseño visual, tipografía y accesibilidad (celular primero, adultos mayores):**
  - Paleta crema/terracota existente (reusar tokens CSS actuales; no inventar colores hex nuevos; se admiten tintes/sombras `rgba(...)` derivados de los tonos existentes).
  - Tipografía del sistema (0 ms, sin `<link>`): títulos (`h1`, `h2` de pasos/recibo) en `Georgia, 'Palatino Linotype', Cambria, serif`; cuerpo, controles, etiquetas y precios en `system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`; `font-variant-numeric: tabular-nums` en contadores, totales, precio unitario y reloj.
  - Inputs `>= 16 px` (evita zoom automático en iOS Safari), áreas táctiles `>= 44–48 px`, tarjeta principal con contraste/elevación limpia, tarjeta radio seleccionada con relleno cálido y borde evidente, botón `−` deshabilitado claramente legible, sin scroll horizontal en 320–430 px.
  - Textos vacíos tras `.trim()` ocultan su bloque (`llave_pago`, `whatsapp_contacto`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta`, `producto_nombre`).
- **Galería adaptativa de fotos (`#galeria-producto`, arriba del encabezado, sin texto encima):**
  - Funciones puras en `logica` (exportadas en `Interfaz`):
    - `esFotoDataValida(src)`: verifica `typeof src === 'string'`, coincidencia exacta con `/^data:image\/(webp|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/` (sin espacios ni saltos) y que la porción Base64 (tras `base64,`) cumpla `b64.length >= 4 && b64.length % 4 === 0`.
    - `filtrarFotosProducto(lista)`: si no es arreglo devuelve `[]`; retorna un arreglo nuevo con máximo 3 entradas `{ src, alt }` cuyo `src` pase `esFotoDataValida(src)`. Si `alt` no es string o queda vacío tras `.trim()`, usa `'Foto del arroz con leche'`. Nunca muta `lista` ni sus elementos.
    - `vistaFotos(lista)`: usa `filtrarFotosProducto(lista)` y devuelve `{ modo: 'OCULTA'|'HERO'|'CARRUSEL', fotos, total }` (`0` → `OCULTA`, `1` → `HERO`, `2–3` → `CARRUSEL`).
  - `OCULTA` (0 fotos válidas): `hidden`, sin hueco vacío.
  - `HERO` (1 foto válida): ancho completo (`width: 100%; aspect-ratio: 16 / 10; max-height: 200px; object-fit: cover;`, bordes redondeados superiores), sin flechas, puntos ni contador.
  - `CARRUSEL` (2–3 fotos válidas): pista manual con CSS Scroll Snap (`overflow-x: auto; scroll-snap-type: x mandatory; scrollbar-width: none`); cada slide/imagen `flex: 0 0 100%; scroll-snap-align: start; width: 100%; aspect-ratio: 16 / 10; max-height: 200px; object-fit: cover;`, puntos indicadores, contador `1 / N` y botones visibles `‹` / `›` (`type="button"`, `aria-label` claros como `"Foto anterior"` / `"Foto siguiente"`, `>= 40×40 px`, navegación con `scrollTo`, sin autoplay ni `setInterval`/`setTimeout`). Nodos creados con `document.createElement('img')` (`loading="eager"` en la 1.ª, `lazy` en 2.ª y 3.ª).
- **Encabezado compacto (arriba del pliegue):**
  - Elimina la línea redundante `"Arroz con leche mediano · 12 oz"`.
  - Muestra `nombre_venta` en `h1` (si viene vacío tras `.trim()`, oculta el `h1` sin usar texto fijo; F7).
  - Subtítulo de producto: muestra `Vaso de {capacidad_oz} oz` (se oculta por completo sin dejar huecos si `producto_nombre` está vacío tras `.trim()` o `capacidad_oz` es `null`; F7).
  - Precio destacado: `{precioCOP} c/u` (`tabular-nums`, siempre leído de `obtenerDisponibilidad()`, nunca fijo; oculto si `precio_cop <= 0`).
  - Micro-invitación de una línea: `"Ordena aquí en menos de 1 minuto."`.
- **`idempotency_key`:** generada con `crypto.getRandomValues` (nunca `Math.random`), 16–64 caracteres `[A-Za-z0-9-]`, **sin empezar por `-` ni por `VR-`**. Se crea al enviar si no existe.
- **Persistencia (`localStorage` en `try/catch` con copia en memoria) y `nombreSesion`:**
  - Antes de llamar a `crearPedido`, guardar envío pendiente con `guardado_en` = hora del **primer** envío de esa clave (reintentar no la cambia) y bloquear el formulario.
  - `ok:true`: guardar solo `pedido_id`, `estado_pedido`, `total_calculado_cop`, `reservado_hasta`, `resumen`, `metodo_previsto`, `guardado_en` y `vence_local` (**exactamente 8 campos**, sin `cliente_nombre`, sin teléfono, sin apartamento, sin lugar ni hora); borrar el pendiente.
  - `cliente_nombre` para WhatsApp vive **únicamente en memoria** de la sesión actual (variable del script del DOM): se captura como `nombreIntento` al iniciar el envío, se promueve a `nombreSesion` cuando llega `ok:true` del intento vigente y se limpia (`''`) en `borrarRecibo()`. Si se recarga la página, `nombreSesion` es `''` y `wa.me` sale limpio sin nombre (nunca `"soy "`).
  - `ok:false` del intento vigente: borrar pendiente y clave, desbloquear y mostrar mensaje con formulario intacto.
  - Fallo/excepción/timeout: **conservar** pendiente y clave; mostrar reintentar.
  - Numerar los intentos: ignorar fallos y `ok:false` de intentos anteriores.
  - Al abrir: descartar pendiente > 6 h y recibo > 48 h. Con recibo, mostrar `"Guardado: el estado puede haber cambiado"`.
- **`vence_local` (`calcularVence(reservadoHasta, ttlMin, referenciaMs)`):** si `reservado_hasta` es nulo o inválido → `null` (nunca pagable). Si `ttl_reserva_min > 0` → `guardado_en + ttl_reserva_min × 60000`; si no → `reservado_hasta`. Vencido si `ahora >= vence_local`. La hora mostrada (`Intl.DateTimeFormat('es-CO', { timeZone: 'America/Bogota', hour: 'numeric', minute: '2-digit', hour12: true })`) es ese mismo `vence_local`.
- **Resumen humano (`formatearResumenCliente(resumen)`):** función pura exportada en `Interfaz`. Si `typeof resumen !== 'string'` → `''`. Recorta; si empieza por `/^(\d+)\s+MEDIANO\b/i`, reemplaza ese prefijo por `'1 vaso'` (si `Number(n) === 1`) o `'{n} vasos'` (en otro caso), conservando intacto el resto (`(sin pasas)`, `(1 con pasas)`, etc.); cualquier otro string se devuelve recortado sin cambios. No muta `recibo.resumen` guardado en `localStorage` ni el servidor; se usa solo al renderizar el recibo y en `textoWhatsapp`.
- **Formulario en 4 pasos numerados (menos texto fijo, placeholders claros):**
  - **Paso 1 (`1. ¿Cuántos vasos quieres?`):** filas horizontales compactas (etiqueta a la izquierda, `−  N  +` a la derecha). `Vasos` más grande; **`De esos, ¿con pasas?`** ligeramente subordinada debajo. `#ayuda-pasas` combina la línea viva `textoPasas(cantidad, pasas)` (`"Tu vaso va sin pasas."`, `"Tus N vasos van sin pasas."`, `"Tu vaso lleva pasas."`, `"Tus N vasos llevan pasas."`, `"P vaso lleva / P vasos llevan pasas y S va / S van sin pasas."`) con la línea fija `"Las pasas son gratis y van dentro de los mismos vasos."`.
  - **Paso 2 (`2. ¿Dónde te lo entregamos?`):** con `FLAGS_DEFECTO.puntoEncuentro === false`, mostrar solo 2 tarjetas radio grandes: **`Recoger en mi apartamento`** (subtítulo `RECOGER_DIRECCION`, omitido si está vacía) y **`En tu apartamento`** (subtítulo `"Te lo llevamos a tu puerta."`, muestra caja **`Torre y número de apartamento`**, placeholder `"Ej.: Torre 2, apto 405"`). La 3.ª tarjeta `Punto de encuentro` (`#puntos`, `#lugar-otro`) permanece oculta mientras `flags.puntoEncuentro === false`.
  - **Paso 3 (`3. Tus datos`):** `Tu nombre` (placeholder `"Ej.: Carmen López"`) y `Tu celular` (`type="tel"`, `inputmode="tel"`, sin `maxlength`, sin reescribir valor, placeholder `"Ej.: 300 123 4567"`, sin párrafo fijo largo; los errores aparecen vía `diagnosticarTelefono` / `vistaTelefono` / `aria-live="polite"`).
  - **Paso 4 (`4. ¿Cómo vas a pagar?`):** tarjetas radio grandes (`Transferencia con llave` / `Efectivo`), `Nota (opcional)` (placeholder `"Ej.: sin canela o dejar en portería"`; sin párrafo largo cuando ambas banderas están apagadas, mostrando contador solo si la nota alcanza `>= 160` caracteres o si alguna bandera está activa), fila de cierre `Total a pagar` | `{totalCOP}`, microtexto corto de reserva solo si hay stock suficiente para reservar (`"Tu vaso se aparta {ttl} min mientras confirmas o pagas."` si `cantidad === 1` o `"Tus vasos se apartan {ttl} min mientras confirmas o pagas."` si `cantidad > 1`), botón principal (`Enviar pedido` / `Anotarme en lista de espera`) y aviso `msg_aviso_datos` discreto **debajo** del botón (oculto si viene vacío; F7).
- **Stock insuficiente (`cantidad > stock_disponible > 0`):** avisa que todo el pedido quedaría en espera y ofrece `"Pedir solo N"`: `stock === 1` → `"Queda 1 vaso disponible. Si pides X, TODO el pedido quedaría en lista de espera."`; `stock >= 2` → `"Quedan N vasos disponibles. Si pides X, TODO el pedido quedaría en lista de espera."`.
- **Recibo / pantalla de pago:**
  - Encabezado sin `"MEDIANO"`: `Pedido {pedido_id}` · `{formatearResumenCliente(resumen)}` · `{totalCOP}`.
  - `NUEVO_LLAVE` (vigente y con `llave_pago` no vacía) como checklist de 2 pasos:
    - **Paso 1 — Transfiere {totalCOP}** (plazo visible: `Antes de las {hora límite}`): llave grande y seleccionable + titular (si hay) + botón grande **`Copiar llave`** (con respaldo si falla `clipboard`).
    - **Paso 2 — Envía la foto del comprobante** (bloque destacado): `"Tómale pantallazo o foto a la transferencia y envíala por WhatsApp para confirmar tu pedido."` + botón principal sólido **`Enviar comprobante por WhatsApp`**.
    - Nota pequeña de resguardo abajo: `"¿Ya pagaste? No transfieras otra vez. Este plazo es solo para pagar; la entrega la coordinamos por WhatsApp."`
  - `NUEVO_LLAVE` con `llave_pago` vacía (F7): omite Paso 1 de llave; mantiene el bloque de comprobante/WhatsApp y la misma nota pequeña de resguardo una sola vez.
  - `NUEVO_EFECTIVO`: sin pasos de comprobante; `"Paga en efectivo al recibir. Escríbenos por WhatsApp para confirmar tu entrega."` + botón **`Confirmar por WhatsApp`**.
  - `NUEVO` con `reservado_hasta` nulo/inválido nunca es pagable. `CONFIRMADO`, `EN_ESPERA` y `NUEVO_VENCIDO` conservan su lógica de seguridad y muestran resumen en `vasos` y copy corto/claro.
  - `#recibo-entrega` (`avisoEntregaRecibo(tipo)`, sin modificar `mensajesRecibo` ni los 8 campos, y sin eco de la hora):
    - `NUEVO_LLAVE` → `''` (el aviso `"¿Ya pagaste? No transfieras otra vez. Este plazo es solo para pagar; la entrega la coordinamos por WhatsApp."` vive una sola vez en la nota de resguardo).
    - `NUEVO_EFECTIVO` → `"Ese plazo es solo para confirmar. La entrega la coordinamos por WhatsApp."`
    - `CONFIRMADO` → `"La entrega la coordinamos por WhatsApp."`
    - `EN_ESPERA` → `"Cuando haya vasos te contactamos por WhatsApp para acordar la entrega."`
    - `CANCELADO`, `ENTREGADO`, `NUEVO_VENCIDO`, `DESCONOCIDO` → `''`.
  - Botón secundario **`Hacer otro pedido`** con estilo discreto (contorno/enlace de menor peso visual) para no competir con WhatsApp; `borrarRecibo()` limpia también `nombreSesion = ''`.
  - Un estado `"cerrado"` o un fallo al consultar disponibilidad nunca reemplazan un recibo/pendiente visible; al llegar disponibilidad nueva, redibuja también el recibo visible. Reevaluar vencimiento al volver a la pestaña.
- **WhatsApp (`textoWhatsapp(recibo, nombre)`):**
  - Limpieza de número (`numeroWhatsapp`): quitar espacios, guiones, paréntesis y `+`; 10 dígitos con `3` → anteponer `57`; 12 con `57` → igual; otro formato → ocultar botón.
  - 2.º parámetro opcional `nombre` (solo en memoria): si es string, `trim`, colapsar `\s+` a `' '`, máx. 60 chars. Saludo: `Hola, soy {Nombre} 👋` si hay texto; `Hola 👋` en otro caso.
  - Emojis simples (un solo codepoint, sin ZWJ): `👋`, `📸`, `🙏`, `🙌`, `✅`. Usa `formatearResumenCliente(recibo.resumen)` y COP manual con `$` y `.` (sin `toLocaleString`).
  - Un `recibo` con `estado_pedido === 'NUEVO'` cuyo plazo venció o cuyo `reservado_hasta` es nulo/inválido usa la plantilla `NUEVO_VENCIDO` (nunca pide comprobante).
  - Plantillas exactas:
    - `NUEVO_LLAVE`: `{Saludo}\nAcabo de hacer el pedido {pedido_id} ({resumen_vasos} · {total}).\nAquí te envío la foto del comprobante de pago 📸🙏`
    - `NUEVO_EFECTIVO`: `{Saludo}\nHice el pedido {pedido_id} ({resumen_vasos} · {total} · pago en efectivo).\nQuedo atento para coordinar la entrega 🙌`
    - `CONFIRMADO`: `{Saludo}\nMi pedido {pedido_id} ({resumen_vasos} · {total}) ya está confirmado ✅\nQuedo atento para coordinar la entrega 🙌`
    - `EN_ESPERA`: `{Saludo}\nQuedé en lista de espera con el pedido {pedido_id} ({resumen_vasos}).\nQuedo atento por si se libera stock 🙌`
    - `NUEVO_VENCIDO`: `{Saludo}\nHice el pedido {pedido_id} ({resumen_vasos}), pero el plazo de reserva venció.\n¿Todavía hay vasos disponibles antes de pagar?`
    - `CERRADO` (`recibo` null/undefined): `{Saludo}\nQuiero saber cuándo habrá arroz con leche.` (`TEXTOS.waCerrado` se mantiene compatible para `F15`; el DOM de `#cerrado` llama `textoWhatsapp(null, nombreSesion)`.)
  - **Nunca** incluye teléfono, `apto_torre`, `lugar_otro`, hora ni `nota_cliente`.
- **Banderas (`FLAGS_DEFECTO`) y ramas dormidas (`extras`, `Otro lugar`, `HORAS`):**
  - Las funciones puras afectadas (`horaVisible`, `lugarActivo`, `componerNota`, `validar`, `validarExtras`, `validarTodo`, `vistaExtras`, `vistaFormulario`, etc.) aceptan un parámetro **opcional** `flags` resuelto contra `FLAGS_DEFECTO = { puntoEncuentro: false, hora: false }`.
  - Con `flagsEfectivos.puntoEncuentro === false`: `lugarActivo` devuelve `false`; `validar` no permite enviar `PUNTO_ENCUENTRO` como punto activo y el helper/DOM lo normaliza de forma segura a `'RECOGER'`.
  - Con `flagsEfectivos.hora === false`: `horaVisible` retorna `false` (`if (flagsEfectivos.hora === false) return false;` antes del cuerpo original, preservando el fragmento único de `ROTURA 9`).
  - `componerNota` evalúa `lugarActivo` y `horaVisible` **de forma independiente** (para que reactivar una sola bandera no borre la otra). Solo cuando **ambas** banderas efectivas están en `false` devuelve directamente `nota_cliente.trim()` (**sin truncar**, preservando el error de 201 caracteres y el `200` de `ROTURA 8`).
  - **`datos` y `extras`:** `datos` conserva exactamente sus 9 claves; `extras` (`{ lugar_otro: '', hora_opcion: '', hora_otra: '' }`) con `extrasIniciales()` y `conExtra(extras, campo, valor)`. `armarPayload(datos, disp, clave, extras)` recibe `extras` opcional y devuelve siempre exactamente 10 campos.
  - **Otro lugar (`PUNTO_OTRO = 'Otro lugar'`, cuando `flagsEfectivos.puntoEncuentro === true`):** nunca se inyecta desde el cliente; solo aparece si `disponibilidad.puntos_encuentro` contiene exactamente `Otro lugar`. Se muestra con `etiquetaPunto(v)` (`"Otro lugar (solo dentro del conjunto)"`), `value="Otro lugar"`, caja `#lugar-otro` (`"¿Cuál lugar?"`, `"Solo dentro del conjunto."`, 1 a 40 chars).
  - **Hora aproximada (`HORAS`, `HORA_OTRA = '__OTRA__'`, cuando `flagsEfectivos.hora === true`):** `"Sin preferencia (coordinamos contigo)"`, `"Mañana (8 a. m. a 12 m.)"`, `"Mediodía (12 m. a 2 p. m.)"`, `"Tarde (2 a 6 p. m.)"`, `"Noche (6 a 8 p. m.)"` y `"Otra hora (escríbela)"` (1 a 20 chars). Solo visible con stock suficiente (`CON_STOCK` y `cantidad <= stock_disponible`).
  - **Nota compuesta (`componerNota`) y presupuesto dinámico (`validarExtras` / `validarTodo`):** `limpiarLibre` colapsa `\s+` a `' '`, reemplaza `'|'` por `'/'` y recorta. Partes unidas por `' | '`: `Otro lugar: <texto>`, `Hora de entrega: <valor>`, `<nota_cliente>`. Sin lugar ni hora devuelve `nota_cliente.trim()` (error `"La nota puede tener hasta 200 caracteres."`). Presupuesto disponible: `max(0, 200 - (base.length + (base ? 3 : 0)))`; con lugar u hora, error `"Con el lugar y la hora, tu nota puede tener hasta N caracteres."`. Campos ocultos no se validan. El servidor sigue blindando fórmulas (`_blindarTexto`).
  - **Limitación aceptada (pendiente):** durante un envío pendiente (incluso sin recargar), el textarea de nota muestra la nota compuesta enviada. Si se recarga con un pendiente y luego el servidor lo rechaza, lugar y hora permanecen dentro del textarea de nota (`datosDesdePayload` no los separa).
- **Celular (`diagnosticarTelefono` / `vistaTelefono`):** `type="tel"`, `inputmode="tel"`, sin `maxlength` y sin reescribir el valor al escribir. `OK` delega en `normalizarTelefono(texto) !== null` (coherencia con el servidor). Estados: `VACIO`, `CORTO`, `LARGO`, `PREFIJO`, `EXTRANJERO`, `CARACTERES`, `OK`. `CORTO` solo se muestra tras salir del campo (`blur`, `telefonoTocado`) o al enviar; errores concluyentes se muestran al escribir (`aria-live="polite"`). En `VACIO`, `vistaTelefono` devuelve `''` y `validar` devuelve `"Escribe tu celular de 10 dígitos (empieza por 3)."`. `digitos` en `EXTRANJERO` y `CARACTERES` cuenta los dígitos escritos. Nota conocida: `"+"` o `"+5"` al empezar a teclear `"+57"` pueden mostrar brevemente el aviso de número extranjero.
- **Estado `CERRADO` (`vistaCerrado`):** sin polling ni `setInterval`. Mantiene título `"Por ahora no estamos recibiendo pedidos"`, muestra `"Próxima tanda: {proxima_tanda_texto}"` solo si hay texto, ayuda `"Vuelve a abrir esta página o toca \"Revisar de nuevo\"."`, botón `"Revisar de nuevo"` (`"Revisando…"` deshabilitado mientras `cargando`, reutiliza `pedirDisponibilidad`) y `"Última revisión: {hora}"`. Tres estados de `whatsapp_contacto`: `VALIDO` (invitación `"¿Dudas o quieres saber cuándo hay más? Escríbenos."` + botón con `textoWhatsapp(null, nombreSesion)`; `TEXTOS.waCerrado` compatible para `F15`), `INVALIDO` (`"Búscanos para confirmar"`, sin invitación), `OCULTO` (nada). Sin precio, sin botón de envío y sin promesa de lista de espera.
- **Invariantes técnicos:** en `logica` no pueden aparecer `window`, `document`, `google`, `localStorage`, `navigator`, `setTimeout`, `setInterval`, `Date.now`, `new Date()` sin argumentos, backticks ni `Math.random`. Toda línea con `localStorage` permanece en `try/catch`. Sin `innerHTML`, sin CSS `url(` y sin `<link>`. Las únicas etiquetas `<img>` permitidas son las creadas dinámicamente desde `FOTOS_PRODUCTO` (máx. 3), únicamente cuando `src` pase `esFotoDataValida(src)` (cero `<img>` fijas con URL externa). Única URL externa: `https://wa.me/`. Toda función nueva en `logica` es pura y se exporta en `Interfaz`. Las 2 llamadas existentes a `google.script.run` no se amplían.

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
Nombre, teléfono y apartamento se borran el 15 de enero de 2027, también en las copias. En el navegador del cliente, un envío pendiente se descarta a las 6 h y un recibo sin datos personales (exactamente 8 campos, sin `cliente_nombre`) a las 48 h. `cliente_nombre` vive únicamente en memoria volátil de la sesión activa para el saludo prellenado de `wa.me` (se pierde al recargar y se limpia en `borrarRecibo()`).

## 10. Pruebas de aceptación
`[D]`: `node --test tests/dominio.test.js`. `[R]`: `node --test tests/repo.test.js` y `tests/regresion_repo.test.js` (Node `vm`, sin `npm`). `[H]`: hoja `PRUEBAS` o desplegado. `[F]`: `node --test tests/front.test.js`, `tests/telegram_texto.test.js` y `tests/puente_front_dominio.test.js` (Node `vm`, sin `npm`).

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
| P11 | D | Segundo pedido activo, mismo teléfono → rechazado con el mensaje exacto de §5 usando `ttl_reserva_min` (respaldo `30`) |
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
| R11 | R | `openById` se invoca una sola vez por ejecución en `crearPedido`; `src/Code.gs` expone exactamente 5 funciones sin `_` (`doGet`, `obtenerDisponibilidad`, `crearPedido`, `alEditar`, `adminEjecutar`); `Admin.gs` no expone ninguna |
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

### 10.4 Pruebas `[F]`, Telegram y puente — `tests/front.test.js`, `tests/telegram_texto.test.js` y `tests/puente_front_dominio.test.js`
| # | Tipo | Situación → resultado |
|---|---|---|
| F1 | F | `generarClave(cripto)`: 16–64 chars `[A-Za-z0-9-]`, nunca empieza por `-` ni por `VR-`, usa `crypto.getRandomValues` |
| F2 | F | `numeroWhatsapp(texto)`: limpia espacios/guiones/paréntesis/`+`; 10 dígitos con `3` → `57...`; 12 con `57` → igual; otro → oculta botón |
| F3 | F | `validar(datos, disponibilidad)`: `trim` antes de medir; `cantidad > stock_disponible > 0` avisa (`"Queda 1 vaso disponible…"` para stock `1`) y ofrece `"Pedir solo N"`; `APARTAMENTO`, `PUNTO_ENCUENTRO` (con `{ puntoEncuentro: true }`) y pasas inactivas |
| F4 | F | `armarPayload(datos, disponibilidad, clave)`: campos exactos de §5, sin total enviado por cliente |
| F5 | F | `calcularVence(reservadoHasta, ttlMin, referenciaMs)`: `reservado_hasta` nulo/inválido → `null` (nunca pagable); con `ttlMin > 0` usa `guardado_en + ttlMin × 60000` (mismo `guardado_en` al reintentar); sin `ttlMin` usa `reservado_hasta`; vencido si `ahora >= venceLocalMs` |
| F6 | F | `vistaRecibo(respuesta, metodo, ahoraMs, venceLocalMs)`: cada fila del recibo; reloj adelantado en primer envío y en reintento |
| F7 | F | Textos vacíos tras `.trim()` ocultan su bloque (`llave_pago`, `whatsapp_contacto`, `proxima_tanda_texto`, `msg_aviso_datos`, `nombre_venta`, `producto_nombre`) |
| F8 | F | Clave se conserva tras fallo/timeout/excepción y cambia solo tras `ok:false` o `"Hacer otro pedido"`; intentos numerados ignoran respuestas tardías; caducidad 6 h pendiente / 48 h recibo; `localStorage` con respaldo en memoria. Prueba adicional F8 verifica que las funciones puras nuevas (`formatearResumenCliente`, `esFotoDataValida`, `filtrarFotosProducto`, `vistaFotos`, `textoWhatsapp` y auxiliares) no mutan sus argumentos |
| F9 | F | `"Cerrado"` o fallo de disponibilidad no reemplazan un recibo/pendiente visible; al llegar disponibilidad nueva sí redibuja el recibo; reevalúa vencimiento al volver a la pestaña |
| F10 | F | Hora formateada en `America/Bogota` (`es-CO`, `hour12: true`); Copiar llave con respaldo si falla `clipboard` |
| F11 | H/F | Desplegado en celular real (incógnito sin sesión Google): timeout/modo avión conserva clave, botón WhatsApp funciona y contraste legible al sol |
| F12 | F | `textoPasas`: 8 combinaciones (todos los singulares y plurales) vía `vistaFormulario.textoPasas` |
| F13 | F | Aviso de stock: `1` → `"Queda 1 vaso disponible…"`, `2` y `5` → `"Quedan …"` |
| F14 | F | `diagnosticarTelefono` (tabla exacta + invariante `(estado==='OK') === (normalizarTelefono(x) !== null)` para ≥15 entradas), `vistaTelefono` (`CORTO` según `tocado`, `VACIO` → `''`), mensajes de `validar` (incluido `VACIO`) y prueba estática del campo celular (sin `maxlength`, `aria-live="polite"`) |
| F15 | F | `vistaCerrado`: 3 estados de `whatsapp_contacto` (`OCULTO`, `INVALIDO`, `VALIDO`), tanda vacía vs con texto, ausencia de `'$'`, `'Enviar'` y `"lista de espera"`; `TEXTOS.waCerrado` compatible y DOM de `#cerrado` usando `textoWhatsapp(null, nombreSesion)` |
| F16 | F | `datos` conserva exactamente 9 claves; `componerNota` con `{ puntoEncuentro: true, hora: true }` (8 combinaciones, limpieza de espacios/saltos/`|`, `'=1+1'` sola, prefijo fijo cuando hay lugar u hora) |
| F17 | F | Presupuesto dinámico de nota con `{ puntoEncuentro: true, hora: true }` (`lugar` 40 + `hora` otra 20 + `nota` = disponible → largo 200; `+1` → error con `N`), `presupuestoNota` nunca `< 0`, sin extras 200 válido / 201 inválido y `validarExtras` |
| F18 | F | Visibilidad con `{ puntoEncuentro: true, hora: true }`: `horaVisible` falso en `EN_ESPERA`/`SIN_STOCK`, `mostrarLugarOtro` solo con `Otro lugar` presente en `puntos_encuentro`, `puntos_encuentro` vacío, `vistaExtras` todo falso con pendiente y prueba estática del DOM |
| F19 | F | Privacidad: recibo tras `aplicarRespuesta` tiene exactamente 8 campos (sin `cliente_nombre`, teléfono, apartamento, lugar ni hora); `textoWhatsapp(recibo, nombre)` nunca incluye teléfono, apartamento, lugar, hora ni `nota_cliente`; `avisoEntregaRecibo` devuelve los textos exactos de §6.1 (`''` para `NUEVO_LLAVE`, `CANCELADO`, `ENTREGADO`, `NUEVO_VENCIDO` y `DESCONOCIDO`) |
| F20 | F | `formatearResumenCliente`: `1 MEDIANO (sin pasas)`, `1 MEDIANO (1 con pasas)`, `2 MEDIANO (1 con pasas)`, `3 MEDIANO (3 con pasas)`, string distinto intacto, `null`/`''` |
| F21 | F | `textoWhatsapp(recibo, nombre)`: los 6 tipos (`NUEVO_LLAVE`, `NUEVO_EFECTIVO`, `CONFIRMADO`, `EN_ESPERA`, `NUEVO_VENCIDO`, `CERRADO`) con y sin nombre; `NUEVO` con `reservado_hasta` nulo/inválido usa `NUEVO_VENCIDO`; ausencia de `"MEDIANO"`, foto/comprobante en `NUEVO_LLAVE`, advertencia en `NUEVO_VENCIDO`, limpieza de saltos/espacios en `nombre`, sin `"soy  "`, y privacidad completa |
| F22 | F | Banderas (`FLAGS_DEFECTO`, banderas mixtas `{ puntoEncuentro: true, hora: false }` y `{ puntoEncuentro: false, hora: true }`, y `{ puntoEncuentro: true, hora: true }`): `puntoEncuentro === false`, `hora === false`, `RECOGER_DIRECCION === 'Torre 8, apto 105'`, `componerNota` devuelve `nota_cliente.trim()` sin truncar con ambas apagadas (201 chars rechazado), no borra `Otro lugar` si solo `puntoEncuentro` está en `true`, no borra `Hora de entrega` si solo `hora` está en `true`, `horaVisible` y `lugarActivo` en `false` al apagarlas, rechazo/normalización de `PUNTO_ENCUENTRO` apagado, y ramas dormidas funcionando con `true` |
| F23 | F | Galería (`esFotoDataValida`, `filtrarFotosProducto`, `vistaFotos`): `[]` → `OCULTA`, 1 válida → `HERO`, 2–3 válidas → `CARRUSEL`, >3 recorta a 3, rechaza `https://`, `http://`, `javascript:`, `data:image/svg+xml;base64,AAAA`, `'data:image/jpeg;base64,abc'`, `'data:image/jpeg;base64,==='` y `'data:image/jpeg;base64,a=b='`; ninguna `<img>` fija con URL externa ni `<link>` ni `url(` en CSS |

**Roturas automáticas en memoria (`ROTURAS 1–9` en `tests/front.test.js`, todas con fragmento único en `logica` y fallo por `AssertionError`):**
- `1–5`: originales intactas (intento vigente, `calcularVence`, `NUEVO_VENCIDO`, `getRandomValues`, `vistaPrincipal`).
- `6` (singular): rompe condición `stock === 1` en `textoExcede` → `verificarSingular`.
- `7` (teléfono): reemplaza atajo `normalizarTelefono(texto) !== null` por `/^\d{10}$/` en `diagnosticarTelefono` → `verificarTelefono`.
- `8` (presupuesto): cambia `200` por `250` en el cálculo de `disponible` → `verificarPresupuestoNota` (con `{ puntoEncuentro: true, hora: true }`).
- `9` (hora visible): hace que `horaVisible` ignore el stock (`true` siempre) → `verificarHoraVisible` (con `{ puntoEncuentro: true, hora: true }`, manteniendo el `if (flagsEfectivos.hora === false) return false;` antes del cuerpo original).

**Pruebas de texto de Telegram (`tests/telegram_texto.test.js`, Node `vm` cargando solo `src/Telegram.gs`, 3 pruebas):**
- `Total` en COP (`10000` → `"Total: $10.000"`, `1234567` → `"$1.234.567"`) sin `toLocaleString`, manteniendo intactas las demás líneas del mensaje.
- `Nota:` en texto plano (solo hora, solo nota, compuesta con `Otro lugar: ... | Hora de entrega: ... | ...`; vacía/espacios se omite; `Lugar: Otro lugar` presente).
- Envío sin `parse_mode`.

**Prueba puente front–dominio (`tests/puente_front_dominio.test.js`, Node `vm` cargando `logica` + `src/Dominio.js` real):**
- 16 casos distintos (pasando `{ puntoEncuentro: true, hora: true }` cuando usan punto/hora; cada uno con `idempotency_key` y teléfono normalizado distintos; caso 11 usa `300 000 0002`), cubriendo las 3 entregas, `'Otro lugar'` de 40 caracteres, hora `OTRA` de 20 caracteres, nota al límite exacto del presupuesto, `'=1+1'` sola y teléfonos con `+57`/espacios.
- Verificación de largos, `apto_torre === 'Otro lugar'` y nota guardada (o con `'` inicial si empieza por `=`).
- Caso negativo: `'Otro lugar'` cuando `puntos_encuentro` no lo incluye → `validarTodo.ok === false`.
- Al menos 2 casos nuevos con `FLAGS_DEFECTO` (`RECOGER` y `APARTAMENTO`).

**Última corrida local verificada previa a v9:** `153/153` pruebas en verde (`0` fallos, `0` omitidas, `0` canceladas). Tras aplicar v9, volver a correr `node --test` completo y verificar `[H]` en celular real y hoja `PRUEBAS`.

**Publicar** solo si todo pasa.

## 11. Panel (`admin.html`)

### 11.1 Principio y acceso
- El panel no tiene reglas propias: escribe la fila y llama a los manejadores de `alEditar` sin modificarlos. `Admin.gs` no repite validaciones de `Dominio`.
- `adminEjecutar(token, accion, datos)`: token → rol → acción (tabla cerrada, `Object.prototype.hasOwnProperty.call`) → `datos` objeto plano (`{}` si no hay) → `tryLock(10000)` si escribe → `openById` una vez → `flush` antes de liberar.
- `ADMIN_TOKEN` y `VENDEDOR_TOKEN` en Propiedades del script, mínimo 32 caracteres. Sin `ADMIN_TOKEN` válido no entra nadie como dueño; un `VENDEDOR_TOKEN` vacío o corto se ignora. Comparación en tiempo constante. Fallo de acceso: sin candado ni `openById`.
- Respuesta `{ ok, mensaje, datos }`, sin objetos `Date`. Fallo de infraestructura o candado ocupado: excepción saneada. No se registran tokens ni `datos`.
- `req_id`: `/^[A-Za-z0-9][A-Za-z0-9-]{15,63}$/`, generado con `crypto.getRandomValues`. Se busca (recortado) antes de escribir. Sin la columna `req_id`: rechazo sin escribir.

### 11.2 Etapa 1A: caja (`VENDEDOR` y dueño)
- `estado` `{ atendido_por }`: `rol`, `stock_disponible`, `precio_cop`, `pasas_activas`, `llave_pago`, `titular_llave` (de `Dominio.disponibilidad`), `stock_inconsistente` y `mi_efectivo_hoy`: suma de `total_calculado_cop` de pedidos `PRESENCIAL`, `VERIFICADO`, `EFECTIVO`, `ENTREGADO`, con ese `atendido_por` (recortado, sin distinguir mayúsculas; vacío = 0) y `entregado_en` de hoy en Bogotá. El vendedor no recibe otros totales.
- `anotar` `{ req_id, tipo, cantidad, cantidad_con_pasas, medio_pago, atendido_por, nota }`. Vendedor: `VENTA` y `SIN_STOCK`. `atendido_por` obligatorio, 2 a 20 letras y espacios (incluidas tildes, ü y ñ), empieza por letra. `nota` ≤ 200, blindada.
- Si falta cualquier columna de `Venta_rapida`, se rechaza sin escribir.
- Si hay fila con ese `req_id` se retoma; si no, se escribe en un solo `setValues` la primera fila sin datos fuera de las `_check`, con `listo_check = FALSE`. Luego `codeAlEditarVentaRapida_`; `listo_check = TRUE` solo si quedó `procesado_en`.
- Devuelve `pedido_id`, `total_cop` y `stock_disponible`.

### 11.3 Etapa 1B: gestión (solo dueño)
- `anotar` admite además `MUESTRA` y `MERMA`.
- `compra` `{ req_id, insumo_id, cantidad, costo_total_cop, nota }`: fila en `Movimientos` con `mov_id`, `negocio_id`, `creado_en`, `tipo = 'COMPRA'`, `referencia_id` = `insumo_id` existente y activo (nunca `MEDIANO`), `lote_id` y `pedido_id` vacíos, `cantidad` finita > 0 (admite decimales), `costo_cop` = total pagado, finito ≥ 0, `nota` blindada y `req_id`. Se inserta con `repoInsertarLote_`.
- `estado` del dueño agrega `caja_hoy` (`VERIFICADO` − `DEVUELTO` por método; flujo de caja: devolver hoy un pago de ayer resta hoy) y ventas presenciales por `LLAVE` de hoy (cantidad y total). Un `monto_cop` o `registrado_en` inválido se excluye y se avisa; nunca `NaN`.
- `insumos`: lista de insumos activos (`insumo_id`, `nombre`, `unidad`).

### 11.4 `admin.html`
- Un archivo; `<script id="logica">` pura y otro del DOM. `textContent` y `createElement`; prohibidos `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`, `Math.random`, CDN y datos privados fijos.
- **Caja:** vasos disponibles en grande y "Tu efectivo de hoy"; cantidad 1 a 4 y "+"; pasas en 0, oculto si `pasas_activas` es falso; `Efectivo` y `Llave`; total en vivo (solo informativo); nota oculta tras "+ nota"; botón "Sin stock". Antes de enviar, barra de confirmación; con `Llave` muestra llave y titular y el botón dice "Ya vi el comprobante". No deja vender más de lo disponible.
- Aviso fijo: "¿Viene por un pedido? No lo vendas aquí; avisa a Andrés."
- El dueño puede cambiar entre Caja y Gestión.
- En `localStorage` (con `try/catch`): token, `atendido_por` y envío pendiente. Con un pendiente solo se puede reintentar (misma `req_id`); se borra al recibir respuesta. Botón "Salir" que borra la clave.