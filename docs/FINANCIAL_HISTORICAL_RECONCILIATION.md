# Conciliación histórica y espacios financieros

## Vínculos históricos

La acción `finance.fund_flow.reconcile` requiere autorización R3. Un principal vinculado a un vencimiento sólo es elegible cuando la obligación es de una sola vez, está inactiva, no tiene reserva y conserva exactamente un vencimiento pagado. Debe existir un único movimiento confirmado por el importe íntegro, con dirección y espacio compatibles. Se rechazan distribuciones, tareas, proyectos, metas, recargas, crédito, impuestos de recarga y vínculos duplicados o incompatibles.

El vínculo conserva el movimiento, el vencimiento y la obligación. Mientras el vínculo sea válido, su principal se excluye del gasto o ingreso económico y su cobertura histórica deja de participar en el presupuesto. Las comisiones permanecen como gasto. Quitar el vínculo mediante otra propuesta R3 restablece el tratamiento económico anterior. No se modifica el saldo bancario.

Una asignación manual temporal requiere su propia acción `finance.budget.delete` mediante R3. La auditoría conserva sus valores anteriores. Si se revierte la conciliación después de retirar esa asignación, debe revisarse por separado si corresponde restituirla mediante una acción auditada. Las asignaciones vinculadas a tareas no se eliminan por esta vía.

## Espacios y proyecciones

El espacio explícito activo de una obligación o previsión determina su propiedad económica. Cuando falta, se usa el espacio activo de su cuenta configurada. Sin ninguno, el registro queda sin asignar. Un movimiento vinculado conserva la propiedad económica de la obligación. Los movimientos independientes siguen el espacio de su cuenta.

El flujo de caja sigue la cuenta efectiva o, si no hay cuenta configurada, el espacio económico. Un pago confirmado de otro espacio sirve como evidencia para no proyectarlo dos veces. Las reservas y previsiones pertenecen al espacio económico. No se crean transferencias entre espacios.

La disponibilidad protege el presupuesto del mes y las obligaciones vencidas aún pendientes. El sistema mantiene sus comprobaciones de integridad histórica y puede rechazar reconstrucciones sin evidencia suficiente.

## Validación

Las pruebas aisladas cubren la conciliación y reversión R3, la conservación de las comisiones y los estados pagados, los rechazos por vínculos incompatibles, la eliminación auditada de una asignación temporal y los pagos y cobros entre espacios. Los datos de prueba son sintéticos. La conciliación de datos reales requiere autorización posterior por el mecanismo R3.
