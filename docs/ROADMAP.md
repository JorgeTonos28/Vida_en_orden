# Roadmap de Vida en Orden

## Estado confirmado · 29 de noviembre de 2026

GitHub `main` está en `67f19af49267011a284002ba1c56b6ecf763ff99`. PR #21–#23 están integrados y el CI posterior a la fusión aprobó. El instalador portable de esquema descrito aquí se trabaja en una rama nueva; requiere PR, CI y revisión antes de integrarse.

La instalación personal no se modifica en esta rama. El primer uso productivo del instalador requerirá autorización específica del propietario después de revisión.

| Fase | Alcance | Estado verificable | Siguiente criterio |
|---|---|---|---|
| 0 | Auditoría, inventario, recuperación, paridad y amenazas | Procedimientos y regresiones locales integrados; cada instalación mantiene sus propios datos y respaldos. | Repetir inventario/respaldo sobre la instalación autorizada antes de cualquier cambio productivo. |
| 1 | Servidor MCP, identidad, owner-only, transporte y lecturas iniciales | Completada. | Mantener compatibilidad y aislamiento de las 31 lecturas. |
| 1.1 | Transporte moderno, headers, notificaciones, límites y conformidad | Implementada. | Suite MCP obligatoria en cada PR. |
| 2 | Paridad de lecturas, relaciones, finanzas, agenda, bitácora y paginación | Código integrado; 31 lecturas preservadas y extendidas. | Verificar de nuevo en el Site después de una publicación autorizada. |
| 3 | Propuestas, diff, huella, aprobación humana, caducidad e idempotencia | Motor y autorización productiva WebAuthn integrados; estructura propuesta todavía no instalada en el Site personal. | Instalar DDL, configurar y registrar WebAuthn propio; comprobar propuestas sin abrir ejecución. |
| 4 | Escrituras no financieras | Adaptadores cubiertos por pruebas sintéticas; ejecución productiva cerrada. | Prueba alojada inocua solo con autorización independiente posterior. |
| 5 | Escrituras financieras y relaciones cruzadas | Adaptadores cubiertos sintéticamente; ninguna prueba ficticia sobre contabilidad real. | Mantener bloqueadas hasta aceptación y autorización específicas. |
| 6 | Adjuntos, informes y endurecimiento | Componentes de texto/CSV/JSON, límites y recuperación implementados; cuotas del host requieren medición. | Aceptación operativa de capacidades de host antes de ampliar su uso. |
| 7 | Publicación, conexión y cierre end-to-end | La paridad de dominio/UI está en `main`; la actualización del Site actual y el instalador portable siguen pendientes. | Revisar/mergear el PR del instalador y solicitar autorización antes de publicar o instalar DDL. |

## Instalador portable de esquema

La rama actual prepara `/admin/mcp-schema`: inspección de la D1 mediante el binding del Worker, comparación contra manifiesto fijo derivado de las migraciones, confirmación owner-only ligada a la huella del esquema y del manifiesto, DDL aditivo por D1 `batch()`, verificación y reintento. No lee ni modifica el ledger, no acepta SQL, no toca datos de negocio y no habilita escritura MCP.

Las instalaciones nuevas siguen la cadena oficial completa de `drizzle/`. El instalador existente solo cubre el esquema base compatible y los objetos/columnas descritos por el manifiesto; no pretende sustituir migraciones de dominio futuras ni reparar una estructura personalizada.

Detalles del estado actual, compatibilidad, recuperación y procedimiento están en [CURRENT_STATE](CURRENT_STATE.md), [SITES_MCP_SCHEMA_INSTALL](SITES_MCP_SCHEMA_INSTALL.md), [UPGRADE_AND_ROLLBACK](UPGRADE_AND_ROLLBACK.md) y [NEW_INSTANCE_GUIDE](NEW_INSTANCE_GUIDE.md). Los informes de aceptación anteriores conservan la evidencia correspondiente a sus commits.
