# Estado actual reproducible

Actualizado el 10 de diciembre de 2026. La sección de verificación del 10-dic es el estado vigente; las secciones posteriores que identifican un registro anterior conservan contexto histórico. Los SHAs privados, la configuración de runtime, los artefactos, la salud detallada del MCP y los datos de la instalación se conservan solo en `.openai/sites-sync-state.json`.

## Auditoría UX de Compras — 10 de diciembre de 2026

- El Site original sigue activo, privado y owner-only. El manifiesto productivo y la candidata coinciden en v21; el cambio no requiere DDL ni reinicializa los datos.
- La causa del catálogo invisible en “Productos y opciones” era que esa pantalla solo revisaba artículos sin categoría. El catálogo completo se añadió como gestor por categoría con búsqueda, edición y opciones comerciales anidadas; la revisión de pendientes se conserva debajo.
- Se añadieron el historial cronológico completo de observaciones y captura manual por presentación, y el detalle de facturas con renglones y conciliaciones separadas. La comparación solo equipara la misma presentación; las unidades desconocidas no generan precio unitario.
- Las listas ahora estiman por presentación, establecimiento y sucursal, separan subtotal/ITBIS/total conocidos y señalan importes parciales o precios no vigentes. El carrito separa referencia vigente y cifras reales; la diferencia solo se calcula con cantidades adquiridas, precio vigente y totales completos. El esquema no conserva un snapshot independiente del costo al inicio.
- El historial del Site expone las 27 observaciones de precios y los 38 renglones de la factura real. La conciliación de productos está completa, pero la factura conserva cantidades, precios unitarios o datos de encabezado desconocidos; la conciliación de importes permanece separada y no se completó arbitrariamente.
- La primera inspección encontró que una conciliación pendiente de líneas bloqueaba toda selección financiera. Se separó ese bloqueo: un gasto confirmado puede revisarse manualmente por fecha, total, moneda y cuenta aunque las líneas sigan pendientes; el servidor valida además la fecha exacta y rechaza movimientos duplicados. No se creó ni vinculó ningún movimiento.
- La reconciliación de factura evita repetir una observación confirmada idéntica. La ruta condicional quedó incluida en el staging MCP con una forma SQL limitada y probada; ningún dato productivo se cambió durante el desarrollo.
- La herramienta de lectura MCP no lista recibos completos; la verificación de los datos reales se hizo en la interfaz owner-only. La prueba móvil automatizada sigue pendiente; la revisión manual de escritorio y las pruebas sintéticas pasaron.
- Issue #31 sigue siendo el issue correspondiente; no se creó uno duplicado. No se completó ninguna firma WebAuthn en nombre del propietario: las escrituras MCP permanecen bloqueadas hasta su renovación personal para el release actual.

## Prepublicación del issue #56 — 10 de diciembre de 2026

- Se releyó el Site por las herramientas oficiales: sigue activo, owner-only, versión publicada 84 y D1 en manifiesto v19. La compatibilidad autenticada del manifiesto instalado fue satisfactoria; el pin del release no se modificó.
- El primer escaneo del artefacto detectó el ID privado del Site compilado desde importaciones estáticas de `.openai/hosting.json` en rutas MCP de autorización. La candidata se corrigió para resolver `MCP_SITE_PROJECT_ID` como secreto de runtime; las rutas fallan cerrado cuando falta o es inválido. La variable secreta se configuró y su presencia/redacción se comprobó con el mecanismo oficial. Este cambio de entorno aún no se aplica a producción porque requiere un nuevo deployment.
- El gate ahora exige evidencia booleana de coincidencia entre esa variable y la identidad oficial, sin guardar el valor. El gate estricto de instalaciones nuevas y las migraciones históricas permanecen intactos. La publicación espera un build y TAR finales con SHA exacto, un segundo escaneo sin datos privados y las compuertas autenticadas de esquema y release.
- El respaldo lógico vigente y la prueba sintética se documentan en `ISSUE_56_DISTRIBUTED_EXPENSES.md` y `MCP_BACKUP_RECOVERY.md`. El JSON contiene Compras y el restaurador lo rechaza íntegramente; solo sirve de apoyo lógico a las migraciones aditivas, no es recuperación integral de D1 ni habilita restauración.
- No se aplicó DDL productivo, no se cambiaron movimientos, no se publicó y no se sincronizó GitHub. La validación visual y táctil del propietario se hará después de una publicación controlada; issue #56 sigue abierto.

## Verificación del 9 de diciembre de 2026

- Sites conserva la versión 84 publicada; el deployment de esa versión figura como `succeeded` y owner-only. La fuente privada se abrió y verificó por su helper oficial; GitHub `main` continúa en `0e6cc6eda5d2c7c9d391361a7560f95b75271b60`. Estos estados son distintos y se verificaron por sus mecanismos oficiales.
- La candidata integral del issue #56 está implementada, pasó las pruebas sintéticas, se guardó en la fuente privada y se reabrió para confirmar persistencia. No se ha publicado, instalado en D1 productiva, sincronizado con GitHub ni aplicado a movimientos reales.
- La rotación/revocación de SIWC autorizada por el propietario se completó mediante la operación oficial. No se expone ni se reutiliza el valor anterior.
- El detalle del modelo, las dos migraciones aditivas, decisiones de cargos y controles de recuperación se documenta en `docs/ISSUE_56_DISTRIBUTED_EXPENSES.md`.

## Producción y fuente Sites — registro anterior al 9 de diciembre

- El último estado productivo registrado es v81 y el esquema MCP instalado es v18. En la auditoría del 5-dic no se reconsultó el Site/D1 en vivo por el incidente de credenciales del issue #54; verificar ese estado por una ruta segura antes de operar.
- La revisión financiera diaria se prepara en la fuente privada Sites. El nuevo catálogo de lectura MCP y las correcciones no están publicados; producción conserva el catálogo y el código del release activo hasta que el propietario autorice una publicación.
- La D1 productiva no recibió cambios de esquema. La fuente contiene la candidata aditiva 0019 para Compras; no se ejecutaron DDL, migraciones ni escrituras de negocio productivas.
- La herramienta MCP de proyección por fecha está implementada en código y pruebas locales; requiere publicación autorizada para aparecer en la conexión productiva de ChatGPT.
- El issue #31 está implementado y validado con D1 sintética; la auditoría final además corrigió la transición v18→v19 para que Compras permanezca deshabilitado hasta confirmar el manifiesto y su marcador. La candidata 0019 sigue sin instalarse. No se importó la lista del propietario ni se publicó o sincronizó GitHub.

## Issues

- #45: corrección de disponibilidad diaria, tratamiento de ocurrencias cerradas y desglose MCP; fuente Sites-first en preparación y pendiente de publicación.
- #46: selector jerárquico y resumen de costos continúan publicados desde v79. La corrección actual mantiene su integración con gastos previstos; QA móvil de la entrega original sigue pendiente.
- Los dos issues siguen abiertos y pendientes de sincronización. Esta tarea no modificó GitHub.

## Seguridad y pruebas

- El MCP diario consulta únicamente información privada del propietario autenticado y ejecuta lecturas `SELECT`. Los datos de pruebas proceden de SQLite y D1 local sintéticos.
- Las reglas de autorización, WebAuthn, pin y permisos no fueron modificadas. La fuente nueva aún no cambia el release ni la autorización WebAuthn de producción.
- La auditoría final corrigió la transición v18→v19 y sus pruebas sintéticas pasaron. Ese ajuste está en el checkout local de revisión; no se guardó de nuevo en la fuente remota porque el issue #54 sigue sin contención verificable y el acceso de escritura no se obtuvo.
- El issue #54 permanece abierto y sin comentarios; su causa raíz y contención no están verificadas. Durante la auditoría no se accedió a rutas de Sites que pudieran exponer credenciales. La evaluación de Compras y el plan de instalación están en `SHOPPING_PRODUCTION_READINESS.md`.
