# Implementación Sites-first de los issues #39 y #44

## Estado de entrega · 9 de diciembre de 2026

El código de conceptos y previsiones de tareas forma parte de la fuente de Sites que respalda la versión productiva v84. La D1 v19 contiene el esquema instalado previamente. La sincronización de este código y su documentación con GitHub se tramita en el PR del issue #61; no requiere ni ejecuta DDL.

Las verificaciones históricas descritas más abajo se hicieron en bases sintéticas. Esta versión pública omite nombres, IDs, importes y ejemplos de registros financieros reales. La revisión de datos históricos de conceptos continúa siendo una tarea explícita en la interfaz; el código no los empareja por texto ni los reclasifica en masa.

## Issue #39 — Catálogo, relaciones y detalle

- El catálogo conserva IDs estables y permite activar, archivar, buscar y relacionar conceptos con varias partidas.
- Los movimientos separan concept_id, detail y el texto histórico description. Las asignaciones guardan el concepto por ID.
- Los formularios de gasto usan conceptos habilitados para la partida; el detalle libre no determina la categoría ni el presupuesto.
- Los datos legados quedan revisables por registro. Las relaciones explícitas se validan por propietario y se auditan.

## Issue #44 — Estimaciones y asignaciones

- Las tareas admiten estimado en centavos, partida/concepto previstos y estado de revisión.
- Las asignaciones vinculan tareas y presupuestos por ID; las porciones compartidas permanecen explícitas.
- Las previsiones se separan de gastos confirmados, obligaciones y reservas. Programar una tarea no crea un movimiento ni descuenta el disponible.
- Editar, reprogramar, completar o archivar no cambia automáticamente movimientos ni asignaciones; los cambios sujetos a revisión pasan por una confirmación explícita y atómica.

## Esquema, seguridad y pruebas

Las migraciones aditivas de conceptos y previsiones se conservan en la cadena canónica. El manifiesto y las pruebas de transición verifican el esquema con bases locales sintéticas. Las pruebas cubren IDs, autorización por propietario, detalle separado, asignaciones compartidas, pagos de obligaciones, reprogramación, revisión de remanentes y lectura MCP.

El mecanismo de sincronización GitHub no instala el esquema ni toca el ledger de D1. Los registros históricos y las operaciones financieras siguen bajo control del propietario, por los flujos autenticados existentes.
