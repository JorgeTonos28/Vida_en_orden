# Integración del código reciente de Sites con MCP

## Estado operativo · 29 noviembre 2026

PR #21 está fusionado en `main` como `d0166846db9dcbb1805c09d04832426faf3a4601`. Su CI de PR pasó; la ejecución de CI del merge encontró un fallo en el historial de agenda al cruzar UTC con `America/Santo_Domingo`. PR #22 propone el ajuste y una regresión sintética. Esta revisión no ha publicado Sites ni aplicado migraciones.

Las lecturas, servicios de dominio, interfaz y operaciones de propuestas descritos abajo están integrados en GitHub. No se ha demostrado que la instalación personal aloje ese código. El negocio MCP permanece deshabilitado; la ejecución alojada requiere aprobación autenticada y autorización productiva explícita.

## Alcance y estado

PR #21 integró en la base compartida las funciones recientes del Site y adaptó las lecturas y propuestas MCP al mismo modelo de dominio. La integración de código no publicó una instalación ni modificó datos, permisos o secretos. `prepare:sites` continúa siendo exclusivo de instalaciones nuevas.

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


## Verificación

El CI del PR #21 (HEAD `8656a69e3932b5fef7f1976367d12efd8cb6d82b`) pasó. La ejecución del merge `d0166846db9dcbb1805c09d04832426faf3a4601` falló en 1 de 188 pruebas de `test:mcp`; el caso reproducible corresponde a la conversión de timestamps UTC en el historial de agenda. La regresión se reprodujo con datos sintéticos y el ajuste propuesto en PR #22 pasa la prueba focalizada local. El CI completo de PR #22 es el criterio para cerrar esta incidencia.

El ensayo sintético de migraciones, las pruebas locales y el CI del repositorio no certifican una copia restaurable, el ledger real o la compatibilidad de publicación de un Site administrado. No se aplicaron migraciones ni se activaron escrituras alojadas.
