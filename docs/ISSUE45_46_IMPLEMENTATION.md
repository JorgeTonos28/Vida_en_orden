# Issues #45 y #46 — Planificación

## Issue #45 — Disponibilidad diaria

El calendario utiliza `calculateFinanceAvailabilityAtDate` y los servicios compartidos de saldo, compromisos e ingresos. El horizonte de compromiso es el mes completo seleccionado. Los vencimientos determinan el calendario de caja; su fecha no libera antes el importe comprometido. Para cada partida, el motor compara el sobre base manual con las obligaciones planificadas, conserva los adicionales y descuenta el gasto real una vez. Una obligación pagada reemplaza su provisión cuando su pago ya está reflejado en saldo y ejecución presupuestaria.

`Disponible sin comprometer` equivale a saldo líquido confirmado al corte menos presupuesto pendiente del mes completo, obligaciones fuera del sobre mensual, reservas de metas y colchón. `Después de ingresos` suma a ese importe solo los cobros todavía pendientes hasta la fecha, incluidos atrasos elegibles y el escenario completo/conservador. `Flujo de caja proyectado` es un resultado distinto: aplica cobros y pagos por sus fechas desde el saldo líquido de hoy. Las estimaciones de tareas quedan fuera de los tres cálculos salvo que exista un compromiso financiero real independiente.

Las ocurrencias con estado persistido `paid` o `cancelled` se consideran cerradas. Un shortfall de una ocurrencia pagada permanece en el detalle histórico y no se proyecta como nuevo cobro. Una ocurrencia parcial conserva solamente su saldo esperado pendiente. Cobros ya incluidos en el saldo confirmado no se añaden otra vez. Si una fecha pasada no puede reconstruirse con la configuración, cuentas, movimientos, anulaciones, asignaciones, obligaciones, metas y auditoría disponibles, el servicio devuelve `insufficient_history` y omite los importes.

La tarjeta identifica la fecha y escenario, explica el compromiso del mes completo y separa el indicador de caja con una nota compacta. El estado histórico incompleto conserva un mensaje explícito. No se añadió otra tarjeta financiera.

## Issue #46 — Árbol y costos de tareas

El selector conserva la implementación existente de #46: jerarquía por IDs, exclusión de tareas completadas/archivadas, búsqueda, expansión, resumen de tareas pendientes con estimación financiera, confirmación antes de programar y actualización de la misma tarea. La estimación aparece en el mes programado conforme a #44. Programarla o reprogramarla no crea un movimiento, una reserva ni un presupuesto, y no reduce el disponible financiero.

## MCP de proyección por fecha

La lectura get_financial_day_projection usa el mismo servicio de disponibilidad diaria que la tarjeta del calendario. Acepta fecha, escenario y límite de detalle. Devuelve importes en unidades menores, alcance privado del propietario, saldo, compromisos, ingresos considerados/excluidos/cerrados, cobertura y componentes de caja. La consulta es SELECT únicamente y falla de forma cerrada si supera su límite. La fuente usada para v84 contiene el servicio y el contrato descritos aquí; la exposición efectiva en ChatGPT depende del catálogo y de las autorizaciones del release vigente. GitHub se actualiza mediante el PR del issue #61.

## Corrección y QA de esta revisión

- La discrepancia diaria se originaba en pasar el corte del día a `calculateCommitments`, liberando temporalmente obligaciones con vencimiento posterior. La disponibilidad ahora calcula el mes presupuestario completo, igual que Finanzas, mientras el flujo de caja conserva el orden diario.
- La proyección diaria de ingresos recalculaba el estado desde el total cobrado y reabría ocurrencias cerradas como `paid` cuando quedaba una diferencia. Ahora conserva el estado pagado; el shortfall se informa como variación histórica.
- La evidencia de producción se obtuvo mediante lecturas autenticadas. Las escrituras y fixtures de prueba usan bases sintéticas aisladas. Ningún dato real fue modificado.
- Las pruebas cubren compromisos por mes, sustitución de provisión por pago, cobertura presupuestaria, escenarios de ingreso, pagos parciales, estados pagado/cancelado, fecha de corte, saldos históricos insuficientes, flujo de caja, transferencias, metas, límites de detalle, owner-only y ausencia de escrituras MCP.

## Estado de entrega

Los cambios de #45 y #46 forman parte del código productivo v84. Esta sincronización los lleva a GitHub sin desplegar otro Worker ni modificar D1. El refinamiento táctil de Compras #60 fue validado posteriormente por el propietario desde su teléfono; esa comprobación pertenece a #60 y no modifica los criterios de #45/#46.
