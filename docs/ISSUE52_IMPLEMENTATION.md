# Issue #52 · Reclasificación de movimientos por MCP

## Estado vigente · 9 de diciembre de 2026

La corrección #52 forma parte del código de Sites vigente en v84. La sincronización GitHub actualiza el código y su documentación, sin reclasificar movimientos, tocar datos financieros, cambiar el flujo R2 ni modificar la autorización WebAuthn.



Fecha de trabajo: 2026-12-04. La corrección se publicó originalmente en v78 y forma parte del código vigente v84. La sincronización de su código y documentación se incorpora en el PR del issue #61.

## Causa raíz

`finance.transaction.review_legacy` sirve para completar la clasificación de movimientos históricos cuyo `concept_id` está vacío. Su implementación rechazaba con un `Error` genérico un movimiento que ya tenía concepto, aunque la sustitución fuera válida. El motor de propuestas solo convertía errores de referencia y una clase limitada de validaciones a errores tipados; por eso ese rechazo conocido llegaba al transporte MCP como `internal_error`.

## Solución

Se conserva `review_legacy` para el saneamiento legado y se añade la acción `finance.transaction.reclassify` al catálogo de acciones que acepta `prepare_change_plan`. No es una herramienta MCP independiente: se envía como `kind` dentro de una propuesta normal, con revisión del diff y autorización R2 existente.

La acción opera sobre un gasto confirmado del propietario. Exige un concepto existente y activo, una partida de gasto válida y una relación concepto–partida activa. `categoryId` y `detail` son opcionales; si se omiten, conserva sus valores actuales. Un movimiento idéntico ya revisado es un no-op. Referencias ausentes o ajenas se presentan como no encontradas; partidas o conceptos incompatibles, archivados o no relacionados producen errores de validación tipados.

La escritura modifica únicamente partida, concepto, detalle, estado de revisión y marca temporal. No crea movimientos ni cambia importes, cuentas, fechas, comisiones, impuestos, estado confirmado, ocurrencia de obligación, tarea, proyecto, meta o consumos de reserva. La propuesta incluye el mes y la diferencia de atribución histórica por identificador; los resúmenes y saldos se calculan de nuevo desde las relaciones persistentes. El cambio y su fila de auditoría con valores anteriores y posteriores se aplican en el mismo lote atómico.

La interfaz web conserva su ruta preexistente `finance.transaction.update_amount`; no se le agregó un acceso visual nuevo. La nueva acción MCP se rechaza tanto en `/api/action` como en el servicio de dominio cuando no se ejecuta dentro del contexto del motor de propuestas, para impedir que una llamada directa omita la propuesta. La ruta web existente valida que el concepto esté activo y relacionado con una partida de gasto, pero mantiene su semántica de edición financiera ya existente.

## Esquema y despliegue

La acción usa el esquema existente y forma parte del código productivo v84. No requiere DDL ni migración para esta sincronización. El estado de release, los pines y la autorización WebAuthn se consultan únicamente por el procedimiento privado de Sites; no se publican datos de ejecución ni hashes de artefactos privados.

La sincronización a GitHub no realiza reclasificaciones, no crea movimientos y no cambia importes, cuentas o datos financieros. La acción permanece detrás del flujo MCP de propuestas y su autorización existente.

## Validación sintética

- Issue #52: 8/8 pruebas aprobadas, incluyendo `tools/list`/`tools/call` contra el transporte MCP, propuesta R2, aprobación WebAuthn sintética, commit, replay idempotente, auditoría, atomicidad, conflictos y rechazo del acceso directo fuera del motor de propuestas.
- Regresión #39/#44: 8/8 pruebas aprobadas.
- Matemática financiera: 14/14 aprobadas.
- Suite MCP aislada: 234/234 aprobadas.
- TypeScript, validación del manifiesto/esquema, build y `verify:worker`: aprobados. El Worker se probó en loopback con certificado sintético, D1 temporal y datos ficticios.
- Smoke test productivo de `prepare_change_plan`: acción reconocida; referencias sintéticas inexistentes rechazadas; staging antes/después 0; sin escrituras financieras ni DDL.

Las pruebas sintéticas confirman que la acción modifica la atribución por partida/concepto, conserva los demás campos financieros y genera una auditoría atómica. La sincronización no ejecuta la acción sobre datos productivos.

## Uso futuro

Para una reclasificación futura, enviar por prepare_change_plan una acción finance.transaction.reclassify con id, conceptId, categoryId opcional y detail opcional; inspeccionar el diff y continuar por el flujo normal de autorización y commit del release actual. Ningún movimiento real se modificó durante esta sincronización.
