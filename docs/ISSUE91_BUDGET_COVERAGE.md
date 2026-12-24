# #91 — Cobertura presupuestaria por concepto

## Causa confirmada en la línea base v116

`lib/finance-math.ts::calculateCommitments` calculaba por categoría:

```text
max(presupuesto base de categoría, provisión de obligaciones de categoría)
+ presupuestos adicionales + metas cubiertas
```

La operación trataba la categoría como si fuera una sola bolsa. No tenía una referencia explícita entre obligación y concepto, aunque las asignaciones y los movimientos ya podían conservar esos IDs. Por eso una base destinada a un concepto podía compensar obligaciones distintas de la misma categoría. La UI, `v2StateFor`, disponibilidad financiera y lecturas MCP heredaban el mismo cálculo; no era una divergencia aislada de color o presentación.

La causa no se extiende automáticamente a todos los indicadores en el mismo importe. El cálculo de compromisos alimenta el presupuesto efectivo, el remanente presupuestario y `committedMinor`; de ahí derivan `uncommittedMinor` y `afterIncomeMinor`. El saldo líquido se calcula aparte a partir de saldos iniciales y movimientos confirmados, por lo que esta corrección de cálculo no cambia saldos bancarios. El flujo de caja proyectado conserva su propia secuencia de vencimientos y movimientos.

## Regla de la candidata

La cobertura se calcula en bolsas separadas por período, propietario (filtrado por el servicio), categoría, espacio y concepto:

```text
presupuesto efectivo por bolsa
= asignaciones base y adicionales
+ provisión de obligaciones elegibles
- cobertura elegible ya contenida en asignaciones
+ aportes de metas cubiertas, presentados por separado en el saldo restante
```

- Una asignación con concepto solo cubre obligaciones del mismo concepto, categoría, espacio y período.
- Una asignación adicional puede cubrir una obligación si cumple los mismos vínculos explícitos; la elegibilidad no depende de que sea base.
- Una asignación sin concepto es un fondo general de la misma categoría y espacio. Solo su remanente libre puede cubrir obligaciones clasificadas como generales o conceptos específicos. Las porciones ligadas a tareas y otros compromisos quedan fuera. La aplicación es determinista por ID de concepto y cada centavo se aplica una sola vez.
- El texto libre de una obligación nunca establece una relación. Un registro con `concept_id` nulo y alcance general nulo queda sin clasificar: no se declara cubierto ni descubierto. La candidata conserva una provisión de incertidumbre explícita y conservadora hasta una revisión humana.
- Una porción vinculada a tarea queda protegida del gasto ordinario. Solo un pago relacionado explícitamente con esa tarea puede consumir esa porción.
- Los pagos parciales, anulaciones y gastos independientes se representan con sus relaciones persistidas. Compartir categoría o concepto no crea vínculo con una tarea u obligación.

### Modelo de clasificación y atribución

| Necesidad | Representación v33 | Regla |
|---|---|---|
| Clasificación de obligación | `finance_obligations.concept_id` | Concepto del mismo propietario y habilitado para su categoría de gasto. El espacio efectivo proviene del espacio de la obligación o de su cuenta, y el período de cada ocurrencia. |
| Elegibilidad | Derivada de categoría, concepto, espacio, mes y propietario | Las asignaciones base y adicionales tienen la misma elegibilidad cuando sus referencias coinciden. El nombre libre no crea coincidencias. |
| Cobertura efectiva | Cálculo agregado por bolsa; no se persiste un reparto obligación→presupuesto | El motor descuenta cobertura una sola vez y expone cubierto, descubierto y desconocido. Dentro de una misma bolsa de concepto el dinero es fungible; no se afirma una reserva individual si el propietario no la creó. |
| Cobertura general | `budget_coverage_scope='general'` cuando `concept_id` es nulo | Permite tratar de forma explícita fondos generales de esa categoría y espacio. La selección de fondos excluye porciones reservadas a tareas. Los dos campos no pueden estar activos a la vez. |
| Compromisos de tareas | `finance_task_budget_allocations` vinculada al presupuesto | La asignación pertenece a una tarea; obligaciones y gastos ordinarios no pueden consumirla. Un pago solo la consume si también referencia explícitamente la misma tarea. |

No se añadió una tabla de relaciones entre obligaciones y asignaciones. Para la regla vigente, la bolsa determinada por propietario/categoría/espacio/concepto/período y el reparto explícito por tarea bastan para evitar doble conteo. Una reserva individual adicional para una obligación concreta no está representada; si se requiere ese comportamiento, hará falta una decisión funcional y un diseño separado, no se simula con texto ni con coincidencia de nombres.

### Valores de clasificación y cobertura

| `concept_id` | `budget_coverage_scope` | Comportamiento |
|---|---|---|
| ID válido | `NULL` | Puede consumir asignaciones libres del mismo concepto, categoría, espacio y mes. |
| `NULL` | `general` | Puede consumir el fondo general libre de la misma categoría y espacio. |
| ID válido o `NULL` | `additional` | Compromiso adicional. Se suma completo sin consumir asignaciones existentes, incluso si comparte concepto. |
| `NULL` | `NULL` | Clasificación desconocida. Se retiene el pendiente de forma provisional hasta revisarlo. |

`general` junto con un ID de concepto se rechaza. Cualquier otro valor se rechaza al escribir. Las obligaciones nuevas sin clasificación quedan en `NULL` y la interfaz permite elegir el tratamiento. Las filas anteriores conservan sus valores. Las lecturas MCP exponen ambos campos y las propuestas de creación y edición admiten las mismas opciones que la interfaz.

Primero se respetan las porciones vinculadas a tareas. Los pagos con vínculo explícito pueden consumir la porción de su propia tarea. Después se aplican asignaciones libres del concepto y, para el faltante elegible, el fondo general disponible en orden estable por ID de concepto. Una obligación marcada `additional` queda fuera de ambos fondos. Los pagos parciales reducen el pendiente de su ocurrencia. Los pagos ya realizados permanecen en la ejecución histórica. Los pagos sin evidencia de alcance se señalan como desconocidos y pueden conservar una retención conservadora adicional. La cobertura se calcula por bolsa y cada importe se aplica una sola vez.

El resultado separa neto consolidado, suma de remanentes positivos, excesos por bolsa, cobertura pendiente de tareas, cobertura restante de obligaciones, obligaciones sin cobertura y remanente libre. El remanente presupuestario no es liquidez: `liquidMinor` permanece independiente. Los gastos estimados sin asignación financiera no entran en compromisos.

## Cálculo de indicadores y comparabilidad

`calculateCommitments` es la fuente común usada por `lib/domain/v2-service.ts`, `lib/finance-availability.ts` y `lib/mcp/read-service.ts`. Por tanto:

- `effectiveAssignedMinor`, ejecución, remanentes y excesos se recalculan por concepto/espacio.
- `budgetRemainingMinor` suma remanentes positivos por bolsa, sin cancelar el remanente de una bolsa con el exceso de otra.
- `obligationCoverageMinor` y `obligationUncoveredMinor` exponen la cobertura comprobada y la pendiente. `coveredByBudgetMinor` se conserva por compatibilidad y representa provisiones incluidas más metas cubiertas; no certifica por sí solo que todas las obligaciones tengan cobertura asignada.
- `committedMinor` incorpora esos remanentes positivos, reservas fuera del sobre, metas y colchón.
- `uncommittedMinor = liquidMinor - committedMinor`; `afterIncomeMinor` suma solamente ingresos todavía pendientes elegibles.
- El valor `netRemainingMinor` puede ser menor que la suma de remanentes positivos o negativo cuando existen excesos. Ambos datos son intencionales y se presentan por separado.

Los fixtures sintéticos demuestran el caso de un exceso de concepto simultáneo con cobertura reservada en otro. El cálculo corregido no permite concluir que un neto positivo sea dinero disponible; la liquidez y otras obligaciones aún deben contrastarse.

## Compatibilidad y transición del esquema

La candidata v33 agrega nullable `concept_id` y `budget_coverage_scope` tanto a `finance_obligations` como a `mcp_stage_finance_obligations`, y `obligation_coverage_snapshot` a las dos tablas de movimientos mediante `drizzle/0033_steady_nighthawk.sql`. Es aditiva, no tiene backfill y no modifica obligaciones, pagos, asignaciones, transacciones ni saldos. El instalador revisa y añade las seis columnas de manera atómica; las propuestas MCP conservan ambos campos en staging. Los validadores comprueban propietario, categoría de gasto, relación concepto-categoría y espacio financiero activo. La comprobación de preparación de esquema descarta cachés negativas, para que un Worker que continúa activo después de instalar v33 detecte las columnas nuevas sin reiniciarse.

Las filas históricas quedan con ambos campos en `NULL`. El motor las reporta como cobertura de clasificación desconocida; no reutiliza la antigua compensación por categoría ni convierte esa ausencia en prueba de insuficiencia. Para proteger el disponible, el importe pendiente desconocido se reserva aparte como retención provisional. Esto puede sobrestimar el comprometido si ya existía una cobertura legítima y por eso los indicadores posteriores al despliegue no se consideran definitivos hasta clasificar esas obligaciones con evidencia. No se ejecutará backfill automático.

La clasificación general requiere una decisión explícita del propietario. La clasificación específica requiere elegir un concepto existente de la categoría. Los pagos y ocurrencias históricas se conservan; su importe no cambia. Los pagos nuevos guardan una instantánea de alcance (specific, general, additional o unknown) junto al concepto y categoría del movimiento. Cambiar la clasificación de una obligación no reinterpreta pagos anteriores. Los pagos antiguos sin instantánea quedan como desconocidos, incluso si después se clasifica la obligación. Una reserva conservadora puede sobrestimar fondos retenidos hasta que se revise la evidencia histórica. El diagnóstico con esquema v32 solo permite observar obligaciones, vencimientos, pagos y asignaciones candidatas por categoría/espacio. No permite demostrar que una asignación cubría una obligación específica porque el vínculo de concepto de la obligación no existe en v32. Los nombres de texto y la coincidencia de importes no son evidencia suficiente.


## Verificación y límites de evidencia

Las pruebas sintéticas de dominio cubren separación de conceptos y espacios, elegibilidad de base/adicional, fondos generales, pagos parciales, gastos independientes, asignaciones de tarea, excesos, clasificación desconocida y volumen. La verificación adicional del instalador comprueba ambas columnas en tablas funcionales y staging, preservación de filas históricas con `NULL`, claves foráneas e integridad tras v32→v33. No se usan datos productivos en fixtures.

El esquema v32 no conserva el vínculo de concepto para obligaciones antiguas. Los nombres libres y el historial de auditoría no bastan para reconstruirlo de forma segura. Esos casos quedan sin clasificar y necesitan revisión humana; esta candidata no limpia flags ni repara datos históricos.

La porción presupuestaria de cada tarea se concilia por `taskId`. Un gasto que excede la porción de una tarea se informa como exceso y no consume automáticamente la porción de otra tarea. Un gasto de tarea sin porción explícita puede consumir presupuesto libre del mismo concepto, pero no se presenta como cobertura vinculada a esa tarea.

La comprobación productiva de solo lectura usa exclusivamente consultas owner-scoped de presupuesto, proyección financiera, obligaciones, ocurrencias, asignaciones y movimientos distribuidos. No se guardan importes, nombres, IDs ni filas productivas en este documento, fixtures, logs o sincronización pública. En la lectura comparable del 23-dic, el líquido de ambas vistas coincide; la diferencia de remanente entre endpoints se explica por la atribución del gasto: presupuesto por líneas distribuidas frente a cabeceras en la proyección anterior. El candidato alinea ambas vistas con las líneas y mantiene cargos/impuestos en su propia categoría.

El “después de ingresos” se evalúa en la fecha de corte del día, no con la totalidad de vencimientos del mes. Los ingresos que vencen después de la fecha quedan fuera de la proyección al corte aunque se incluyan en el resumen mensual. La cobertura presupuestaria no demuestra liquidez y ningún indicador se interpreta como fondos disponibles sin considerar ambos planos.

