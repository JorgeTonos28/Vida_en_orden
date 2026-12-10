# Issue #52 · Reclasificación de movimientos por MCP

Fecha de trabajo: 2026-12-04. Esta corrección es Sites-first; quedó publicada en el Site original como v78. La sincronización con GitHub sigue pendiente.

## Causa raíz

`finance.transaction.review_legacy` sirve para completar la clasificación de movimientos históricos cuyo `concept_id` está vacío. Su implementación rechazaba con un `Error` genérico un movimiento que ya tenía concepto, aunque la sustitución fuera válida. El motor de propuestas solo convertía errores de referencia y una clase limitada de validaciones a errores tipados; por eso ese rechazo conocido llegaba al transporte MCP como `internal_error`.

## Solución

Se conserva `review_legacy` para el saneamiento legado y se añade la acción `finance.transaction.reclassify` al catálogo de acciones que acepta `prepare_change_plan`. No es una herramienta MCP independiente: se envía como `kind` dentro de una propuesta normal, con revisión del diff y autorización R2 existente.

La acción opera sobre un gasto confirmado del propietario. Exige un concepto existente y activo, una partida de gasto válida y una relación concepto–partida activa. `categoryId` y `detail` son opcionales; si se omiten, conserva sus valores actuales. Un movimiento idéntico ya revisado es un no-op. Referencias ausentes o ajenas se presentan como no encontradas; partidas o conceptos incompatibles, archivados o no relacionados producen errores de validación tipados.

La escritura modifica únicamente partida, concepto, detalle, estado de revisión y marca temporal. No crea movimientos ni cambia importes, cuentas, fechas, comisiones, impuestos, estado confirmado, ocurrencia de obligación, tarea, proyecto, meta o consumos de reserva. La propuesta incluye el mes y la diferencia de atribución histórica por identificador; los resúmenes y saldos se calculan de nuevo desde las relaciones persistentes. El cambio y su fila de auditoría con valores anteriores y posteriores se aplican en el mismo lote atómico.

La interfaz web conserva su ruta preexistente `finance.transaction.update_amount`; no se le agregó un acceso visual nuevo. La nueva acción MCP se rechaza tanto en `/api/action` como en el servicio de dominio cuando no se ejecuta dentro del contexto del motor de propuestas, para impedir que una llamada directa omita la propuesta. La ruta web existente valida que el concepto esté activo y relacionado con una partida de gasto, pero mantiene su semántica de edición financiera ya existente.

## Esquema y despliegue

No se requiere migración: el contrato usa los campos y relaciones de MCP v18 ya instalados. `verify:schema` confirma manifiesto v18 y que Drizzle no genera cambios. No se ejecutó DDL ni se modificaron datos financieros productivos.

La fuente remota se reabrió con el helper oficial y se confirmó que la punta `0d0c8391dbd5d9d651c37b3239c24200a1cd9cd7` contiene íntegramente el código probado en `49e1a1d5606f79045a8871bfbc7f3aa31ec2419c`; la única diferencia entre ambas puntas era `.openai/sites-sync-state.json`. Se compiló una vez desde `0d0c839…` y se publicó en v78. La versión anterior v77 permanece disponible para rollback.

El paquete local `existing-site-code-only` tuvo SHA-256 `85d07bff982e72567bbfed03f439180bf4b630842627c2293641c7b09e273a83`; Sites registró el artefacto como `sha256:9d56c1c6d14869d58572bf947113b16690c683bc69a356299fc7974671e3639c` (242 archivos). El paquete contiene el Worker y el manifiesto del binding `DB`; no contiene `drizzle/`, SQL, `node_modules`, archivos de entorno ni el registro privado. El Worker incluye el mismo SHA que la fuente y el pin de ejecución privado.

Tras el deployment, MCP confirma esquema v18 y metadatos listos, `releaseMatches=true` y `productionExecutionReady=true`. El grant R1/R2 del release anterior no se reutiliza: `renewalRequired=true` y `businessWritesEnabled=false` hasta que el propietario complete WebAuthn personalmente. Solo se actualizó `MCP_PRODUCTION_EXECUTION_RELEASE_ID` al SHA exacto del build; las compuertas y demás credenciales se conservaron. La acción ya está disponible como `kind` dentro de `prepare_change_plan`; no es un método MCP nuevo. Una prueba productiva segura con IDs sintéticos inexistentes devolvió `reference_not_found` y dejó staging en cero, sin tocar registros financieros.

## Validación sintética

- Issue #52: 8/8 pruebas aprobadas, incluyendo `tools/list`/`tools/call` contra el transporte MCP, propuesta R2, aprobación WebAuthn sintética, commit, replay idempotente, auditoría, atomicidad, conflictos y rechazo del acceso directo fuera del motor de propuestas.
- Regresión #39/#44: 8/8 pruebas aprobadas.
- Matemática financiera: 14/14 aprobadas.
- Suite MCP aislada: 234/234 aprobadas.
- TypeScript, validación del manifiesto/esquema, build y `verify:worker`: aprobados. El Worker se probó en loopback con certificado sintético, D1 temporal y datos ficticios.
- Smoke test productivo de `prepare_change_plan`: acción reconocida; referencias sintéticas inexistentes rechazadas; staging antes/después 0; sin escrituras financieras ni DDL.

La suite sintética confirma que los totales, saldo de cuenta, impuesto y comisiones agregados no cambian; sí cambia la atribución por partida/concepto del gasto reclasificado. El reporte existente agrupa la comisión con la partida del movimiento aunque `fee_category_id` permanece intacto, por lo que una vista desglosada por partida puede reflejar ese comportamiento existente. Esta corrección no lo cambia.

## Uso futuro

Después de renovar WebAuthn para v78, enviar por `prepare_change_plan` una acción `finance.transaction.reclassify` con `{ id, conceptId, categoryId?, detail? }`; inspeccionar el diff/impacto y continuar por el flujo normal de autorización y commit. El movimiento real de gasolina que motivó el issue no se ha reclasificado; requerirá una autorización y verificación funcional independientes. GitHub y el issue público permanecen sin cambios.
