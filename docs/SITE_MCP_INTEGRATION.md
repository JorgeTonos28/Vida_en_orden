# Integración del código reciente de Sites con MCP

## Alcance y estado

Este PR integra en la base compartida las funciones más recientes del Site personal inspeccionado y adapta las lecturas y propuestas MCP al mismo modelo de dominio. La aplicación productiva, su D1, permisos, secretos y movimientos siguen intactos. El procedimiento `prepare:sites` continúa siendo exclusivo de instalaciones nuevas.

## Código del Site incorporado

Se sincronizaron la navegación jerárquica de tareas, filtros/presentación de obligaciones, indicadores de presupuesto y liquidez, marcadores de calendario, formularios de transferencia, adaptaciones móviles y servicios de dominio de finanzas y tareas. Las reglas de fechas de subtareas ahora se comparten entre UI y MCP. `get_task` informa ancestros, descendientes, área/proyecto efectivos y discrepancias con los IDs correctos de madre e hija.

La bitácora existente registraba eventos financieros y de planificación, pero las acciones de tareas/notas no escribían filas de auditoría. El servicio de dominio ahora registra esos cambios para consultas futuras, usando metadatos acotados. No reconstruye eventos históricos que nunca se guardaron.

## Contratos MCP

Las 31 herramientas de lectura conservan sus nombres y aceptan los filtros/paginación opcionales nuevos:

- `list_obligations`, `get_obligation`, `list_obligation_occurrences`: modalidad fija/variable, importes esperados, cobrados/pagados y faltantes, detención/reactivación, estado de ocurrencias, período y vínculos con pagos.
- `get_budget` y `get_finance_report`: cálculos compartidos con la interfaz, reservas y obligaciones sin doble conteo, ingresos previstos separados de los recibidos, comisiones/transferencias y comparaciones con disponibilidad explícita; una comparación sin base devuelve `sin base comparable` y porcentaje nulo.
- `get_task`, `list_task_relations` y `get_agenda`: jerarquía/fechas, herencias, discrepancias estructuradas, eventos, vencimientos e historial separado de pendientes de cuadrícula.
- `search_transactions`, `list_audit_log` y búsquedas: transferencias con modalidad/banco/comisión/total debitado, obligaciones detenidas y auditoría de hogar/finanzas paginada y filtrable.

No se creó una herramienta MCP para cambios puramente visuales.

## Operaciones de propuesta

El catálogo pasa de 43 a 45 tipos con `finance.obligation.stop` y `finance.obligation.reactivate`. Las adaptaciones existentes exigen decisión explícita al conservar/cerrar faltantes variables y al decidir si completar una última subtarea completa también su madre. Cambiar modalidad no reescribe pagos históricos; un excedente no reduce importes futuros; detener conserva pagos confirmados y reactivar reutiliza vencimientos existentes.

Toda operación usa el motor de propuestas, autorización autenticada, ejecución atómica, idempotencia y auditoría ya existentes. Las constantes compartidas permanecen `MCP_BUSINESS_WRITES_ENABLED=false` y `QA_EXECUTION_RELEASE_ID=null`. Este PR prepara código; no habilita escrituras.

## Divergencia de migraciones

GitHub ya usa `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql` y `0010_mcp_hardening.sql`; el Site evolucionó con migraciones locales `0008`–`0010`, entre ellas `0010_obligation_stops.sql`. No se renombraron ni reescribieron migraciones históricas. GitHub añade `0013_sites_domain_parity.sql` para las tres columnas de modalidades/detención en obligaciones y tablas de staging.

`scripts/sites-upgrade-migration-plan.mjs` solo produce un plan de ensayo: exige un ledger nativo completo, único y contiguo, además del esquema cotejado; asigna nombres nuevos consecutivos después del último ID real y omite únicamente las columnas de obligaciones cuya presencia fue verificada. Nunca aplica SQL ni edita el ledger. En el fixture sintético de Site con 11 migraciones (ocho originales y tres locales), el plan aliasó las seis migraciones GitHub pendientes como 0012–0017. El fallo inyectado en 0017 revirtió tanto el DDL como el registro de esa migración; el reintento conservó las primeras once entradas y los datos.

Este ensayo no determina el ledger productivo: Sites no expuso su ledger/DDL completos ni un respaldo D1 nativo. El esquema visible confirma las tres columnas de obligaciones, pero no basta para inferir qué migraciones se aplicaron. Antes de desplegar hace falta obtener el ledger y DDL por vía administrativa soportada, crear/restaurar un snapshot en D1 aislada y ensayar el artefacto exacto. No se debe ejecutar el plan contra D1 ni falsificar, renumerar o modificar entradas ya aplicadas.

## Actualización y reversión

La próxima actualización debe conservar el mismo Site, binding D1, propietario, permisos y configuración; aplicar solo migraciones pendientes con el mecanismo soportado por Sites; mantener escrituras de negocio deshabilitadas; y comparar los mismos cortes de saldos, movimientos, reservas, obligaciones, metas, tareas y referencias. El entorno no ofrece hoy evidencia suficiente para certificar ese mecanismo incremental. La reversión ordinaria sería volver al código anterior y dejar intactos los cambios aditivos de esquema; no se revertirían datos ni migraciones automáticamente.

El respaldo lógico de registros obtenido previamente se conserva fuera del repositorio. Es útil para cotejar y reconstruir registros, pero no equivale a una copia íntegra/restaurable de D1 con ledger, DDL, triggers, índices y metadatos internos. No se probó restauración sobre la base viva ni en una instancia productiva.


## Verificación local

Todas las pruebas funcionales requeridas pasan: 208/208, sin omitidas (14 finanzas, 186 MCP, 4 auditoría y 4 recuperación). Pasaron las 45 operaciones/57 escenarios en SQLite y D1/workerd, D1 independiente, proyección de Sites, Worker, esquema, TypeScript, build y controles públicos. `npm audit` reporta cero vulnerabilidades; `audit:public` detecta cero hallazgos en 290 archivos. `lint` termina con cero errores y cuatro advertencias por componentes sin uso. El fallo deliberado `synthetic_missing_table` de `verify:upgrade` es parte del ensayo de rollback y termina con `status=passed`. El estado del CI obligatorio se consulta en el PR de GitHub.
