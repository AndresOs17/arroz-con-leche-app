inclusion: always
---

# Reglas del proyecto

Contrato obligatorio: #[[file:.kiro/specs/venta-v1/contrato.md]]

1. **Stack fijo:** Google Apps Script (V8) + Google Sheets + HtmlService con un solo `src/index.html`. Prohibido React, Next.js, Tailwind por CDN, Firebase, Supabase, npm, `package.json` y clasp.
2. **Capas:**
   - `src/Dominio.js`: JavaScript puro, sin APIs de Google ni de Node. No usa `import`/`export`, campos `#` ni `new Date()` sin argumentos: la hora llega como parámetro. Termina con `if (typeof module !== 'undefined') module.exports = {...};`.
   - `src/RepoSheets.gs`: lee y escribe por nombre de encabezado (fila 1), con `SpreadsheetApp.openById`.
   - `src/Telegram.gs`: texto plano, `try/catch` y `muteHttpExceptions`. Un fallo nunca cancela un pedido.
   - `src/Code.gs`: solo son públicas `doGet`, `obtenerDisponibilidad`, `crearPedido` y `alEditar`. Todo lo demás termina en `_`.
3. **Ámbito global:** en Apps Script los archivos comparten ámbito, y toda función suelta sin `_` se puede llamar desde el navegador. `Dominio.js` solo declara `const Dominio`; nada se llama igual que las funciones públicas.
4. **Fuente de verdad:** el contrato. No inventes pestañas, columnas ni estados. Si algo falta o se contradice, pregunta.
5. **Secretos:** `PropertiesService.getScriptProperties()` con `SPREADSHEET_ID`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`. Nunca en el código.
6. **Trabajo incremental:** crea solo lo pedido en el prompt, ejecuta las pruebas, reporta y detente. No modifiques `.kiro/`. No cambies una prueba para que pase.
7. **Interfaz:** celular primero. `doGet` define el viewport con `addMetaTag`. Paleta y estilo **pendientes**: no inventes colores antes del Prompt 3.
8. **Idioma:** código, dominio y textos en español claro.
