# Roadmap MCP

Este documento distingue el código integrado en GitHub del estado desplegado en cada Site.

## Estado vigente · 29 noviembre 2026

GitHub `main`: `67f19af49267011a284002ba1c56b6ecf763ff99`; PR #21, #22 y #23 están fusionados. El código de paridad de interfaz/dominio, las 31 lecturas MCP, el catálogo de 45 operaciones y la preparación de autorización productiva están integrados. Las tres compuertas de escritura siguen cerradas: `false / false / null`.

La instalación personal permanece sin cambios. La fusión pública no publica Sites: el código debe llegar a la fuente interna de artefactos, y el paquete publicado debe corresponder al commit interno exacto. La sesión permite gestionar versiones de Sites, pero no tuvo el helper de esa fuente para importar y empaquetar el commit público.

La colisión de IDs 0008–0010 está cubierta por un planificador que usa el ledger y el esquema cotejados para crear aliases. El ensayo 11→17 es sintético. El ledger/DDL completo y snapshot/restauración aislada de la D1 real no están disponibles en las herramientas actuales. La solicitud de soporte está preparada, no enviada.

| Fase | Alcance | Estado verificable | Criterio pendiente |
|---|---|---|---|
| 0 | Auditoría, respaldo, recuperación y paridad | Ensayos locales documentados. En esta sesión Sites no expuso snapshot nativo, restore aislado, ledger completo ni DDL íntegro. | Obtener procedimiento administrativo para copia/restauración aislada e inventario del destino. |
| 1 | Servidor MCP, identidad, transporte y lecturas iniciales | Integrado; la instalación personal conserva su MCP de solo lectura. | Verificar en el Site actualizado. |
| 1.1 | Compatibilidad de transporte y límites | Integrada en GitHub. | Suite de CI para cambios futuros. |
| 2 | Paridad de lecturas, relaciones, finanzas, agenda y bitácora | Integrada en GitHub con las mejoras recientes de dominio/interfaz. | Publicar en el mismo Site y comparar lecturas con la interfaz. |
| 3 | Propuestas, revisión y aprobación autenticada | Motor integrado; autorización productiva WebAuthn preparada, 60 s desde `approved_at`. | Configurar y autorizar tras validar despliegue; mantener gates cerrados mientras tanto. |
| 4 | Escrituras no financieras | 19 operaciones del catálogo utilizan el motor compartido. | Validación alojada autenticada después de aprobación específica. |
| 5 | Escrituras financieras | 26 operaciones; reglas y escenarios locales integrados. | Mantener cerrada la contabilidad productiva; pruebas financieras aisladas. |
| 6 | Límites, evidencia y recuperación | Mecanismos locales implementados; capacidad y cuotas del host no certificadas. | Obtener límites/telemetría oficiales para operación. |
| 7 | Publicación y aceptación de instalación | No completada. Código integrado no implica despliegue. | Resolver copia/restore, ledger/DDL, publicación desde fuente interna y migración incremental del mismo binding. |

## Próximo paso

Enviar [la solicitud de soporte](SITES_ADMIN_SUPPORT_REQUEST.md) desde el chat autenticado de [help.openai.com](https://help.openai.com/). El texto está preparado; no se envió desde esta sesión. Tras recibir la respuesta, preparar el plan con el ledger real y un paquete interno exacto. No publicar ni migrar hasta revisar el plan y obtener autorización específica.

El rollback de código puede volver a una versión Sites anterior; no revierte el esquema ni los datos. La revisión final debe comparar los mismos cortes de saldos, movimientos, comisiones, presupuestos, reservas, obligaciones, metas, tareas, relaciones y auditoría.