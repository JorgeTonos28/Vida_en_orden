# Compras — auditoría de preparación para producción

## Estado vigente · 9 de diciembre de 2026

Compras está publicado en v84 sobre el esquema D1 v19 previamente instalado. Los issues #31, #58 y #60 están cerrados. El propietario confirmó la clasificación de 128 productos en 22 categorías y la prueba táctil de #60 desde un teléfono. Los datos reales no se incluyen en este repositorio. Este documento conserva ensayos y decisiones históricas de preparación; no se requiere reinstalar el esquema ni desplegar otra versión para esta sincronización.



Fecha de auditoría original: 5 de diciembre de 2026. Las secciones de preparación describen ensayos históricos, no el estado operativo vigente.

> **Estado posterior:** el propietario confirmó que Compras se publicó en v82 y D1 v19 se instaló correctamente el 5 de diciembre de 2026. Este informe es el expediente previo a la instalación; los párrafos que dicen “candidata”, “no autorizada”, “v81/v18” o enumeran pasos por ejecutar son históricos y no representan el estado actual. No repitas el despliegue ni la migración. Verifica el estado en vivo antes de una nueva operación productiva.

## Resultado ejecutivo

El salto de un Site existente con D1 v18 al esquema de Compras v19 quedó ensayado localmente y reveló dos defectos de transición que ya fueron corregidos: el instalador rechazaba como incompatibles las nuevas tablas de negocio y la aplicación podía consultar tablas ausentes entre la publicación de código y la instalación del esquema. La aplicación ahora mantiene Compras deshabilitado hasta encontrar las 42 tablas y el marcador v19 con la huella exacta; la instalación debe completar primero su lote DDL y luego su lote de marcador/auditoría.

La auditoría original se ejecutó antes de la publicación; sus referencias a candidata/v81/D1 v18 son históricas y quedaron supersedidas por v84/D1 v19. Los resultados de prueba de este informe siguen describiendo el ensayo sintético de esa fecha, no una inspección productiva actual.

## Evidencia y límites

| Afirmación | Evidencia |
|---|---|
| La implementación #31 forma parte de la fuente productiva v84. | Confirmado por el estado vigente de Sites; los identificadores privados de commits se conservan en el registro Sites-first privado. |
| El informe previo observó v81 / D1 v18. | Estado histórico heredado del registro de esa auditoría; supersedido por la confirmación posterior de Site v82 / D1 v19. |
| El instalador acepta la transición sintética v18→v19 sin alterar datos financieros. | `tests/mcp-schema-installer.test.ts`: esquema heredado, filas/cálculos financieros sintéticos, fallo DDL inyectado, reintento, FKs, marcador y repetición idempotente. |
| El manifiesto v19 está generado y coincide con las migraciones. | `npm run verify:schema`: 381 pasos, 347 objetos, huella `0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94`; no aplicó migraciones. |
| Los datos y operaciones reales de la instalación permanecen intactos. | No fueron consultados durante esta auditoría; no se deben inferir de las pruebas sintéticas. |

### Verificaciones ejecutadas

| Verificación | Resultado |
|---|---|
| MCP completo (SQLite y D1/Workerd sintéticos) | `npm run test:mcp`: **251/251** aprobadas, incluidas propuestas/aprobaciones, idempotencia, persistencia, importación, factura y conciliación. |
| Flujos Compras y esquema | 73/73 pruebas focalizadas aprobadas; cubren catálogo, listas y carrito espontáneo, edición/precios/impuestos, sustituciones, factura y transición v18→v19. |
| Finanzas, recuperación y bitácora | `test:finance` 14/14, `test:recovery` 4/4 y `test:audit` 4/4 aprobadas. |
| Worker y transición Sites sintética | `verify:worker` y `verify:sites` aprobados. La prueba de Sites parte de v18, instala con el Worker compilado y verifica lecturas anteriores y del módulo. |
| Upgrade, TypeScript, lint y build | `verify:upgrade`, `tsc --noEmit` y `build` aprobados; lint sin errores y cuatro avisos preexistentes en `components/v2-modules.tsx`. |
| Integridad del SQL 0019 | 21 tablas de negocio, 21 staging, 109 índices, 63 triggers; 32 FKs, cero infracciones y `integrity_check=ok` en SQLite sintética. No hubo datos semilla ni DDL productivo. |
| Inspección visual | Preview local de escritorio: la tarjeta de preparación aparece en Compras y el resto de la navegación sigue disponible. No se pudo fijar un viewport táctil/móvil en el navegador habilitado. |

La lista de pruebas queda asociada al checkout de auditoría y no se repitió en esta actualización documental. La instalación de D1 v19 fue una operación productiva anterior; esta sincronización no la repite.

El `EXPLAIN QUERY PLAN` sobre SQLite sintética seleccionó los índices previstos para listas, sesiones, historial por presentación/tienda/sucursal y particiones staging. La búsqueda de catálogo usa el índice propietario/categoría para filtrar propietario y ordena hasta el límite de 500 candidatos con un B-tree temporal; se mantiene acotada y no justifica añadir otro índice al esquema antes de observar volúmenes reales. No se hizo benchmark con datos productivos.

## Auditoría de `0019_bizarre_sister_grimm.sql`

La migración solo agrega objetos: 21 tablas de Compras, 21 tablas de staging MCP, 109 índices y 63 triggers de revisión. No incluye `DROP`, `UPDATE`, `DELETE`, backfill ni inserts de productos, tiendas, tasas o precios. En SQLite sintética, las 21 tablas de negocio contienen 32 claves foráneas; `PRAGMA foreign_key_check` devolvió cero infracciones e `integrity_check` devolvió `ok`.

### Propósito de las tablas

| Grupo | Tablas | Propósito |
|---|---|---|
| Catálogo | `shopping_products`, `shopping_brands`, `shopping_variants`, `shopping_presentations`, `shopping_categories`, `shopping_terms`, `shopping_term_links` | Mantener por separado producto genérico, marca, variante/destinatario, presentación vendible, categoría de Compras y etiquetas/alias/preferencias con su vínculo al nivel correcto. |
| Tiendas y ubicaciones | `shopping_establishments`, `shopping_branches`, `shopping_aisles`, `shopping_locations`, `shopping_tax_rules` | Separar cadenas de sucursales, horarios y zonas por sucursal, asignación de ubicación y tratamientos tributarios configurables con vigencia/fuente. |
| Planificación y compra | `shopping_lists`, `shopping_list_items`, `shopping_sessions`, `shopping_session_items` | Conservar lo previsto y lo comprado por separado, incluidas compras espontáneas, cantidades parciales, sustituciones y contexto de sucursal. |
| Precios e invoices | `shopping_price_observations`, `shopping_receipts`, `shopping_receipt_lines` | Guardar observaciones de precio no destructivas y conciliaciones de factura con texto original, líneas y resolución humana. |
| Integración e idempotencia | `shopping_finance_links`, `shopping_import_batches` | Vincular una factura a movimientos existentes sin crear otro gasto; registrar importaciones por clave de origen y huella de entrada. |
| Propuestas MCP | Una `mcp_stage_shopping_*` por cada tabla de negocio | Retener el delta de una propuesta separadamente hasta aprobación y commit del motor MCP. Claves primarias compuestas por propuesta e ID, e índices de partición por propuesta. |

Las 63 triggers son tres por cada tabla de negocio (insert/update/delete): incrementan `mcp_installation.business_revision` para invalidar propuestas preparadas contra un estado anterior. No se crean triggers en staging, porque preparar/revisar una propuesta no constituye una escritura de negocio.

Los índices cubren unicidad de nombres normalizados y relaciones de propietario, recorrido de listas/carritos por estado y orden, búsqueda por producto/presentación, historial por presentación/tienda/sucursal/fecha, sucursales y pasillos por establecimiento, líneas de factura por recibo/estado y particiones MCP. Los índices únicos `(owner_id,id)` son redundantes con la unicidad global del ID para identidad, pero ofrecen una ruta compuesta para consultas de propietario e integridad entre filas del mismo dueño. Las observaciones de precio conservan múltiples fechas intencionalmente; los precios no se sobrescriben.

La deduplicación exacta está protegida por índices únicos en nombres normalizados, sucursales, términos, presentaciones, lotes de importación, huellas de factura y número de línea por factura. La coincidencia aproximada queda en propuesta/revisión de aplicación: no se impone una unicidad que fusione por error variantes o presentaciones. Los movimientos financieros vinculados son únicos por transacción y propietario; una factura puede tener varios vínculos/pagos.

Las claves foráneas protegen entidades con relaciones estables (producto/marca/variante/presentación, lista/sesión/línea, sucursal/zona y vínculo financiero). Los vínculos polimórficos de etiquetas/ubicaciones y los identificadores de establecimientos mantienen validación de dominio porque el destino depende de `entity_type` o de una cadena configurada. No hay cascadas de borrado: se conserva el historial y las eliminaciones accidentales no lo borran automáticamente. La aplicación valida propietario en cada acción; D1 no implementa RLS ni claves foráneas compuestas por propietario, por lo que esa garantía también depende de las validaciones server-side owner-only.

### Compatibilidad y recuperación

El instalador inspecciona las estructuras existentes y solo admite como nuevas las tablas de Compras declaradas por el archivo fijo `0019`; el resto de tablas requeridas sigue siendo una condición estricta. Un objeto homónimo con columnas o definición incompatibles bloquea la instalación. El navegador no provee SQL ni nombres de tablas.

La ruta de instalación en Site existente usa lotes D1 en orden: el lote DDL crea los objetos faltantes y asegura `mcp_installation`; una inspección valida el manifiesto; un segundo lote escribe el marcador v19 y la auditoría. El primer lote es atómico bajo D1. Si el lote del marcador falla, las tablas aditivas permanecen, pero la UI y MCP mantienen Compras no disponible porque el marcador no coincide; al reintentar el instalador, vuelve a verificar y completa el marcador sin reejecutar DDL ya presente. Las pruebas inyectan fallos en ambos lotes.

No hay reversión automática de DDL. La recuperación ordinaria es regresar el código a v81 y conservar las tablas vacías aditivas; **no** ejecutar `DROP`, reponer un backup lógico sobre D1 productiva ni asumir que revertir el Site deshace el esquema. Restaurar una D1 exige un procedimiento separado autorizado y una copia cuya integridad/alcance se haya validado.

La prueba `verify:upgrade` completó la cadena sintética de 23 migraciones y comprobó preservar filas/cálculos, rollback de migración fallida, repetición idempotente y ausencia de semillas de Compras. El harness de Worker/D1 no ofrece `PRAGMA integrity_check`; por eso el ensayo de upgrade verificó integridad del SQLite exportado y no acredita la integridad de una D1 productiva.

## Issue #54 — registro histórico de la auditoría previa

La observación sobre estado y comentarios corresponde a la auditoría anterior y no debe tratarse como información vigente. El propietario confirmó que el issue continúa abierto y que su causa raíz se atenderá por separado. La política de respuesta actual está en `AGENTS.md` y `SITES_GITHUB_SYNC.md`; no dupliques comentarios ni investigues de nuevo el incidente desde este checklist histórico.

## Procedimiento productivo propuesto (histórico, completado)

La siguiente secuencia documentó la preparación previa. El propietario confirmó después la publicación v82 y la instalación D1 v19. No la repitas para volver a instalar Compras; conserva los controles como referencia para futuras migraciones.

El orden conserva primero el código compatible, después el DDL, y al final la habilitación funcional:

1. **Preflight:** comprobar en una ruta segura la fuente remota, el SHA funcional, estado real del Site y D1, binding `DB`, identidad owner-only, release anterior recuperable, `existing-site-code-only` y gates de escritura actuales. Reabrir el artefacto guardado y verificar SHA de fuente, SHA embebido y archivo final; no empacar `drizzle/` ni cambiar `d1_migrations`.
2. **Seguridad:** antes de acceder al Site, obtener confirmación de contención/mitigación de #54 por un mecanismo oficial que solo devuelva estado sanitizado. Si no hay ruta segura, detener solo las operaciones de Site y escalar al soporte/propietario de Sites; no intentar leer el secreto para comprobarlo.
3. **Respaldo (criterio histórico):** el plan previo prefería un bookmark/exportación nativa. La política vigente no la exige como única alternativa para un cambio aditivo: si Sites no ofrece exportación nativa, sigue `MCP_BACKUP_RECOVERY.md`, genera un JSON reciente, verifica cobertura y restore sintético, y documenta su riesgo residual. Esa aceptación no cubre recuperación destructiva ni hace que el JSON sea una imagen completa de D1. No cargues datos financieros reales en fixtures ni en una D1 sintética.
4. **Autorización previa (completada después):** la autorización separada para publicar código e instalar v19 fue otorgada y ejecutada conforme al procedimiento oficial, según confirmó el propietario. Mantén los gates separados para futuras operaciones; esta línea describe el estado previo al despliegue.
5. **Código primero:** construir una sola vez desde el SHA final autorizado, con `MCP_BUILD_RELEASE_ID` idéntico al SHA, modo `existing-site-code-only`, mismo Site y binding `DB`. Guardar/publicar por Sites oficial. Entre publicación e instalación, el panel de Compras muestra estado de preparación; los demás módulos siguen operativos y MCP responde `migration_required` para lecturas/escrituras de Compras. Un release nuevo requiere nuevo pin exacto y no reutiliza WebAuthn anterior.
6. **Diagnóstico e instalación:** propietario autenticado abre `/admin/mcp-schema` y ejecuta GET de inspección. Verificar manifiesto v19/huella exacta, ausencia de conflictos y únicamente pasos esperados de 0019. Confirmar el formulario explícito owner-only, origen HTTPS, CSRF y huellas mostradas; enviar POST de instalación. No ejecutar SQL manual ni usar la cadena Drizzle nativa en el Site existente.
7. **Verificación:** volver a inspeccionar hasta `ready=true` y marcador v19. Confirmar 21 tablas y 21 tablas de staging, 109 índices nuevos y 63 triggers; revisar FKs, auditoría y lecturas MCP. Comparar cuentas, transacciones, obligaciones, presupuestos y vistas contra el preflight. Confirmar que no haya productos/tiendas/horarios/tasas sembrados y que las escrituras MCP sigan cerradas hasta su autorización independiente.
8. **MCP/WebAuthn:** comprobar catálogo/herramientas y respuestas de lectura desde la versión publicada por un canal seguro. Si el release cambia, completar el enrolamiento/renovación WebAuthn que requiera el mecanismo oficial antes de habilitar R1/R2; R3 sigue requiriendo aprobación individual. La instalación del esquema por sí sola no autoriza acciones de negocio.
9. **Lista inicial:** preparar su importación como propuesta aparte con vista previa, deduplicación, texto original, cantidades/precios/tasas/desconocidos nulos y clave idempotente. Ejecutar solo después de una autorización específica de importación.
10. **Fallo:** si GET detecta conflicto, no instalar. Si falla DDL, confirmar que el lote se revirtió y volver a inspeccionar. Si falla el marcador, mantener Compras cerrada y reintentar el instalador tras comprobar objetos/auditoría. Si falla Worker o UI, volver el código a la versión productiva anterior disponible manteniendo esquema aditivo; detener toda escritura y no borrar objetos. Si hay daño de datos, preservar el bookmark previo/posterior, determinar el intervalo de escrituras afectado y solicitar autorización separada para restore in-place o reconstrucción; revertir Worker por sí solo no deshace DDL.

## QA móvil — registro posterior al despliegue

Después de publicar v84, el propietario confirmó que probó en su teléfono el comportamiento táctil de #60. La prueba automatizada de este informe sigue siendo local/sintética; la validación táctil real del propietario está completa.

## Operaciones posteriores independientes

- La importación real de la lista preliminar requiere vista previa y aprobación autenticada independiente.
- Las tasas/fuentes, precios, sucursales, direcciones y horarios reales deben confirmarse antes de guardarlos.
- La instalación de esquema no habilita por sí sola escrituras MCP; estas dependen de los gates y aprobaciones vigentes.
- Cualquier cambio de código posterior requiere fuente privada guardada y verificada; si modifica el Worker, requiere publicación, pin y renovación WebAuthn cuando Sites lo exija.
