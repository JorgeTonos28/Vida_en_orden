# Matriz de aceptación de las 45 operaciones · 30 de noviembre de 2026

## Validación adicional de Sites · issue #52 · 2026-12-04

`finance.transaction.reclassify` se añadió al registro de acciones como una operación R2 preparada por `prepare_change_plan`. En una base sintética aislada se verificaron la reclasificación de concepto/partida/detalle, la ruta tipada de `review_legacy`, las referencias válidas y no válidas, autorización WebAuthn sintética, commit y replay, auditoría, atomicidad, concurrencia, relaciones con obligación/meta/tarea/reserva, conciliación de presupuesto/reporte/saldo, ejecución a través de `tools/call` y rechazo de la ruta directa de la interfaz. Resultado específico: 8/8 aprobadas. La corrección está publicada en v78; en el MCP productivo, una preparación con IDs sintéticos inexistentes confirmó la acción y fue rechazada con `reference_not_found`, sin dejar staging ni cambiar movimientos. La ejecución de negocio sigue cerrada hasta renovar WebAuthn para v78. Véase [ISSUE52_IMPLEMENTATION](ISSUE52_IMPLEMENTATION.md).

El catálogo actual se obtiene del registro en código: 19 acciones no financieras y 26 financieras. `tests/mcp-business-roundtrip.test.ts` verifica todas en SQLite aislado y D1/workerd local, con un total de 57 ejecuciones sintéticas y comparación del delta, persistencia, lectura, auditoría, recibo, verificación y replay idempotente. La cobertura no equivale a 57 pruebas productivas ni a aceptación individual alojada.

El propietario confirmó previamente operaciones reales seleccionadas de tareas y finanzas, pero no todas las operaciones de esta tabla. No se usó la D1 productiva para pruebas sintéticas. R3 no se probará en producción sin una operación real específicamente indicada por el propietario. La antigua etiqueta de “bloqueada” de esta tabla correspondía al periodo anterior a la activación productiva; ya no describe el runtime actual.

| Operación | Fase | Riesgo | SQLite / D1 local | Producción, aceptación individual |
|---|---|---|---|---|
| task.create | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.duplicate | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.archive | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.complete | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.delete | 4 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.reorder | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| journal.create | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| journal.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| journal.delete | 4 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| workspace.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| area.create | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| area.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| project.create | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| project.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| event.create | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| event.update | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| event.cancel | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.context | 4 | R1 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.account.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.account.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.account.archive | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.category.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.category.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.category.delete | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.transaction.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.transaction.update_amount | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.transaction.void | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.budget.set | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.budget.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.budget.addition.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.budget.delete | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.obligation.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.obligation.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.obligation.stop | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.obligation.reactivate | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.obligation.pay | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.goal.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.goal.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.goal.contribute | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.goal.entry.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.goal.entry.revert | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| finance.settings.update | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.movement.create | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |
| task.movement.delete | 5 | R2 | Aprobada, WebAuthn sintético | No aceptada operación por operación; solo hay evidencia productiva parcial |

Fuente reproducible: tests/helpers/business-roundtrip.ts y tests/mcp-business-roundtrip.test.ts. La cobertura compara el conjunto ejecutado con las claves reales del catálogo: una operación nueva sin escenario hace fallar CI. No hay operaciones bancarias externas.

Variantes adicionales: completar/reabrir con decisión explícita sobre la madre, archivar/desarchivar, duplicación con referencia a la copia, ingresos/gastos/transferencia/ajuste, comisión ACH de 6 centavos sobre 12.345, pago parcial/total recurrente, detener/reactivar obligaciones conservando ocurrencias y transacciones, reserva/aporte/consumo/anulación/reversión y presupuesto base/adición. La auditoría queda append-only.

Para cada fila alojada, tras autorización: preparar su equivalente ficticio, revisión del diff por el propietario y firma WebAuthn propia de QA, commit, recibo, lectura del módulo y auditoría; comprobar el estado persistido exacto y reintento sin duplicar. No iniciar mientras los cierres estén activos. USER_ACCEPTANCE_TESTS y QA_EXECUTION_SECURITY_REVIEW definen las puertas previas.
