# Fondos en tránsito y de terceros

La implementación incorpora un registro explícito de flujos y vínculos de movimientos. La migración aditiva 0034 incluye las tablas de negocio, sus particiones de staging y los disparadores de revisión. Requiere instalación y aprobación de esquema independientes antes de usar la función. La instalación del propietario utiliza D1 v34. La conciliación de movimientos históricos queda pendiente de una operación de datos independiente y aprobada.

## Tratamiento

- Una salida propia fuera de las cuentas registradas abre un activo en tránsito. Su devolución parcial reduce ese activo. El importe fuera de cuenta no se suma a la liquidez bancaria.
- Un ingreso recibido para entregar a terceros abre un compromiso. Las liquidaciones parciales reducen el compromiso. El disponible propio descuenta el principal aún pendiente.
- Los saldos bancarios siguen usando los movimientos originales. El principal vinculado se excluye del ingreso y gasto económico. Las comisiones efectivas de egresos se conservan como gasto.
- El corte se calcula por fecha. Se rechazan vínculos duplicados, direcciones incompatibles y liquidaciones que excedan el principal disponible. Los movimientos vinculados requieren desvinculación autorizada antes de editar su importe, anularlos o cambiar la cuenta.
- La revisión desde Finanzas prepara una propuesta R3. La aprobación y ejecución siguen el flujo autenticado existente. También está disponible la acción MCP finance.fund_flow.reconcile. Una propuesta no modifica movimientos ni saldos.
- Cada flujo tiene una sola entrada de origen y puede tener varias liquidaciones. Se rechazan liquidaciones anteriores al origen, superiores al saldo o vinculadas a otro flujo. Un flujo vacío se conserva para trazabilidad.
- El presupuesto, la disponibilidad fechada y las lecturas MCP comparten el cálculo de vínculos. Los informes distinguen impacto de caja y totales económicos. La proyección muestra por separado el saldo propio cuando hay vínculos.

## Subindicadores de presupuesto

- «Otros gastos» reúne gastos económicos confirmados del mes sin presupuesto en su partida, incluidos los gastos y comisiones sin categoría. Una partida llamada «Otros gastos» que sí tenga presupuesto se cuenta en «Gastado con presupuesto». El exceso de una partida presupuestada permanece visible en su detalle.
- «Otros ingresos» reúne ingresos económicos confirmados del mes sin un vencimiento de ingreso previsto vinculado. El nombre de la categoría no determina esta clasificación.
- Los principales de fondos vinculados se excluyen de ambos subindicadores. Las comisiones registradas se cuentan una sola vez. Los movimientos futuros o anulados no son ejecución del mes al corte actual. MCP expone los mismos subindicadores en el resumen de presupuesto.

## Alcance y límites

Cada flujo pertenece a un espacio y a la moneda de los indicadores. Se vinculan movimientos completos de ingreso o gasto. No se admiten divisiones de un movimiento entre flujos, cruces de espacios o monedas, compras a crédito, recargas ni movimientos vinculados a tareas, metas u obligaciones. Para estas situaciones se requiere diseño independiente. Las coincidencias de texto, fecha o importe no crean vínculos.

La clasificación histórica se prepara mediante selección explícita de movimientos y revisión R3. Los registros sin evidencia permanecen sin clasificar. No se infieren vínculos ni se retiran presupuestos u obligaciones históricas automáticamente. Una propuesta puede reemplazar los vínculos de un flujo con su fecha de revisión. Los respaldos lógicos incluyen los flujos y sus vínculos, y su restauración valida referencias y principal. La recuperación integral de D1 conserva las limitaciones documentadas en el runbook de respaldo.

## Pruebas

Las pruebas sintéticas cubren principal propio y ajeno, cortes, liquidaciones parciales, duplicados, relaciones incompatibles, y el circuito de propuesta R3 con D1/workerd local. La prueba de integración compara indicadores UI/MCP y separa importes económicos del movimiento de caja. No se han utilizado registros productivos.
