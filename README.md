# Arroz con Leche (`venta-v1`)

Sistema de pedidos y control de inventario para venta artesanal de arroz con leche (`negocio_id`: `arroz-2026`), construido sobre **Google Apps Script (V8)**, **Google Sheets**, alertas por **Telegram** y una interfaz web móvil de un solo archivo (`HtmlService`), sin frameworks ni dependencias externas.

La fuente de verdad técnica del proyecto es `.kiro/specs/venta-v1/contrato.md` (v7).

## Alcance v1
- **Producto único:** `MEDIANO` (con pasas como topping opcional, sin recargo).
- **Pagos:** `EFECTIVO` o `LLAVE`, verificados manualmente. Sin fiado.
- **Stock:** sin preventa. Si no hay disponibilidad, el pedido entra en `EN_ESPERA`.
- **Fuera de v1:** descuentos y reseñas (el total siempre es `cantidad × precio_cop`).
- **Valores por defecto:** máximo 4 vasos por pedido, vida útil de 48 h y reserva de 30 min para confirmar y pagar (ajustables desde la pestaña `Config`).

## Arquitectura y estructura
```text
.
├── .kiro/specs/venta-v1/
│   └── contrato.md          # Contrato de datos, reglas y pruebas (v7)
├── src/
│   ├── appsscript.json      # Manifiesto V8 (America/Bogota, executeAs: USER_DEPLOYING)
│   ├── Dominio.js           # Lógica pura de negocio (sin APIs de Google/Node; en Apps Script va como Dominio.gs)
│   ├── RepoSheets.gs        # Acceso a Sheets por encabezado y escritura segura en 3 pasos
│   ├── Telegram.gs          # Alertas en texto plano (fallos no bloquean ni cancelan pedidos)
│   ├── Code.gs              # Únicas funciones públicas: doGet, obtenerDisponibilidad, crearPedido, alEditar
│   └── index.html           # Interfaz web móvil (Prompt 3, pendiente)
└── tests/
    ├── dominio.test.js      # Pruebas unitarias de Dominio (P1–P66)
    ├── repo.test.js         # Pruebas de persistencia, locks y alEditar en Node vm (R1–R11)
    └── front.test.js        # Pruebas del frontend (Prompt 3, pendiente)
```

## Pestañas de Google Sheets
- **Operativas:** `Config`, `Productos`, `Insumos`, `Lotes`, `Movimientos`, `Pedidos`, `Items`, `Pagos`, `Venta_rapida`.
- **Solo lectura (no tocar):** `Resumen`, `Costo_beneficio`, `Leeme`.

Notas clave de la hoja:
- No usar `appendRow` ni `getLastRow`: las casillas `_check` llegan hasta la fila 200 (o el límite extendido) y cuentan como contenido.
- Las columnas de ID, teléfono, `idempotency_key`, `Config.whatsapp_contacto` y `Config.llave_pago` deben estar en formato de texto plano (`@`).
- No ordenar ni borrar filas en las pestañas operativas.

## Pruebas locales
No requiere `npm` ni instalación de paquetes. Solo Node.js:

```bash
node --test tests/dominio.test.js
node --test tests/repo.test.js
```

## Configuración y despliegue en Apps Script
1. Crear un proyecto de Apps Script y subir los archivos de `src/` (`Dominio.js` se pega como `Dominio.gs`).
2. Configurar las **Propiedades del script** (nunca en el código):
   - `SHEET_ID`: ID del Google Sheet.
   - `TELEGRAM_BOT_TOKEN`: token del bot de Telegram.
   - `TELEGRAM_CHAT_ID`: chat destino de las alertas.
3. Crear un **disparador instalable** para `alEditar` (evento *Al editar*, no usar `onEdit`).
4. Desplegar como aplicación web con acceso anónimo (`ANYONE_ANONYMOUS`) ejecutándose como el propietario (`USER_DEPLOYING`).

## Datos personales
Los datos personales (`cliente_nombre`, `telefono`, `apto_torre`) se eliminan el **15 de enero de 2027**, incluidas las copias.
```
