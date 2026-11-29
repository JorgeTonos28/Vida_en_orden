# Roadmap MCP

Este documento distingue el código integrado en GitHub del estado desplegado en cada Site.

## Estado vigente · 29 noviembre 2026

GitHub `main`: `67f19af49267011a284002ba1c56b6ecf763ff99`; PR #21, #22 y #23 están fusionados. El código de paridad de interfaz/dominio, las 31 lecturas MCP, el catálogo de 45 operaciones y la preparación de autorización productiva están integrados. Las tres compuertas de escritura siguen cerradas: `false / false / null`.

La instalación personal permanece sin cambios. El helper oficial abrió su repositorio interno de Sites y puede generar el paquete desde el commit interno. El origen es separado de GitHub; no hay importación automática y push no publica.

Sites ejecuta migraciones alojadas antes de subir el Worker. No hay snapshot/restore nativo ni lectura completa del ledger/DDL disponibles en las herramientas. El planificador 11→17 es sintético; el plan real depende de una attestation y de un ensayo aislado. La solicitud de soporte se envió y espera respuesta.

| Fase | Alcance | Estado verificable | Criterio pendiente |
|---|---|---|---|
| 0 | Auditoría, respaldo, recuperación y paridad | Ensayos locales documentados. No se verificó en herramientas un snapshot restaurable, restore aislado ni ledger/DDL íntegros del destino. | Recibir de soporte el procedimiento y la evidencia del estado real. |
| 1 | Servidor MCP, identidad, transporte y lecturas iniciales | Integrado; la instalación personal conserva su MCP de solo lectura. | Verificar en el Site actualizado. |
| 1.1 | Compatibilidad de transporte y límites | Integrada en GitHub. | Suite de CI para cambios futuros. |
| 2 | Paridad de lecturas, relaciones, finanzas, agenda y bitácora | Integrada en GitHub con las mejoras recientes de dominio/interfaz. | Publicar en el mismo Site y comparar lecturas con la interfaz. |
| 3 | Propuestas, revisión y aprobación autenticada | Motor integrado; autorización productiva WebAuthn preparada, 60 s desde `approved_at`. | Configurar y autorizar tras validar despliegue; mantener gates cerrados mientras tanto. |
| 4 | Escrituras no financieras | 19 operaciones del catálogo utilizan el motor compartido. | Validación alojada autenticada después de aprobación específica. |
| 5 | Escrituras financieras | 26 operaciones; reglas y escenarios locales integrados. | Mantener cerrada la contabilidad productiva; pruebas financieras aisladas. |
| 6 | Límites, evidencia y recuperación | Mecanismos locales implementados; capacidad y cuotas del host no certificadas. | Obtener límites/telemetría oficiales para operación. |
| 7 | Publicación y aceptación de instalación | No completada. Código integrado no implica despliegue. | Resolver copia/restore, ledger/DDL, publicación desde fuente interna y migración incremental del mismo binding. |

## Próximo paso

La [solicitud de soporte](SITES_ADMIN_SUPPORT_REQUEST.md) ya se envió desde el chat autenticado de [help.openai.com](https://help.openai.com/); la respuesta está pendiente. Luego se verificará la evidencia, se preparará el plan con el ledger real y se empaquetará el commit en la fuente interna. No publicar ni migrar sin revisar el plan y obtener autorización específica.

El rollback de código puede volver a una versión Sites anterior; no revierte el esquema ni los datos. La revisión final debe comparar los mismos cortes de saldos, movimientos, comisiones, presupuestos, reservas, obligaciones, metas, tareas, relaciones y auditoría.