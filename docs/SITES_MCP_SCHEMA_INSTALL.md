# Instalación portable del esquema MCP en ChatGPT Sites

> **Estado vigente · 9 de diciembre de 2026:** el Site original está en v84 y D1 v19 quedó instalado antes de esta sincronización. El manifiesto no se instala ni se modifica aquí; no ejecutes DDL por sincronizar GitHub. Las secciones v16–v19 que siguen documentan antecedentes y procedimientos generales. La clasificación de Compras y la revisión táctil se completaron, según confirmación del propietario; sus datos reales permanecen en D1.

## Alcance y versión

La fuente interna más reciente incluye el instalador portable `/admin/mcp-schema` y las estructuras MCP de autorización temporal. El instalador aplica únicamente objetos aditivos fijos del manifiesto. Para v19 también prepara las tablas de negocio y staging de Compras; no migra toda la aplicación ni activa escrituras de negocio.

El manifiesto se genera desde las migraciones oficiales `0008`–`0019` y se mantiene reproducible con `npm run generate:mcp-schema-manifest`. Su verificación es `npm run verify:schema`. No edites a mano `lib/mcp/schema/manifest.generated.ts`.

## Estado del cierre anterior · 3 de diciembre de 2026 (histórico; supersedido por la nota v19)

Este corte de diciembre 3 es histórico. Las referencias a releases y manifiestos anteriores quedaron supersedidas por producción v84/D1 v19. Los valores privados de instalación, salud, permisos y grants no se incluyen aquí; el procedimiento vigente de Sites se consulta de forma autenticada.

El cambio de código detecta v17 y conserva las rutas financieras anteriores de escritura y lectura, incluida Recarga, mientras el propietario revisa y confirma el plan exacto de v18 en `/admin/mcp-schema` con autenticación administrativa. Las operaciones por ID de concepto/detalle y previsiones de tarea fallan de forma cerrada hasta que v18 esté listo. La instalación no debe iniciarse desde el empaquetado ni por GitHub Actions. Después de instalar, vuelve a inspeccionar `ready=true`, conflictos y referencias antes de habilitar el uso financiero nuevo.

## Estado productivo verificado en el cierre anterior · 2 de diciembre de 2026 (histórico)

En el corte histórico se verificó la compatibilidad del manifiesto y la conservación de las clasificaciones existentes. Se omiten conteos productivos y datos de grants; no son evidencia del estado actual.

No se ejecutó DDL ni `0016_income_reliability.sql` durante este cierre. Tampoco se consultó ni se modificó `d1_migrations`: el marcador/versionado del instalador es evidencia separada del historial nativo. La producción ya tenía el esquema requerido, por lo que no hacía falta instalar nada.

## Empaquetado de migraciones

`.openai/site-build.json` controla si el build incluye la cadena Drizzle. El valor predeterminado `native` conserva la secuencia completa para una instalación nueva. Para actualizar código sobre una D1 existente ya instalada, usa `existing-site-code-only` y genera el TAR con `scripts/package-existing-site-update.mjs`, indicando la ruta absoluta del `package-site.mjs` instalado por Sites. El empaquetador genérico de Sites copia incondicionalmente `drizzle/` desde la raíz; el script prepara una raíz temporal sin esa carpeta y llama al empaquetador oficial, por lo que el TAR no contiene DDL ni del dominio ni del esquema MCP. Esto deja intacto el historial nativo y los objetos existentes. Las migraciones oficiales de GitHub permanecen sin cambios.

Una migración de dominio futura exige su propio ensayo y revisión. No cambies el modo de un Site existente a `native` como solución automática.

## Issue #41 — manifiesto v17 instalado y operativo

La fuente interna incorpora `drizzle/0017_issue41_recharge_accounting.sql` y manifiesto v17 para cuatro columnas aditivas: `finance_settings.recharge_tax_rate_bps` y `mcp_stage_finance_settings.recharge_tax_rate_bps` (`INTEGER NOT NULL DEFAULT 20`), más `finance_transactions.recharge_tax_minor` y `mcp_stage_finance_transactions.recharge_tax_minor` (`INTEGER NOT NULL DEFAULT 0`). El manifiesto v17 tiene 127 pasos. Los movimientos existentes reciben impuesto cero; la tasa operativa inicial es 0.20 % y no se deriva de las comisiones de transferencia.

El procedimiento descrito en esta sección se completó en un corte anterior. La sincronización actual no requiere instalar el manifiesto ni ejecutar DDL; la fuente vigente usa D1 v19 ya instalado. Consulta `ISSUE41_RECHARGES.md` para el contrato de recargas.

La migración aditiva `0016_income_reliability.sql` agrega `income_reliable` nullable a `finance_obligations` y `mcp_stage_finance_obligations`. `NULL` conserva las obligaciones de ingreso existentes como «por clasificar»; no se asigna confianza a filas anteriores. Cuando falten columnas en una instalación existente, su aplicación requiere autorización del propietario y el procedimiento de este documento. El estado actual de D1 v19 satisface el manifiesto vigente; esta sincronización no ejecuta DDL.

## Instalación nueva

1. Crea una D1 propia y vincúlala como `DB` al Worker del Site.
2. Mantén `d1Migrations: "native"` o deja el modo predeterminado. `prepare:sites` es para una instalación nueva, no para actualizar una D1 existente.
3. Aplica las migraciones oficiales de `drizzle/` en orden hasta la versión del commit seleccionado, usando el mecanismo de migraciones de Sites.
4. Configura la identidad owner-only y las variables privadas de esa instalación.
5. Mantén `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID` sin valor. El registro WebAuthn y el bootstrap de metadatos son pasos explícitos posteriores.

## Site existente compatible

La aplicación debe tener el esquema base de Vida en Orden que verifica `BUSINESS_TABLES`. Publica primero una versión revisada que contenga `/admin/mcp-schema`, manteniendo el mismo Site y binding `DB`. No publiques por medio de un Site nuevo ni uses `prepare:sites` sobre una base existente.

Para una actualización solo de código, configura `.openai/site-build.json` con `{"d1Migrations":"existing-site-code-only"}` y usa el script de empaquetado descrito arriba. El TAR conserva el Worker y el binding configurado, pero omite la carpeta fuente `drizzle/`, por lo que Sites conserva su ledger nativo sin intentar ejecutar migraciones de aplicación o MCP. El GET del panel solo inspecciona; no instala ni ejecuta DDL.

1. Inicia sesión como propietario del Site y abre `/admin/mcp-schema`.
2. El diagnóstico consulta `sqlite_master`, `PRAGMA table_info` y las tablas requeridas por medio del binding D1 del Worker. Presenta nombres de objetos faltantes, conflictos y dos huellas: el manifiesto revisado y el esquema observado.
3. Revisa el plan visible. Si aparece cualquier conflicto, no se instala: actualiza el diagnóstico y resuelve la incompatibilidad mediante un cambio revisado. No fuerces ni edites estructuras productivas manualmente.
4. Marca la confirmación y envía el formulario. El POST exige identidad owner-only, origen HTTPS exacto, cookie y header CSRF, la huella del manifiesto y la huella del esquema observado. Si el esquema cambió desde el diagnóstico, el instalador devuelve `schema_changed` y no inicia DDL; vuelve a inspeccionar.
5. El Worker aplica solo sentencias DDL fijas del manifiesto versionado mediante un lote D1. Al final de ese mismo lote inserta el singleton de instalación MCP, de modo que los triggers de revisión nunca se ejecuten antes de que exista su fila base. El request no acepta SQL, nombres de objetos ni migraciones proporcionados por el navegador o el modelo.
6. El instalador vuelve a inspeccionar objetos y columnas, guarda un marcador en `mcp_schema_installation` y una fila de auditoría MCP en un segundo lote fijo, y presenta `ready=true` únicamente al verificar todo el manifiesto.

El manifiesto candidato v18 contiene 133 objetos MCP entre tablas, índices y triggers, además de las columnas declaradas de negocio/staging. Una estructura con igual nombre, pero definición o columna incompatible, se considera conflicto. No se ignoran columnas extra en tablas MCP. Para las tablas de negocio requeridas se comprueban columnas, clave primaria declarada y scope no anulable; las columnas de obligaciones que pertenecen al manifiesto se validan también por tipo, nulabilidad, valor predeterminado y clave primaria.

## Seguridad, atomicidad y reintento

- Solo las migraciones oficiales crean la aplicación completa. El instalador es una ruta administrativa fija, no una herramienta MCP.
- El formulario autentica al propietario con los headers de identidad de Sites; no usa correo o ID enviados en el cuerpo.
- No se ejecuta al cargar la página, con una lectura MCP, ni en una denegación.
- El lote D1 aplica únicamente los pasos que faltan y la fila singleton de infraestructura; D1 procesa `batch()` en orden transaccional y falla como una unidad si una sentencia no puede aplicarse.
- El marcador/auditoría se registra en un segundo lote después de verificar el DDL. Si ese segundo lote falla, queda el esquema aditivo sin marca de preparación. Ejecutar el instalador otra vez vuelve a verificarlo y completa el marcador; no repite SQL incompatible ni toca filas de negocio.
- No modifica ni falsifica `d1_migrations`, no borra estructuras ni filas, no reinicializa la D1 y no escribe en cuentas, transacciones, obligaciones, tareas o presupuestos.
- La preparación del esquema no inicializa la versión de metadatos requerida por las propuestas ni registra una credencial. El propietario aún debe completar el enrolamiento WebAuthn explícito. Las tres compuertas de ejecución de negocio permanecen cerradas.

## Fallos y rollback

Antes de usarlo en producción, conserva un respaldo lógico privado y confirma que puede leerse y restaurarse en una D1 aislada. Una copia lógica no contiene necesariamente el ledger, DDL interno, triggers, índices ni metadatos de la plataforma.

Si el lote DDL falla, D1 lo revierte y se puede volver a inspeccionar y reintentar. Si el lote posterior de metadatos falla, conserva el DDL aditivo y el reintento completa el marcador. Si el diagnóstico devuelve un conflicto, no ejecuta DDL.

El rollback ordinario consiste en regresar el código del Worker a la versión anterior y mantener las tablas/columnas MCP aditivas. No se deben borrar mediante rollback: la versión anterior ignora esos objetos. El rollback del código no revierte ni recupera datos y no sustituye una restauración lógica; cualquier recuperación de datos requiere decisión separada del propietario.

## Pruebas

`tests/mcp-schema-installer.test.ts` cubre base Site fase 2 sintética, filas/cálculos antes y después, repetición, esquema parcial, conflictos de definición/columnas, fallo transaccional, fallo del marcador y reintento, autenticación owner-only, origen, CSRF y rechazo de SQL. `npm run verify:sites` ejecuta el Worker compilado con un binding D1 local, datos sintéticos de finanzas/tareas, instalación, repetición y lecturas financieras.

El procedimiento no certifica automáticamente cualquier versión de esquema histórica o personalizada. Compatibilidad fuera del esquema base declarado requiere ampliar el manifiesto y sus fixtures en un PR revisado.
