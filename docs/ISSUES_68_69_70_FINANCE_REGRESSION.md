# Revisión y correcciones de los issues #68, #69 y #70

## Fuente y límites de esta revisión

La fuente activa es el repositorio privado de Sites. La rama publicada y la fuente remota estaban en el mismo commit de la versión v106 al iniciar esta revisión; GitHub `main` no se tomó como fuente de implementación. Se leyeron completos los tres issues y sus criterios de aceptación.

Esta candidata cambia código y pruebas sintéticas. No añade migraciones, no ejecuta DDL/DML en producción y no publica el Site. La aclaración `scopeSemantics` v2 del issue #67 se conserva.

## #68 — Revisión presupuestaria de tareas

### Estado encontrado

El flujo ya usaba una acción de dominio para UI y MCP, y mantenía asignaciones por tarea enlazadas a partidas. El cálculo de revisión mezclaba la desviación del estimado con la asignación presupuestaria y no comparaba de forma fiable la porción histórica con el gasto confirmado del mes. Eso permitía avisos al reprogramar dentro del mismo mes y podía sugerir una asignación nueva aunque el presupuesto de la partida ya estuviera comprometido por otras tareas.

### Corrección

- La reprogramación dentro del mismo mes conserva la asignación y no crea por sí sola una alerta.
- La desviación entre estimado y gasto se conserva como información histórica; la cobertura y el remanente se determinan por mes, espacio y gasto confirmado.
- Los gastos distribuidos se atribuyen a la tarea de cada línea; el impuesto de recarga se atribuye solo a la tarea del encabezado. Movimientos anulados y cargos ajenos no aumentan el gasto de la tarea.
- La revisión recalcula únicamente asignaciones existentes. Exige el conjunto completo, rechaza IDs duplicados, verifica cobertura por mes y no permite consumir la porción de otra tarea. No aumenta el total de la partida ni duplica sus compromisos.
- El ajuste de UI y la propuesta MCP siguen `finance.task_budget.adjust` en el servicio de dominio. La ejecución conserva transacción atómica, revisión, auditoría e idempotencia del motor MCP.
- El modal deja claro que el estimado es referencia histórica y muestra el total de partida, las otras porciones y el remanente no vinculado.

### Validación

La cobertura sintética incluye reprogramación en el mismo mes, mes/categoría/espacio desactualizados, ejecución confirmada y distribuida, gasto mayor al estimado, porciones compartidas, insuficiencia de presupuesto, ajuste MCP, rechazo de duplicados y conservación del total de partida. Ver resultado consolidado en `CURRENT_STATE.md`.

## #69 — Cobertura histórica de obligaciones pagadas

### Estado encontrado

`calculateCommitments` descartaba una obligación inactiva antes de incorporar los pagos confirmados de su ocurrencia. Al cerrar una obligación de pago único, podía desaparecer la cobertura del mes, aunque permanecieran la ocurrencia pagada y el movimiento. La ruta MCP de lectura también pedía solo ocurrencias vencidas en el mes y podía omitir una obligación pagada anticipadamente.

### Corrección

- Los pagos confirmados siguen perteneciendo al mes del movimiento y la ocurrencia pagada mantiene su cobertura histórica en ese período.
- El remanente pendiente se proyecta solo para ocurrencias activas del período de vencimiento. Una obligación única cerrada no se reactiva ni crea reservas futuras.
- La lectura de presupuesto incluye ocurrencias vencidas en el mes o con pagos confirmados dentro del mes. No crea movimientos ni modifica el estado de la obligación.
- La operación financiera compartida continúa actualizando ocurrencia y movimiento una sola vez; la protección de reintento MCP y la auditoría no cambian.
- La suite cubre modalidad fija y variable, pago total y parcial, cancelación sin pago, recurrentes, fecha de pago y paridad entre las proyecciones de UI/MCP.

### Diagnóstico de producción, solo lectura

El diagnóstico del Site personal se realizó en modo de solo lectura. Los detalles de sus asignaciones, obligaciones y movimientos se conservaron en un registro privado y no se incluyen en esta documentación pública. No se cambió ninguna asignación productiva como parte de la corrección de código.

## #70 — Excepciones ACH por origen y destino

### Estado encontrado

La función de resolución ya admitía excepciones de banco de destino, tarifa predeterminada de origen y fallback global, con `??` para distinguir una tarifa configurada en cero. El defecto estaba en rutas que invocaban esa lógica sin IDs bancarios resueltos de forma consistente y en cómo se identificaba el banco histórico frente a cambios posteriores en la ficha de cuenta.

### Corrección

- Se resuelven bancos por ID o por nombre normalizado para cuentas heredadas sin `bank_id`.
- Gastos externos por transferencia, transferencias internas, pago de obligaciones y edición usan la misma precedencia de tarifas, incluidos valores cero explícitos.
- Los movimientos guardan instantáneas de los bancos y de los términos aplicados. Editar solo el importe conserva la tasa histórica; cambiar explícitamente la modalidad vuelve a resolver la regla vigente.
- Cambiar el banco de una cuenta preserva la instantánea de movimientos anteriores; solo las operaciones nuevas usan la ficha actualizada.
- Las pruebas cubren banco origen/destino, fallback, cero explícito, nombres con diferencias de formato, espacios distintos, pago de obligación y edición.

### Diagnóstico de producción, solo lectura

La configuración permite mantener cargos bancarios separados cuando el banco los registra como movimientos propios. No se consolidaron ni recalcularon comisiones históricas; los datos por instalación se excluyen de este documento.

## Seguridad, datos y pendientes

- No se modificaron cuentas, movimientos, obligaciones, asignaciones ni saldos reales.
- La revisión de integridad no requiere saneamiento productivo para #68; cualquier diagnóstico vinculado a una instalación se conserva de forma privada.
- No se aplicaron migraciones ni se alteró el manifiesto D1.
- Los tests de aislamiento, staging de propuestas, riesgo R1/R2/R3, verificación WebAuthn, atomicidad y compatibilidad existentes deben permanecer aprobados.
- Los registros específicos de compensación y comisión se identifican únicamente en la lectura privada del propietario; no se copian a issues públicos ni a datos de prueba.
- Los ajustes provisionales de #69 y la comisión manual de #70 requieren revisión individual y autorización antes de cualquier saneamiento productivo.
- GitHub se mantiene separado de la fuente Sites hasta una reconciliación Sites-first expresamente autorizada.

## Resultado de validación local

- Suite completa: 461 pruebas aprobadas, cero fallos.
- Pruebas de finanzas: 19/19; MCP y dominio financiero: 278/278; auditoría de fuente: 4/4; recuperación lógica y ensayo: 14/14.
- TypeScript aprobado; ESLint aprobado sin errores y con cuatro advertencias previas de componentes declarados sin uso.
- `verify:schema` aprobado: manifiesto v31, 512 pasos y 435 objetos; Drizzle no generó cambios y no se ejecutó DDL.
- Escaneo de los 22 archivos modificados fuera de `.openai/`: cero hallazgos de datos privados.
- El build y las verificaciones de Worker/Sites/upgrade se ejecutarán desde el commit final exacto antes de guardar la candidata.
