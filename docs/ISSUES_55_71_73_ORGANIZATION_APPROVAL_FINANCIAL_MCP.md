# Issues #55, #71 y #73 — organización, aprobaciones y lectura financiera MCP

## Alcance y base

Este documento conserva antecedentes del trabajo de organización, aprobaciones y paridad financiera desde v108. El estado vigente de #68/#73 corresponde a la publicación v116 y se resume aquí; las notas históricas que siguen describen sus ciclos originales.

## #73 — paridad financiera entre UI y MCP

## Estado de #68/#73 tras v116 · 23 de diciembre de 2026

- v116 quedó publicada desde la candidata verificada; v115 permanece disponible para reversión. D1/manifiesto sigue en v32 y no se aplicó DDL, migración ni escritura de negocio.
- UI y MCP usan el resumen financiero compartido; la lectura separa desviación del estimado, ejecución y cobertura por período. Las asignaciones se atribuyen solo mediante relaciones explícitas.
- Las pruebas sintéticas cubren conciliación idempotente, capacidad de base, preservación de porciones ajenas, permisos, aislamiento y volumen. La sincronización pública debe validar el árbol reconciliado con CI.
- El diagnóstico productivo posterior fue de solo lectura. Casos que requieren revisión humana permanecen sin cambios.
- Para v116, el pin coincide y el esquema está listo; R1/R2 requiere renovación WebAuthn del propietario antes de habilitar escrituras de negocio.
- #68 y #73 permanecen abiertos hasta aceptación y resolución selectiva de los casos históricos que correspondan.


`get_task` y `search_tasks` exponen `taskFinancialSummary` mediante el mismo `deriveTaskFinancialSummary` utilizado por la planificación de la UI. La respuesta informa moneda/unidad, período, estimado, asignación vinculada elegible, cobertura efectiva, gasto distribuido ejecutado, remanente presupuestario, remanente estimado, estimado sin cobertura, gasto efectivamente ejecutado sin cobertura (`uncoveredExecutedMinor`), desviación, clasificación/espacio y estado/razón de revisión. El gasto sin cobertura se calcula por tarea y período usando sus asignaciones explícitas; compartir partida o concepto no crea una relación. Las asignaciones de otro período, espacio, partida o concepto no cubren la previsión actual; se mantienen como historial y solo cuentan frente a ejecución en su propio período cuando su clasificación y espacio coinciden. Los movimientos anulados y las porciones de otras tareas se excluyen.

Una desviación positiva (`deviationMinor`) significa que el gasto superó la estimación original; no significa por sí sola que falte presupuesto. La lectura separa el remanente del estimado de la ejecución sin cobertura. La consulta MCP agrupa el gasto confirmado por tarea y mes en SQL con un conjunto de IDs paginado por `json_each(?)`; no materializa una fila por cada movimiento o por cada línea de distribución en la respuesta de lectura.

`finance.task_budget.incorporate` valida las referencias presupuestarias por ID y propietario; una ID ausente o de otro propietario no puede convertirse en una fila nueva. La porción solo se incorpora al mes elegido y no supera la capacidad de la partida ya asignada. Puede reutilizar una asignación base de categoría (sin concepto) solo mediante el vínculo explícito a la tarea; la suma de porciones vinculadas sigue limitada al total presupuestado y otras tareas conservan sus porciones. `taskFinancialSummary.allocations[].allocationType` identifica `base` o `additional`; el valor `null` se reserva para entradas de dominio sintéticas/legadas que no aportan ese metadato. Si la tarea ya tiene espacio financiero, la incorporación exige ese mismo espacio; si procede de una previsión heredada sin espacio, la selección explícita vincula la tarea y la cobertura al espacio elegido en la misma operación. El detalle UI conserva la lectura de cobertura histórica de tareas sin estimado y permanece detrás del bloqueo financiero.

Todos los importes expuestos son enteros en unidades menores (centavos DOP). `0` permanece como cero medido; `null` significa que el dato no se conoce o no aplica y se acompaña del estado. Sin columnas de planificación, `availability` es `unknown`; la variante de dominio `not_authorized` no expone clasificación ni importes. MCP sigue limitado al propietario autenticado.

## #55 — motor de organización

- El selector de Tareas mantiene configuraciones independientes para «Prioridad estricta» y «Próximas acciones». Cada modo admite perfiles guardados, capas activas, orden, dirección y política de valores desconocidos. La capa manual queda como desempate estable.
- La prioridad estricta es lexicográfica. Próximas acciones usa grupos transparentes de viabilidad y factores ordenables; no calcula una puntuación. Dependencias faltantes o abiertas, fechas futuras y datos financieros/operativos insuficientes se conservan como bloqueados, diferidos o desconocidos, no como gratis o ejecutables. Si el factor de costo está activo, un estimado faltante o no autorizado mantiene la tarea en «información insuficiente».
- El motor se aplica a cada grupo de hermanos y conserva el árbol. Cuenta hijas directas y descendientes, agrupados por pendientes, ejecutables, bloqueados, diferidos, desconocidos y completados. Un ciclo impide ordenar; una tarea activa cuyo padre archivado no aparece se mantiene visible en la raíz.
- Perfiles guardan filtros por estado, área/proyecto y favorito. Favoritos de área/proyecto aparecen en sus módulos y en Tareas; se heredan en la jerarquía sin duplicar tareas. MCP aplica el mismo orden al árbol completo antes de limitar la página, para dar rango estable entre páginas.
- Preferencias pertenecen al usuario autenticado y no escriben el espacio de tareas compartidas. `home_user_preferences` se añade en migración 0032. Hasta que esa tabla exista, la UI identifica el requisito y bloquea el guardado, y el MCP devuelve `preferencesAvailable: false` mientras usa valores predeterminados.

## #71 — centro de aprobaciones

«Aprobaciones y propuestas» presenta tres bloques independientes: autorización temporal R1/R2, propuestas de operaciones e instalación de esquema. Las propuestas de negocio muestran revisión, operaciones, tablas afectadas, cantidad de filas, impacto disponible, estado y caducidad. Cada revisión histórica abre su URL exacta en modo de solo lectura; solo la revisión vigente puede usar el flujo oficial WebAuthn o cancelarse. La cancelación usa el motor existente, revisión esperada, guardas de concurrencia e historial de auditoría.

R1/R2 remite al flujo existente, incluida la revocación; no sustituye WebAuthn. El instalador de esquema no tiene entidad persistente de «propuesta»: su estado pendiente es diagnóstico del manifiesto, y las instalaciones realizadas se registran en el historial de auditoría. El centro refleja esa diferencia y dirige a `/admin/mcp-schema`; no añade un segundo sistema de autorización. La lectura exige sesión y desbloqueo de Finanzas del propietario; no devuelve desafíos, factores, credenciales ni secretos.

## Migración y compatibilidad

0032 añade solo `home_user_preferences(user_id, task_organization_json, updated_at)`; no modifica tareas, gastos, movimientos, asignaciones ni valores existentes. El manifiesto de esquema derivado se incrementa a v32. La causa de la diferencia del borrador fue la ausencia de `drizzle/meta/0031_snapshot.json`: Drizzle comparó contra una snapshot anterior y propuso repetir alteraciones ya hechas en 0031. Se eliminó ese SQL duplicado y 0032 conserva exclusivamente la tabla de preferencias. La aplicación completa, actualización, rollback/reintento e instalación independiente se probaron con D1 sintética; ninguna prueba se dirige a D1 productiva.

## Pruebas

La suite completa `npm run test:mcp` terminó con **286/286**. Incluye 102 operaciones y 135 ejecuciones en D1/Workerd sintético, persistencia de aprobaciones, identidad, auditoría, aislamiento, paginación, MCP/UI financiero, Compras y los casos nuevos de cobertura de tareas y revisiones históricas. La batería de organización/preferencias y lecturas MCP dirigidas pasó 19/19, incluyendo el costo explícito cero frente a estimado ausente/no autorizado. `verify:worker` y `verify:sites` aprobaron sus integraciones con datos sintéticos; ambas terminaron con estado restaurado y sin consultar el Site remoto. `test:finance` 19/19, `test:audit` 4/4 y `test:recovery` 14/14 pasaron. TypeScript, lint y `verify:schema` también pasaron; lint conserva cuatro advertencias de símbolos sin uso preexistentes en `components/v2-modules.tsx`. El verificador de esquema informa v32, 513 pasos y 436 objetos, sin generar diferencias ni aplicar migraciones.

El gate estricto `verify:hosting` sigue reportando DML histórico legítimo en 0008/0010 y permanece sin cambios; para esta app existente corresponde el gate complementario `existing-site-code-only`, que requiere el TAR y evidencia oficial exactos de la candidata. No hay uso de D1 productiva, POST del instalador, migración productiva ni operación financiera de prueba.

## Estado de publicación vigente

La publicación v116 no instaló migraciones ni modificó registros de negocio. La verificación de D1 y del release se realizó con mecanismos oficiales. El diagnóstico histórico usó lecturas MCP autorizadas y no ejecutó propuestas, conciliaciones ni escrituras. Las reparaciones de asignaciones, si fueran necesarias, requieren análisis y autorización independientes. La aceptación funcional cotidiana de #68/#73 sigue pendiente; el release nuevo también requiere que el propietario renueve R1/R2 mediante WebAuthn.
