---
inclusion: always
---

# Reglas del proyecto

Contrato obligatorio: #[[file:.kiro/specs/venta-v1/contrato.md]]

1. **Stack fijo:** Google Apps Script (V8) + Google Sheets + HtmlService con `src/index.html` (cliente) y `src/admin.html` (panel), cada uno en un solo archivo. Prohibido React, Next.js, Tailwind por CDN, Firebase, Supabase, npm, `package.json` y clasp.
2. **Capas:**
   - `src/Dominio.js`: JavaScript puro, sin APIs de Google ni de Node. No usa `import`/`export`, campos `#` ni `new Date()` sin argumentos: la hora llega como parámetro. Termina con `if (typeof module !== 'undefined') module.exports = {...};`.
   - `src/RepoSheets.gs`: lee y escribe por nombre de encabezado (fila 1), sin funciones públicas (todo termina en `_`), y recibe el libro (`ss`) ya abierto (no llama `SpreadsheetApp.openById`).
   - `src/Telegram.gs`: texto plano, `try/catch` y `muteHttpExceptions`. Un fallo nunca cancela un pedido.
   - `src/Code.gs`: solo son públicas `doGet`, `obtenerDisponibilidad`, `crearPedido`, `alEditar` y `adminEjecutar`. Todo lo demás termina en `_`. El panel vive en `Admin.gs` (§11). Abre el libro una sola vez por invocación con `SpreadsheetApp.openById` (propiedad `SHEET_ID`).
3. **Ámbito global:** en Apps Script los archivos comparten ámbito, y toda función suelta sin `_` se puede llamar desde el navegador. `Dominio.js` solo declara `const Dominio`; nada se llama igual que las funciones públicas.
4. **Fuente de verdad:** el contrato. No inventes pestañas, columnas ni estados. Si algo falta o se contradice, pregunta.
5. **Secretos:** `PropertiesService.getScriptProperties()` con `SHEET_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Nunca en el código.
6. **Trabajo incremental:** crea solo lo pedido en el prompt, ejecuta las pruebas, reporta y detente. No modifiques `.kiro/`. No cambies una prueba para ocultar un fallo ni para debilitarla: solo actualiza aserciones cuya especificación haya cambiado explícitamente en `contrato.md` (y lístalas todas con su motivo en el reporte).
7. **Interfaz:** celular primero. `doGet` define el viewport con `addMetaTag`. Paleta, tipografía, galería y estilo: mantén la paleta crema/terracota existente y sigue únicamente lo especificado en §6.1 de `contrato.md` (sin colores hex nuevos fuera de los tokens actuales; se admiten tintes/sombras `rgba(...)` derivados de ellos; sin fuentes ni CDNs externos, solo fuentes del sistema). Las únicas etiquetas `<img>` permitidas son las creadas dinámicamente desde `FOTOS_PRODUCTO` (máx. 3) que pasen `esFotoDataValida(src)`.
8. **Idioma:** código, dominio y textos en español claro.