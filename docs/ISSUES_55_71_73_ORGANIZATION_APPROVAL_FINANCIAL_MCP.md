# Issues #55, #71 y #73 — organización, aprobaciones y lectura financiera MCP

## Alcance y base

Esta candidata Sites-first se trabaja sobre la fuente privada posterior a v108. Conserva #66 y las correcciones financieras #68–#70. GitHub `main` no es fuente de implementación para esta iteración. No se usa una base productiva para pruebas, no se despliega y no se ejecuta DDL real.

## #73 — paridad financiera entre UI y MCP

`get_task` y `search_tasks` exponen `taskFinancialSummary` mediante el mismo `deriveTaskFinancialSummary` utilizado por la planificación de la UI. La respuesta informa moneda/unidad, período, estimado, asignación vinculada elegible, cobertura efectiva, gasto distribuido ejecutado, remanente presupuestario, remanente estimado, importe sin cobertura, desviación, clasificación/espacio y estado/razón de revisión. Las asignaciones de otro período, espacio, partida o concepto no se atribuyen a la tarea. Los movimientos anulados y las porciones de otras tareas se excluyen.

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

## Límites del cierre

No se publican cambios ni se instalan migraciones productivas en esta etapa. La preparación de candidato requiere fuente privada y paquete con SHA exacto; el gate de publicación además requiere una prueba vigente de correspondencia `MCP_SITE_PROJECT_ID` en la revisión actual del entorno. La última prueba guardada se hizo en revisión 55 y Sites informa ahora revisión 56, por lo que no se reutiliza como evidencia. No se cambia configuración de producción para forzar el gate. Tras autorización separada, los pasos productivos serán superar el gate con evidencia actual, publicar el release exacto, instalar v32 mediante el flujo oficial y realizar la aceptación funcional en móvil y escritorio. Los issues se mantienen abiertos hasta la revisión posterior y el criterio de aceptación que dependa del uso del propietario.
