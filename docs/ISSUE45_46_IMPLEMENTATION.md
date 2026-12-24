# Issues #45 y #46 — Planificación

## Issue #45 — Disponibilidad diaria

El calendario utiliza `calculateFinanceAvailabilityAtDate` y los servicios compartidos de saldo, compromisos e ingresos. El horizonte de compromiso es el mes completo seleccionado. Los vencimientos determinan el calendario de caja; su fecha no libera antes el importe comprometido. El motor conserva las asignaciones por espacio y concepto, suma las obligaciones y descuenta únicamente la cobertura elegible vinculada explícitamente; los fondos generales se limitan a la misma categoría y espacio. Una obligación pagada reemplaza su provisión cuando su pago ya está reflejado en saldo y ejecución presupuestaria.

`Disponible sin comprometer` equivale a saldo líquido confirmado al corte menos presupuesto pendiente del mes completo, obligaciones fuera del sobre mensual, reservas de metas y colchón. `Después de ingresos` suma a ese importe solo los cobros todavía pendientes hasta la fecha, incluidos atrasos elegibles y el escenario completo/conservador. `Flujo de caja proyectado` es un resultado distinto: aplica cobros y pagos por sus fechas desde el saldo líquido de hoy. Las estimaciones de tareas quedan fuera de los tres cálculos salvo que exista un compromiso financiero real independiente.

Las ocurrencias con estado persistido `paid` o `cancelled` se consideran cerradas. Un shortfall de una ocurrencia pagada permanece en el detalle histórico y no se proyecta como nuevo cobro. Una ocurrencia parcial conserva solamente su saldo esperado pendiente. Cobros ya incluidos en el saldo confirmado no se añaden otra vez. Si una fecha pasada no puede reconstruirse con la configuración, cuentas, movimientos, anulaciones, asignaciones, obligaciones, metas y auditoría disponibles, el servicio devuelve `insufficient_history` y omite los importes.

La tarjeta identifica la fecha y escenario, explica el compromiso del mes completo y separa el indicador de caja con una nota compacta. El estado histórico incompleto conserva un mensaje explícito. No se añadió otra tarjeta financiera.

## Issue #46 — Árbol y costos de tareas

El selector conserva la implementación existente de #46: jerarquía por IDs, exclusión de tareas completadas/archivadas, búsqueda, expansión, resumen de tareas pendientes con estimación financiera, confirmación antes de programar y actualización de la misma tarea. La estimación aparece en el mes programado conforme a #44. Programarla o reprogramarla no crea un movimiento, una reserva ni un presupuesto, y no reduce el disponible financiero.

## MCP de proyección por fecha

La nueva lectura `get_financial_day_projection` utiliza el mismo servicio que la tarjeta del calendario. Acepta `date` (obligatorio), `scenario` (`complete` o `conservative`, predeterminado `complete`) y `detail_limit` (1–50, predeterminado 25). Devuelve importes en unidades menores, alcance privado del propietario, fecha de corte, zona operativa, mes presupuestario, saldo, compromiso, ingresos considerados/excluidos/cerrados, cobertura y componentes de caja. Cada desglose incluye conteo total y un indicador de truncamiento; el cálculo falla de forma cerrada si supera su límite de lectura.

La consulta es `SELECT` únicamente y aplica `owner_id` a todas las tablas privadas. No incorpora una migración, columna ni DDL. El catálogo del código fuente tiene 32 lecturas base. El MCP productivo sigue en su catálogo previo hasta una publicación autorizada; el método aún no está disponible en ChatGPT contra producción.

## Corrección y QA de esta revisión

- La discrepancia diaria se originaba en pasar el corte del día a `calculateCommitments`, liberando temporalmente obligaciones con vencimiento posterior. La disponibilidad ahora calcula el mes presupuestario completo, igual que Finanzas, mientras el flujo de caja conserva el orden diario.
- La proyección diaria de ingresos recalculaba el estado desde el total cobrado y reabría ocurrencias cerradas como `paid` cuando quedaba una diferencia. Ahora conserva el estado pagado; el shortfall se informa como variación histórica.
- La evidencia de producción se obtuvo mediante lecturas autenticadas. Las escrituras y fixtures de prueba usan bases sintéticas aisladas. Ningún dato real fue modificado.
- Las pruebas cubren compromisos por mes, sustitución de provisión por pago, cobertura presupuestaria, escenarios de ingreso, pagos parciales, estados pagado/cancelado, fecha de corte, saldos históricos insuficientes, flujo de caja, transferencias, metas, límites de detalle, owner-only y ausencia de escrituras MCP.

## Estado de entrega

La corrección queda en la fuente privada como candidata Sites-first. No requiere migración ni DDL. La versión productiva v79 y su catálogo MCP no se modifican. GitHub permanece sin cambios y los issues siguen pendientes de sincronización. El QA móvil previo de #46 continúa pendiente; esta revisión no lo declara aprobado.
