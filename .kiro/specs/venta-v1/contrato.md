# Contrato de datos y reglas: venta-v1 (v6)

## 1. Alcance
- Un producto: `MEDIANO`. `negocio_id` = `arroz-2026`.
- Una olla base; pasas como topping.
- Pago EFECTIVO o LLAVE, verificado a mano. **Sin fiado.**
- Sin preventa: sin stock, el pedido queda EN_ESPERA.
- Por defecto: máximo 4 vasos, vida útil 48 h y reserva de 30 min; manda lo que diga §2. La reserva es el plazo para confirmar y pagar, no para recoger.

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

- `Config`: las del archivo más `inicio_sistema` (fecha y hora en que empieza a operar `alEditar`), `nombre_venta` y `puntos_encuentro`.
- `puntos_encuentro`: texto separado por `|`. Se recorta cada punto y se descartan los vacíos, repetidos o de más de 30 caracteres.
- Las casillas llegan hasta la fila 200 y cuentan como contenido: **no usar `appendRow` ni `getLastRow`**. Escribir en la primera fila cuya clave esté vacía (`pedido_id`, `lote_id`, `tipo`, `item_id`, `pago_id`).
- Booleanos (`acepta_pedidos`, `pasas_activas`, `Productos.activo`, `Items.con_pasas`): aceptar `TRUE`/`FALSE` booleano o texto, siempre con `_esVerdadero`.
- **Precio:** sale de `Productos`, fila `MEDIANO`, `precio_cop`; esa fila debe estar `activo`. No existe `precio_cop` en `Config`.
- **Config:** el dominio lee de `estado.config`: `max_vasos_por_pedido` (si no es válido, 4), `ttl_reserva_min` (si no, 30), `vida_util_horas` (si no, 48; nunca más de 48) y `ml_por_vaso` (obligatorio para envasar).
- **Números:** solo vale un valor de tipo `number` y finito. Se rechazan texto (`''`, `' '`, `'5.000'`), booleanos, `NaN` e `Infinity`. Aplica a precio, capacidad, Config, payload, filas de Lotes y Venta_rapida y cantidades de Items y Movimientos. Una celda mal formateada debe fallar a la vista, no cobrar 5 pesos.
- Los textos se recortan (`trim`) antes de validarlos.
- Fechas: en la hoja, fecha real; en el dominio, milisegundos; hacia el navegador, texto ISO o `null` (`google.script.run` no devuelve `Date`).
- `estado_pedido`: EN_ESPERA, NUEVO, CONFIRMADO, ENTREGADO, CANCELADO (no existe LISTO).
- `estado_pago`: PENDIENTE, VERIFICADO, DEVUELTO. `Pagos.estado`: VERIFICADO, DEVUELTO.
- `canal`: WEB, PRESENCIAL. `entrega_tipo`: RECOGER, APARTAMENTO, PUNTO_ENCUENTRO.

## 3. Forma del dominio
Cada operación recibe `(estado, datos, ahoraMs)`; `estado` tiene config, productos, lotes, movimientos, pedidos, items y pagos. Devuelve `{ ok, mensaje, cambios: { insertar, actualizar } }`. No muta la entrada. Si `ok` es falso, no hay cambios. Todo vive en un objeto `const Dominio = { ... }`: no hay funciones sueltas de nivel superior. `datos` es la entrada de la acción; para Lotes y Venta_rapida, `datos.fila` es el contenido de la fila y `datos.filaNum` su número. Excepción: `disponibilidad` devuelve un objeto plano (§6). Ids: `P-0001`, `L-001`, `I-0001`, `PG-0001`, `M-0001`; el siguiente es el máximo del número tras el guion + 1 (comparación numérica). Para `P-`, el máximo se busca en Pedidos, Items, Pagos y Movimientos.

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

- Una fila MEDIANO con `cantidad` no numérica también detiene la operación.
- Saldo de un lote = suma de `cantidad` MEDIANO con ese `lote_id`. Vigente si `ahora < vence_en`.
- Una fila MEDIANO sin `lote_id`, o con uno inexistente, **detiene la operación** con mensaje. No se adivina.
- La detención anterior aplica a toda operación que lea o mueva stock: crearPedido, confirmar, verificado, entregar, envasar, VENTA, MERMA, AJUSTE y disponibilidad. No aplica a cancelar, devolver, cocción, MUESTRA ni SIN_STOCK.
- Aparta: CONFIRMADO, o NUEVO con `ahora < reservado_hasta`.
- `disponible` = max(0, saldo de lotes vigentes − vasos apartados).
- FEFO: ordenar por vence_en, cocinado_en, lote_id; repartir con un movimiento por lote. Si no alcanza, rechazar todo.
- MERMA toma primero lotes vencidos, luego FEFO. AJUSTE negativo usa FEFO sobre vigentes; positivo va al lote vigente **con fila ENVASADO** que vence primero (desempate: cocinado_en, lote_id), aunque su saldo sea 0.

## 5. `crearPedido(payload)`
Recibe: idempotency_key, cliente_nombre, telefono, entrega_tipo, apto_torre, cantidad, cantidad_con_pasas, metodo_previsto, nota_cliente, website_trap.

Devuelve siempre: ok, pedido_id, estado_pedido, total_calculado_cop, reservado_hasta, resumen, mensaje.

Si `datos` no es un objeto, `ok:false` sin lanzar error.

Orden de validación:
1. `website_trap` con contenido: `ok:false`, "No pudimos registrar tu pedido. Escríbenos por WhatsApp", sin cambios ni aviso.
2. `idempotency_key`: 16 a 64 caracteres `[A-Za-z0-9-]` y sin empezar por `VR-`; esto se valida **antes** de buscarla. Si ya existe y el pedido está completo, devolver ese recibo (aunque la web esté cerrada). Si está incompleto, completarlo según §8.
3. `acepta_pedidos` verdadero y `precio_cop` > 0 (en `Productos`, activo).
4. cliente_nombre: 2 a 60 caracteres tras recortar, medidos antes de anteponer `'`. telefono: obligatorio; quitar espacios, guiones, paréntesis y `+57` (o `57` si hay 12 dígitos); queda como texto de 10 dígitos que empieza por 3.
5. entrega_tipo y metodo_previsto en sus listas. Si es APARTAMENTO o PUNTO_ENCUENTRO, `apto_torre` es obligatorio (1 a 30 tras recortar, se guarda blindado). En PUNTO_ENCUENTRO debe ser exactamente uno de `puntos_encuentro`; si la lista está vacía, se rechaza. nota_cliente máx. 200.
6. cantidad: entero de 1 a `max_vasos_por_pedido`. cantidad_con_pasas: entero de 0 a cantidad; si es > 0 y `pasas_activas` es falso, rechazar.
7. Un solo pedido activo con `canal` WEB (NUEVO vigente o EN_ESPERA) por teléfono. Uno CONFIRMADO no bloquea.

Resultado:
- Con stock: NUEVO, `reservado_hasta` = ahora + `ttl_reserva_min`. Sin stock: EN_ESPERA, `reservado_hasta` vacío.
- Items: una fila por variante. `resumen`: "2 MEDIANO (sin pasas)", "2 MEDIANO (1 con pasas)", "2 MEDIANO (2 con pasas)".
- Si `ok` es falso: `null` en textos y fechas, `0` en `total_calculado_cop`.
- El total lo calcula el servidor: cantidad × `precio_cop`, sin recargo por pasas ni impuestos.
- Texto de usuario que empiece por `=`, `+`, `-`, `@`, tabulador o retorno se guarda con `'` delante.

## 6. Otras funciones públicas
- `doGet(e)`: sirve `index.html`.
- `obtenerDisponibilidad()`: solo acepta_pedidos, pasas_activas, stock_disponible, precio_cop, max_vasos_por_pedido, ttl_reserva_min, proxima_tanda_texto, whatsapp_contacto, llave_pago, titular_llave, msg_aviso_datos, nombre_venta, puntos_encuentro (arreglo), producto_nombre, capacidad_oz.
- El dominio expone `Dominio.disponibilidad(estado, ahoraMs)`, que devuelve exactamente esos campos. Textos ausentes: `''`.
  - Producto inexistente o inactivo: `producto_nombre` `''`, `capacidad_oz` null, `precio_cop` 0, `acepta_pedidos` falso, `stock_disponible` 0.
  - Precio inválido con producto activo: igual, pero conserva nombre y capacidad. Capacidad vacía o inválida: null, sin cerrar.
  - Stock inconsistente: `acepta_pedidos` falso y `stock_disponible` 0; el precio sigue siendo el real.
  - Solo `config.acepta_pedidos` falso: `stock_disponible` es el real.

## 7. `alEditar`
- Disparador **instalable** (no se llama `onEdit`). Sin `typeof e?.range?.getSheet === 'function'`, termina sin efectos.
- Solo actúa en columnas `_check`, fila ≥ 2, al quedar marcada. Si se editan varias casillas a la vez, las desmarca y pide una por una.
- Si la acción falla, desmarca y explica en `mensaje`. Desmarcar no deshace.

### Pedidos
| Casilla | Exige | Efecto |
|---|---|---|
| confirmar | NUEVO o EN_ESPERA; disponible sin contar el propio ≥ vasos | CONFIRMADO |
| verificado | estado_pago PENDIENTE y no CANCELADO (recuperación: §8) | Fila VERIFICADO en Pagos (`metodo_real` = `metodo_previsto`) y estado_pago VERIFICADO. Si ya estaba CONFIRMADO, sigue así. Si no, y disponible sin contar el propio ≥ vasos, CONFIRMADO; si no alcanza, conserva el estado y avisa "devolver o reprogramar" |
| entregar | estado_pago VERIFICADO; no CANCELADO ni ya entregado (recuperación: §8); si aparta, saldo vigente ≥ vasos; si no, disponible ≥ vasos | Movimientos ENTREGA, ENTREGADO, entregado_en |
| cancelar | no ENTREGADO, estado_pago distinto de VERIFICADO y sin un VERIFICADO sin devolver en Pagos; si ya está CANCELADO, sin cambios y con mensaje | CANCELADO |
| devuelto | estado_pago VERIFICADO (recuperación: §8) | Fila nueva DEVUELTO (mismo monto positivo) y estado_pago DEVUELTO. Si no estaba entregado, CANCELADO |

`Pagos` solo crece. **Una devolución nunca reingresa vasos.**

### Lotes
- coccion: si la fila ya tiene lote_id, no cambia nada y lo dice en `mensaje`. Si no: volumen_neto_ml > 0 y costo_total_lote_cop escrito (≥ 0). Vacío no es cero. Asigna lote_id y `negocio_id`; respeta `cocinado_en` si ya está escrito (no puede ser futuro), si no usa ahora; `vence_en` = `cocinado_en` + `vida_util_horas`.
- envasar: lote con lote_id y vigente; sin ENVASADO previo; vasos entero > 0; `ml_por_vaso` número finito > 0; vasos × ml_por_vaso ≤ volumen_neto_ml. Crea ENVASADO.

### Venta_rapida (listo_check)
- Si `procesado_en` tiene valor, no hace nada. Si `hora` existe y es anterior a `inicio_sistema`, se rechaza (fila manual antigua). Si está vacía, se llena con ahora. Si tiene un valor que no es fecha, o falta `inicio_sistema`, se rechaza.
- cantidad entera > 0 (AJUSTE admite negativo, no cero). En VENTA, 0 ≤ cantidad_con_pasas ≤ cantidad y vacío es 0; en otros tipos se ignora.
- AJUSTE positivo sin lote vigente ya envasado se rechaza. AJUSTE negativo solo descuenta de vigentes (para vencidos, MERMA).

| tipo | Efecto |
|---|---|
| VENTA | Exige precio válido (§2), medio_pago (EFECTIVO o LLAVE, queda como `metodo_real`) y `disponible` (no toma vasos apartados). Crea Pedido PRESENCIAL (ENTREGADO, VERIFICADO), Items, Pago y ENTREGA. Calcula total_cop |
| SIN_STOCK | Solo registra la demanda |
| MUESTRA | Movimiento MUESTRA; no descuenta vasos |
| MERMA / AJUSTE | Movimientos según §4 |

Todos, si salen bien, llenan `procesado_en`.

## 8. Concurrencia y reintentos
- `crearPedido` y `alEditar`: `getScriptLock()`, `waitLock(10000)`, `flush()` antes de `releaseLock()` en `finally`. Telegram se envía fuera del bloqueo y luego se marca `alerta_enviada`.
- No hay transacciones. Al **crear** un pedido (web o presencial): 1) escribir la fila en Pedidos con `idempotency_key` y `estado_pedido` vacío; 2) Items, Pagos y Movimientos; 3) escribir `estado_pedido` al final.
- Un pedido con `estado_pedido` vacío está incompleto: no aparta ni cuenta como activo. Un reintento con la misma clave lo completa con el mismo `pedido_id`, sin repetir filas ya escritas.
- Las filas que una operación agrega a una misma pestaña se escriben en **un solo `setValues`**.
- El paso 1 escribe la fila de Pedidos completa salvo `estado_pedido` y `reservado_hasta`.
- Pedido incompleto: confirmar, verificado, entregar y devuelto lo rechazan; cancelar sí lo permite. Confirmar, verificado y entregar también rechazan un pedido sin Items.
- Pedido **web** incompleto reintentado (mismo `pedido_id`): si ya tiene Items, mandan ellos y no se agrega ninguno; total y resumen salen de ellos y el stock se reevalúa. Si no tiene, el payload pasa todas las validaciones de §5 como si fuera nuevo.
- Sobre pedidos existentes, escribir las filas hijas antes que el estado. 
- **Recuperación:** la fila hija existe pero Pedidos está desactualizado. No se agrega otra fila, se completa Pedidos y `ok:true`. Si Pedidos ya refleja el estado, `ok:false` sin cambios. Desactualizado significa:
  - verificado: hay VERIFICADO y estado_pago es PENDIENTE.
  - devuelto: hay DEVUELTO y estado_pago no es DEVUELTO, o estado_pedido no es CANCELADO ni ENTREGADO.
  - entregar: hay ENTREGA y estado_pedido no es ENTREGADO, o falta `entregado_en`.
- ENTREGA ya escrita: comparar sus vasos con los del pedido (Items). Si están todos, completar estados sin validar stock. Si faltan, validar y descontar solo la diferencia.
- Venta_rapida: antes de todo, escribir `hora` en la fila (si está vacía) y hacer `flush()`. La clave es `VR-<fila>-<hora en segundos enteros>`. Para VENTA es la `idempotency_key`; para MUESTRA, MERMA y AJUSTE va al inicio de `nota` del movimiento.
- VENTA reintentada con pedido incompleto: mismo `pedido_id`, se agregan solo las filas que falten y se completa. Si el pedido está completo, o el movimiento con la clave ya existe, y falta `procesado_en`: `ok:true` y solo se marca la fila.
- No ordenar ni borrar filas en las pestañas operativas.

## 9. Datos personales
Nombre, teléfono y apartamento se borran el 15 de enero de 2027, también en las copias.

## 10. Pruebas de aceptación
[D]: `node --test`. [H]: en la hoja PRUEBAS o desplegado.

| # | Tipo | Situación → resultado |
|---|---|---|
| P1 | D | 5 disponibles, pide 3 → NUEVO, quedan 2 |
| P2 | D | 2 disponibles, pide 3 → EN_ESPERA sin reservado_hasta, quedan 2 |
| P3 | D, H | Misma idempotency_key → un pedido, un aviso; también con la web cerrada devuelve el recibo |
| P4 | D | NUEVO a los 31 min → libera vasos |
| P5 | D | Confirmar NUEVO vencido sin stock → rechazado |
| P6 | D | Entregar sin pago verificado → rechazado |
| P7 | D | Cancelar un pagado → rechazado |
| P8 | H | Dos celulares, último vaso → un NUEVO y un EN_ESPERA |
| P9 | D | Lote de 48 h o más → no disponible |
| P10 | D | cantidad 0, -1, 1.5 o 5 → rechazada |
| P11 | D | Segundo pedido activo, mismo teléfono → rechazado |
| P12 | D | Cambiar precio en `Productos` → un pedido nuevo usa el nuevo; el anterior y su devolución conservan el original |
| P13 | D | Entregar un ENTREGADO → `ok:false`, sin descontar. ENTREGA completa o parcial con Pedidos sin actualizar → `ok:true` y total exacto (caso: lote 3, 2 entregados, pedido 3) |
| P14 | H | Funciones públicas con basura desde la consola → sin cambios |
| P15 | D | Lotes 2 y 5, entregar 3 → 2 del que vence antes y 1 del otro |
| P16 | H | acepta_pedidos falso → no entra pedido, WhatsApp visible |
| P17 | D | Pagar un NUEVO vencido sin stock → pago registrado, estado igual, aviso |
| P18 | H | Token de Telegram malo → el pedido se guarda |
| P19 | D | EN_ESPERA confirmado y entregado → el stock baja |
| P20 | D | Nombre `=1+1` → guardado como texto |
| P21 | D | MUESTRA → vasos MEDIANO sin cambio |
| P22 | H | Casillas desde la app móvil de Sheets → responden |
| P23 | D | 2 vasos, 1 con pasas → dos Items y resumen correcto |
| P24 | D | cantidad_con_pasas > cantidad, o pasas inactivas → rechazado |
| P25 | D | Fila MEDIANO sin lote_id o con cantidad de texto → las operaciones públicas de §4 se detienen |
| P26 | D | MERMA con un lote vencido y otro vigente → sale primero del vencido |
| P27 | D | Devolver: sin entregar → CANCELADO y libera; entregado → sin movimiento; la fila VERIFICADO no cambia |
| P28 | D | Venta_rapida ya procesada o anterior a inicio_sistema → sin cambios |
| P29 | D | Envasar de más o dos veces → rechazado |
| P30 | D | Venta presencial no puede tomar vasos apartados |
| P31 | D | Honeypot lleno → ok:false sin cambios |
| P32 | D | APARTAMENTO o PUNTO_ENCUENTRO sin apto_torre, teléfono inválido o método desconocido → rechazado |
| P33 | D | 2 disponibles, NUEVO vigente por 2, se verifica el pago → CONFIRMADO |
| P34 | D | Segundo devuelto o segundo verificado ya reflejado → `ok:false`, una sola fila |
| P35 | D | Marcar coccion en un lote con lote_id → nada cambia |
| P36 | D | Pedido incompleto reintentado → mismo pedido_id, sin filas repetidas; otro pedido nuevo no reutiliza ese id |
| P37 | D | Precio solo en `Productos` → funciona; producto inactivo → rechazado |
| P38 | D | VENTA con pedido incompleto reintentada → mismo pedido_id, sin filas repetidas |
| P39 | D | VENTA, MUESTRA, MERMA o AJUSTE ya escritos sin procesado_en → `ok:true`, solo marca la fila |
| P40 | D | VERIFICADO o DEVUELTO escritos y Pedidos sin actualizar → sin fila nueva, se completa; cancelar con VERIFICADO sin devolver → rechazado |
| P41 | D | Pedido incompleto o sin Items → confirmar, verificado y entregar rechazan |
| P42 | D | Web incompleto: con Items y payload distinto → no agrega Items (con_pasas `"FALSE"` cuenta como falso); sin Items y cantidad 99 → rechazado |
| P43 | D | `datos` null, nombre o apto de espacios, clave `VR-` (aunque exista), `max_vasos_por_pedido` ausente y pide 50 → rechazados |
| P44 | D | Precio `"5.000"`, costo `" "` o `true`, volumen no numérico o infinito → rechazados; cocción escribe negocio_id; envasar lee `ml_por_vaso` de Config |
| P45 | D | Sin `inicio_sistema`, u `hora` con texto → rechazado |
| P46 | D | AJUSTE positivo va al envasado que vence primero (aun con saldo 0), nunca al no envasado; negativo FEFO; nota de espacios rechazada |
| P47 | D | `disponibilidad`: exactamente los 15 campos de §6; los cuatro casos de borde; `puntos_encuentro` como arreglo limpio |
| P48 | D | `ttl_reserva_min` de Config; `vida_util_horas` 72 → vence a las 48; SIN_STOCK no mueve stock; ninguna operación muta la entrada |
| P49 | D | PUNTO_ENCUENTRO con un punto de la lista → pedido creado; punto ajeno o lista vacía → rechazado |

**Publicar** solo si todo pasa. Límite: 29 de diciembre.