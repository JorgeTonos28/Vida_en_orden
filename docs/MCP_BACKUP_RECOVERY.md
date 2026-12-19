# Vida en Orden — respaldo lógico y recuperación

Este runbook es la primera referencia para cualquier respaldo, upgrade o recuperación. Consulta aquí antes de investigar de nuevo una limitación ya resuelta. Los respaldos reales contienen datos privados: deben permanecer cifrados y fuera del repositorio, los artefactos de publicación y los informes públicos.

## Alternativa lógica aceptada

Cuando Sites no permita obtener una exportación nativa de D1, el propietario acepta el JSON lógico como **alternativa operativa para una intervención aditiva y de bajo riesgo**, si el archivo es reciente, íntegro, de alcance suficiente y se restaura con éxito en una base aislada compatible. La aceptación reconoce su riesgo residual conocido; no es una imagen de D1, no asegura recuperación integral y no autoriza restauraciones destructivas, reemplazos de datos ni operaciones no relacionadas. Para esos efectos se necesita una evaluación y autorización específicas.

No vuelvas a exigir exclusivamente Cloudflare Time Travel si no está disponible y el cambio es aditivo: primero aplica este procedimiento y documenta sus límites. Tampoco interpretes la aceptación del JSON como permiso para omitir verificaciones de integridad, recuperación sintética o autorización productiva.

## Alcance comprobado del JSON

### Verificación del respaldo adjunto para #56 — 9 de diciembre de 2026

El respaldo v2 exportado a las `22:57:53.784Z` ocupa 1,051,820 bytes y su SHA-256 es `d9b6381e486457519bebde0a3b0791da4a171774b0d1b83421dcf6cb1b98ea58`. Su cobertura declarada coincide con 40 colecciones incluidas; no hay colecciones truncadas ni límites de 5,000 alcanzados. Se comprobaron 2,049 IDs, 1,737 referencias y 1,158 campos `*Minor` como enteros seguros; no hay IDs duplicados ni referencias ausentes.

Los conteos verificados incluyen: tareas 77, notas 24, áreas 7, proyectos 10, eventos 3; cuentas 2, categorías 16, conceptos 70, relaciones concepto–categoría 55, movimientos 107, presupuestos calculados 18, asignaciones 42, porciones de tarea 12, presupuestos de ingreso 14, obligaciones 22, ocurrencias 30, metas 2, aportes 4 y auditorías 1,109. Compras contiene 128 productos, 48 artículos de lista, 4 sesiones, 47 artículos de sesión, 1 recibo y 38 líneas de recibo. No se consultaron ni se copiaron filas privadas a los informes o fixtures.

El restaurador oficial valida las limitaciones y rechaza este archivo completo antes de modificar datos porque contiene colecciones de Compras que aún no restaura. No se eliminaron colecciones para forzar una importación. Las pruebas aisladas y de restauración pasaron con datos sintéticos (10/10); no constituyen una restauración de este respaldo ni una recuperación integral de D1. Para #56, la cobertura solo respalda la evaluación de 0020/0021 como cambios estrictamente aditivos, que preservan las filas actuales; no es un rollback de esquema o de datos.

### Verificación del respaldo adjunto para #48/#59 — 11 de diciembre de 2026

Se verificó el archivo v2 adjunto `vida-en-orden-respaldo-2026-12-11.json` directamente desde la copia de trabajo: exportado `2026-12-11T10:47:18.773Z`, 1,069,412 bytes, SHA-256 `4682ecd4f2dfc0685ff61556cb8b0dd58db665c8d77803bfa071caaed93ba64a`. El JSON parsea y declara datos de hogar compartidos y datos de negocio del propietario autenticado; sus 1,120 auditorías se declaran completas para el propietario, pero no se reinsertan al restaurar.

Los conteos incluyen tareas 82, notas 24, áreas 7, proyectos 10, eventos 3; cuentas 2, categorías 16, conceptos 70, relaciones concepto–categoría 55, transacciones 108, presupuestos 18, asignaciones 42, porciones de tarea 12, presupuestos de ingreso 14, obligaciones 22, ocurrencias 30, metas 2 y aportes 4. Compras contiene 128 productos, 37 variantes, 27 presentaciones, 38 líneas de recibo, 27 observaciones de precio, 4 sesiones y 47 líneas de sesión. No hay IDs repetidos en las 35 colecciones no vacías con identificadores; 1,580 referencias no nulas revisadas no tienen destinos ausentes y 1,158 campos `*Minor` son enteros seguros. Ninguna colección alcanza 5,000 filas ni se declara truncada.

La copia incluye Compras, pero `shopping.restorationSupported=false`: el restaurador no repone esas colecciones. También excluye el esquema físico y ledger de D1, identidad/configuración y estado interno MCP; el archivo no es un backup integral ni un rollback. La verificación de recuperación realista consiste, por ahora, en ensayar migraciones/restauración con D1 sintética y filas ficticias. No se ejecutó una restauración con estos datos reales ni se modificó producción. Este respaldo sirve para evaluar cambios aditivos v21→v25 y v25→v26 con las limitaciones anteriores; no autoriza DDL.

- La interfaz descarga un archivo `version: 2` generado desde datos de hogar compartidos y datos de negocio del propietario autenticado. El endpoint dedicado `/api/backup` responde con `Cache-Control: private, no-store`, fecha de exportación y un bloque de cobertura.
- El estado normal de la aplicación limita la bitácora visible a 100 eventos. El exportador de respaldo debe solicitar los eventos completos del propietario sin ampliar la respuesta normal de la interfaz.
- En la revisión del 5 de diciembre de 2026, el JSON tenía 16 categorías frente a 26 filas en la tabla productiva. La diferencia se explicó por alcance: 16 filas pertenecían al propietario autenticado y sus IDs coincidían; las otras 10 pertenecían a otro ámbito de propietario y no deben exportarse. No fue una pérdida del exportador.
- En esa misma revisión, el JSON tenía 100 eventos frente a 561 filas globales de auditoría: 560 eran del propietario actual y una de otro propietario. El `LIMIT 100` de la consulta para la interfaz explica el archivo antiguo; era apropiado para la pantalla, pero un defecto de cobertura para un backup. El candidato de código usa una consulta de respaldo completa y acotada por `owner_id`; verifica la versión publicada antes de depender de esa corrección.
- El archivo contenía la colección `finance.conceptCategories`, pero el restaurador anterior la omitía. En una restauración sintética se perdieron 49 relaciones. El candidato revalida IDs y referencias, reinserta las relaciones y prueba preservación/atomicidad del lote financiero.
- La revisión sintética también encontró campos exportados que el restaurador anterior descartaba: clasificación/detalle de movimientos, vínculo de conceptos y tarea en presupuestos, repartos por tarea, modos/fiabilidad/detención de obligaciones, marca de cobertura de metas y clasificación financiera de tareas. El candidato conserva esos campos cuando el esquema compatible los ofrece y valida referencias antes de reemplazar las filas. Estas correcciones aún requieren persistencia/publicación antes de usarse en el Site.
- Las entradas de auditoría incluidas son un archivo de referencia, no eventos para reejecutar. La restauración conserva la bitácora existente y añade un único evento `backup.restored` en el mismo lote financiero; no importa eventos históricos editables desde JSON.
- El exportador incluye colecciones de Compras con un máximo de 5,000 filas por tabla. Una colección que alcanza ese máximo puede estar truncada; el manifiesto de cobertura debe identificarla. El restaurador **no restaura Compras**. Si el archivo tiene filas en esas colecciones, la ruta de importación se detiene antes de reemplazar otras tablas. No se debe tratar el JSON como respaldo recuperable del catálogo/listas/carritos.
- Un restore de JSON reemplaza datos funcionales y no es una operación de consulta. El servicio financiero usa un lote D1 atómico, pero la ruta completa combina el restore del hogar y el financiero en lotes separados; no existe atomicidad global entre ambos. La recuperación completa sigue siendo una reconstrucción técnica, no una transacción única.

Las diferencias observadas de categorías fueron intencionales por separación de propietario; el recorte de auditoría fue un defecto de la antigua ruta de backup; la omisión de relaciones concepto–categoría fue un defecto del restaurador. Las correcciones locales se ensayaron con SQLite sintética, pero no están disponibles en producción hasta una publicación posterior.

## Verificaciones antes de una intervención

1. Abre este runbook primero. Comprueba si el cambio es aditivo, de código, de esquema o destructivo, y usa la copia acorde con ese alcance.
2. Genera un JSON nuevo en una sesión autenticada. Registra fecha, versión del Site, release/esquema conocidos y SHA-256, sin incluir IDs privados ni valores financieros en reportes compartidos.
3. Comprueba que el JSON se parsea, `version` y `coverage` son válidos, que sus conteos son plausibles y que cada colección alcanzada por un límite queda marcada como potencialmente truncada. Confirma el alcance por propietario; no combines filas de otras personas.
4. En una D1/SQLite local aislada que represente el esquema vigente, ensaya restauración, `integrity_check`, `foreign_key_check`, conteos y relaciones. Compara los indicadores necesarios antes y después usando datos sintéticos o un entorno autorizado y protegido; nunca copies datos privados a fixtures.
5. Revisa el DDL contra el manifiesto y confirma que el upgrade no elimina ni reescribe filas existentes. Conserva el archivo fuera del repo/TAR y protege su hash junto con el método y límites de recuperación.
6. Si el JSON alcanza el tope de una colección, omite datos esperados o el ensayo pierde relaciones, no lo describas como completo para esa operación. Detén solo el cambio cuya recuperación dependa de esa cobertura y documenta el hueco concreto.

La aceptación histórica incluye el JSON lógico del 2 de diciembre de 2026, SHA-256 `64fe4ce278a912280d39f3ca860211195b728bbfc1e7f5b7c10bb6ff0b56a09f` (197,844 bytes), probado en un destino aislado. Es evidencia de ese archivo y ensayo, no una copia actual ni una imagen nativa completa.

## Límites de recuperación

El JSON no restaura el esquema físico de D1, ledger nativo de migraciones, metadatos completos MCP, identidad/configuración de la instalación, propuestas, nonces, autorizaciones WebAuthn, autenticadores de privacidad, sesiones de privacidad, retos ni códigos de recuperación u otro estado interno excluido. Nunca incluyas estos secretos de autenticación en el respaldo lógico. La auditoría histórica no se reimporta; Compras no se restaura; las colecciones limitadas pueden estar truncadas. Una copia lógica puede permitir reconstruir determinadas filas, pero no restablece automáticamente continuidad operativa, autenticación ni el historial del host.

Cuando se habilite el bloqueo de privacidad, el propietario debe conservar dos passkeys independientes y los códigos de recuperación en un medio seguro ajeno al Site. Los códigos son de un solo uso y no aparecen en el respaldo. Si se pierden todos los autenticadores y códigos, este runbook no permite restablecer acceso mediante el JSON ni reutilizando credenciales MCP; debe seguirse una recuperación autenticada y específica del propietario.

No restaures en producción como parte de una prueba. Una restauración productiva exige una autorización específica para el reemplazo de datos, alcance, ventana, congelamiento de escrituras y plan de reconciliación. La autorización previa de una migración aditiva no es autorización para restaurar o destruir datos.

### Evaluación del esquema aditivo v20/v21

Un JSON lógico reciente puede respaldar la decisión de aplicar un cambio que solo agrega estructuras si su fecha, SHA-256, cobertura, conteos, relaciones y ausencia de truncamiento se verifican y si el DDL no modifica filas existentes. Esta conclusión es de alcance limitado: no equivale a un respaldo integral ni sirve como rollback de D1. El instalador del issue #56 agrega tablas, índices y triggers de distribución, y columnas nullable/defaulted; no reclasifica movimientos ni modifica saldos o el ledger. El rollback previsto es de código, dejando las adiciones instaladas.

Si el JSON incluye filas de Compras, el restaurador oficial lo rechaza antes de cambiar tareas u otras finanzas porque aún no puede reponer las colecciones Shopping. No elimines esas filas del archivo para simular un restore, no importes parcialmente datos reales y no declares que se ensayó una recuperación integral. Los tests de recuperación se ejecutan con fixtures sintéticos en SQLite; registran la limitación del restaurador y no sustituyen el respaldo productivo de Compras. Si la operación requiere cobertura de restauración completa, obtén una exportación nativa o diseña un procedimiento de recuperación de Compras antes de continuar.

## Recuperación ante incidente

1. Suspende la ruta de escritura afectada sin borrar ni sobrescribir la base; conserva el estado para diagnóstico.
2. Identifica el JSON más reciente que pasó las verificaciones anteriores y delimita las operaciones posteriores que podrían faltar.
3. Restaura primero en una base aislada, en la versión de esquema compatible. Comprueba integridad, relaciones y las invariantes del módulo afectado.
4. Antes de cualquier restauración productiva, obtén autorización específica y presenta qué entidades se reemplazarán, qué no se recupera, el riesgo de atomicidad entre hogar y finanzas, y cómo se reconciliarán las operaciones posteriores.
5. Después de restaurar de forma autorizada, compara indicadores de negocio y concilia contra la auditoría existente y fuentes externas; no reproduzcas acciones financieras a ciegas.

`tests/logical-backup.test.ts` prueba en memoria el filtrado por propietario (incluidas categorías), los 100 eventos de la lectura normal frente a la exportación completa, el aviso de colecciones de Compras al límite, 49 relaciones, conservación de campos financieros exportados, validación de referencias, atomicidad del lote financiero y bloqueo de un JSON con filas de Compras. El archivo `tests/recovery-rehearsal.test.mjs` sigue cubriendo la recuperación aislada histórica. Ninguna de estas pruebas se conecta a producción.

## Preparación aditiva de privacidad v21→v25 — 11 de diciembre de 2026

El respaldo lógico v2 del 11 de diciembre documentado arriba se verificó para #48/#59; no es un respaldo físico ni demuestra recuperación completa de D1. No hubo cambios productivos de datos o esquema después de su exportación en esta preparación. Antes de DDL, volver a comprobar su vigencia conforme al runbook y repetir/confirmar la recuperación compatible aislada si cambian las entradas. El archivo no contiene el esquema físico ni passkeys, sesiones, desafíos o códigos de privacidad; esos autenticadores no se recuperan desde ese archivo.

Las migraciones candidatas `0022`–`0025` solo agregan tablas e índices de privacidad y no insertan ni alteran filas financieras o de negocio. El instalador v21→v25 pasó una prueba sintética de aplicación atómica, reintento y preservación. El rollback previsto tras una eventual instalación autorizada es de código únicamente; las tablas/índices se conservan y no se ejecutan `DROP`, migraciones inversas ni restauración. No se ejecutó DDL productiva ni se cambiaron datos en esta preparación. Antes de activar bloqueos, el propietario debe probar físicamente dos autenticadores y la recuperación con códigos en un navegador/dispositivo real, mantenerlos fuera del Site y confirmar una alternativa WebAuthn para equipos sin biometría.

### Preparación sintética adicional de notificaciones v21→v26 — 11 de diciembre de 2026

La candidata local #59 extiende de forma aditiva el manifiesto v25 de privacidad con `0026_issue59_internal_notifications.sql`. La aplicación, el reintento idempotente, la preservación de datos sintéticos y las comprobaciones de recuperación del recorrido v21→v26 pasaron en D1/SQLite aislada; los avisos no ejecutan escrituras de negocio. No se aplicó DDL en el Site. El respaldo del 11 de diciembre documentado arriba es lógico y limitado, especialmente porque Compras no se restaura. Antes de instalar v26 se debe comprobar que sigue vigente conforme al runbook y obtener autorización humana de DDL; si ya no está vigente o hubo cambios productivos, solicitar una nueva exportación.
