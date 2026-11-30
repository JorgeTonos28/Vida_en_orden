# Roadmap de Vida en Orden

## Estado confirmado · 30 de noviembre de 2026

GitHub `main` está en `c37d13147121066bc451fc7320b4944f25f63a73`. PR #21–#27 están integrados y el CI posterior al merge de #27 aprobó. Esta corrección prepara el empaquetado de actualizaciones existentes sin DDL y requiere revisión y CI antes de sincronizarse con Sites.

La corrección no modifica datos ni esquemas. Una publicación futura requiere autorización específica; cualquier activación de escrituras requiere autorización independiente.

| Fase | Alcance | Estado verificable | Siguiente criterio |
|---|---|---|---|
| 0 | Auditoría, inventario, recuperación, paridad y amenazas | Procedimientos y regresiones locales integrados; cada instalación mantiene sus propios datos y respaldos. | Repetir inventario/respaldo sobre la instalación autorizada antes de cualquier cambio productivo. |
| 1 | Servidor MCP, identidad, owner-only, transporte y lecturas iniciales | Completada. | Mantener compatibilidad y aislamiento de las 31 lecturas. |
| 1.1 | Transporte moderno, headers, notificaciones, límites y conformidad | Implementada. | Suite MCP obligatoria en cada PR. |
| 2 | Paridad de lecturas, relaciones, finanzas, agenda, bitácora y paginación | Código integrado; 31 lecturas preservadas y extendidas. | Verificar de nuevo en el Site después de una publicación autorizada. |
| 3 | Propuestas, diff, huella, aprobación humana, caducidad e idempotencia | Motor integrado. R1/R2 usan autorización WebAuthn de propietario por cinco días; R3 conserva WebAuthn específica. Las escrituras productivas siguen cerradas. | Mantener la autorización proporcional al riesgo y sus cierres. |
| 4 | Escrituras no financieras | Adaptadores cubiertos por pruebas sintéticas; ejecución productiva cerrada. | Prueba alojada inocua solo con autorización independiente posterior. |
| 5 | Escrituras financieras y relaciones cruzadas | Adaptadores cubiertos sintéticamente; ninguna prueba ficticia sobre contabilidad real. | Mantener bloqueadas hasta aceptación y autorización específicas. |
| 6 | Adjuntos, informes y endurecimiento | Componentes de texto/CSV/JSON, límites y recuperación implementados; cuotas del host requieren medición. | Aceptación operativa de capacidades de host antes de ampliar su uso. |
| 7 | Publicación, conexión y cierre end-to-end | El instalador portable y la paridad de dominio/UI están en `main`; esta corrección conserva migraciones para instalaciones nuevas y prepara el TAR de código existente desde una raíz temporal sin `drizzle/`. | Completar revisión/CI y solicitar autorización antes de publicar. |

## Instalador portable de esquema

La rama actual prepara `/admin/mcp-schema`: inspección de la D1 mediante el binding del Worker, comparación contra manifiesto fijo derivado de las migraciones, confirmación owner-only ligada a la huella del esquema y del manifiesto, DDL aditivo por D1 `batch()`, verificación y reintento. No lee ni modifica el ledger, no acepta SQL, no toca datos de negocio y no habilita escritura MCP.

Las instalaciones nuevas siguen la cadena oficial completa de `drizzle/`. El instalador existente solo cubre el esquema base compatible y los objetos/columnas descritos por el manifiesto; no pretende sustituir migraciones de dominio futuras ni reparar una estructura personalizada.

Detalles del estado actual, compatibilidad, recuperación y procedimiento están en [CURRENT_STATE](CURRENT_STATE.md), [SITES_MCP_SCHEMA_INSTALL](SITES_MCP_SCHEMA_INSTALL.md), [UPGRADE_AND_ROLLBACK](UPGRADE_AND_ROLLBACK.md) y [NEW_INSTANCE_GUIDE](NEW_INSTANCE_GUIDE.md). La autorización y sus niveles están descritos en [MCP_RISK_BASED_WRITE_AUTHORIZATION](MCP_RISK_BASED_WRITE_AUTHORIZATION.md). Los informes anteriores conservan la evidencia correspondiente a sus commits.
