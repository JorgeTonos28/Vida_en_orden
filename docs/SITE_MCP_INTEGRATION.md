# Integración del código reciente de Sites con MCP

## Estado operativo · 29 noviembre 2026

GitHub `main` está en `67f19af49267011a284002ba1c56b6ecf763ff99`; PR #21, #22 y #23 están fusionados. El código integrado conserva 31 lecturas, 45 operaciones y las tres compuertas de escritura en `false / false / null`. La autorización WebAuthn productiva vence 60 segundos después de `approved_at`; consultar autorización no renueva el plazo.

La instalación personal no recibió este código ni cambió durante este trabajo. Sites usa una fuente interna `cloudflare_artifact`, separada de GitHub. El helper oficial abrió la fuente del mismo Site y puede generar un paquete a partir de un commit interno; no importa automáticamente `main`. Guardar/desplegar requiere el commit interno y el paquete exacto. Push no publica automáticamente.

El flujo de despliegue alojado aplica las migraciones antes de subir el Worker. Las herramientas no exponen snapshot/restore D1, lectura completa de ledger/DDL ni una acción de migración independiente. Si falla la carga tras aplicar DDL, no se debe asumir que la base se revirtió; revisar el ledger antes de reintentar. El historial de versiones permite volver al código, no revierte D1.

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

El catálogo contiene 45 operaciones, incluidas detener y reactivar obligaciones. Las adaptaciones existentes exigen decisión explícita al conservar/cerrar faltantes variables y al decidir si completar una última subtarea completa también su madre. Cambiar modalidad no reescribe pagos históricos; un excedente no reduce importes futuros; detener conserva pagos confirmados y reactivar reutiliza vencimientos existentes.

Toda operación usa el motor de propuestas, autorización autenticada, ejecución atómica, idempotencia y auditoría ya existentes. Las tres compuertas compartidas permanecen `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`. El código integrado no habilita escrituras.

## Divergencia de migraciones

GitHub ya usa `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql` y `0010_mcp_hardening.sql`; el Site evolucionó con migraciones locales `0008`–`0010`, entre ellas `0010_obligation_stops.sql`. No se renombraron ni reescribieron migraciones históricas. GitHub añade `0013_sites_domain_parity.sql` para las tres columnas de modalidades/detención en obligaciones y tablas de staging.

`scripts/sites-upgrade-migration-plan.mjs` solo produce un plan de ensayo: exige un ledger nativo completo, único y contiguo, además del esquema cotejado; asigna nombres nuevos consecutivos después del último ID real y omite únicamente las columnas de obligaciones cuya presencia fue verificada. Nunca aplica SQL ni edita el ledger. En el fixture sintético de Site con 11 migraciones (ocho originales y tres locales), el plan aliasó las seis migraciones GitHub pendientes como 0012–0017. El fallo inyectado en 0017 revirtió tanto el DDL como el registro de esa migración; el reintento conservó las primeras once entradas y los datos.

El ensayo 11→17 no determina el ledger productivo. La sesión no expuso ledger/DDL íntegros ni snapshot D1 nativo con restore aislado. Antes de desplegar hacen falta esos artefactos por procedimiento administrativo soportado y un ensayo del plan real sobre una copia aislada. No ejecutar el plan contra D1 ni falsificar, renumerar o modificar entradas ya aplicadas.

## Actualización y reversión

La publicación sincroniza el código de `main` al repositorio interno de Sites, preserva su manifiesto/configuración privada y genera el paquete desde el commit interno exacto. Sites aplica las migraciones alojadas antes de subir el Worker. El plan incremental depende del ledger real; el ensayo aislado y la revisión del paquete deben preceder a cualquier publicación. Si la carga del Worker falla después del DDL, no asumir que D1 retrocedió. La reversión de código vuelve a una versión Sites anterior; migraciones aditivas y datos permanecen.

El respaldo lógico de registros obtenido previamente se conserva fuera del repositorio. Es útil para cotejar y reconstruir registros, pero no equivale a una copia íntegra/restaurable de D1 con ledger, DDL, triggers, índices y metadatos internos. No se probó restauración sobre la base viva ni en una instancia productiva.


## Verificación

Los PR #21–#23 están fusionados en `main` y su CI obligatorio aprobó. El commit `${sha}` es la referencia pública integrada. Esto no acredita un paquete interno de Sites ni una publicación.

El ensayo sintético de migraciones, las pruebas locales y el CI del repositorio no certifican una copia restaurable ni el ledger real. La solicitud administrativa se envió por el chat de soporte autenticado; su respuesta está pendiente. No se sincronizó el código interno, no se publicó ni migró el Site, y las escrituras alojadas siguen deshabilitadas.
