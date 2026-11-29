# Estado actual reproducible

## Corte actual · 29 noviembre 2026

El `main` público vigente de Vida en Orden es `67f19af49267011a284002ba1c56b6ecf763ff99`. PR #21, #22 y #23 están fusionados. Este SHA identifica el código integrado en GitHub, no el código alojado en el Site personal.

La instalación personal no se modificó. No se publicó código ni se cambiaron D1, permisos, variables o registros durante este trabajo.

El código compartido incluye paridad de interfaz y dominio, 31 lecturas MCP, un catálogo de 45 operaciones y autorización productiva WebAuthn ligada a la propuesta exacta. La ventana de autorización vence 60 segundos después de `approved_at`; comprobarla de nuevo no renueva el plazo. Las tres compuertas de escritura siguen cerradas: `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`.

Las migraciones del Site y GitHub divergen en 0008–0010. El planificador solo prepara aliases con el ledger real; su ensayo 11→17 es sintético. Las herramientas disponibles no exponen ledger/DDL íntegros ni snapshot nativo restaurable o restore aislado. La exportación lógica privada sirve para cotejar filas, pero no recupera D1 completa.

Sites usa una fuente interna `cloudflare_artifact`, separada del GitHub público. El push no publica. Las operaciones nativas de versión requieren el commit interno vigente y su paquete. Esta sesión no accedió al helper de esa fuente ni preparó el artefacto. El historial de versiones permite volver a código anterior, pero no revierte esquema ni datos.

La solicitud de soporte está preparada y no se envió: esta sesión no dispone de un canal de envío administrativo. Para completar la preparación se necesita un procedimiento autenticado para copia/restauración aislada, lectura del ledger/esquema y migración incremental del mismo binding, más la ruta para generar el paquete interno desde el commit público. No usar `prepare:sites` como actualización.

## Funcionalidad integrada

PR #21 integró las mejoras recientes de interfaz/dominio, las 31 lecturas MCP compatibles y las adaptaciones del catálogo. PR #22 corrigió una discrepancia de fecha local en agenda. PR #23 preparó autorización productiva WebAuthn con caducidad fija. Los detalles están en [SITE_MCP_INTEGRATION.md](SITE_MCP_INTEGRATION.md).

## Estado de publicación

- **Integrado en GitHub:** `67f19af49267011a284002ba1c56b6ecf763ff99`.
- **Artefacto preparado para Sites:** no; falta importarlo al repositorio interno y generar el paquete admitido.
- **Probado en Sites:** no; la instalación personal no recibió el candidato.
- **Migrado o desplegado:** no; Site y D1 permanecen sin cambios.

## Registro histórico de revisión #18 → #19 · 25 noviembre 2026

#19 incorpora por merge normal la corrección f5a0f81 de #18, sin diferencias en lib/tests/app; arnés de backup/restore/upgrade y CI propios preservados byte a byte. El árbol combinado audita 289 archivos sin hallazgos. Las 199 pruebas locales corresponden al mismo código de ejecución validado en #18; el CI de cada HEAD y la nueva conformidad siguen requeridos. Ver DEVELOPMENT_PROGRESS para trazabilidad y estado final de recuperación.

Main oficial 0162720 integra #17, con CI posterior aprobado. La revisión de #18 sobre b72081b solicitó cerrar también el acceso directo a commit; no se considera aprobada por el CI anterior. La corrección exige un autorizador presente, resultado estricto (vencimiento entero/vigente y máximo 15 minutos, release de 40 hex, huella de 64 hex) y convierte fallos a writes_disabled sin efectos. El lote SQL ya no admite vencimiento nulo y registra la autorización siempre en la misma transacción. Recuperar un recibo confirmado sigue siendo lectura idempotente.

Fixtures de ejecución usan permisos administrativos sintéticos firmados y la política real; se retiró el reloj histórico incompatible con el vencimiento SQL. El caso positivo usa aprobación WebAuthn independiente para tarea y gasto ficticios. Validación local: 199 pruebas (14 financieras + 177 MCP + 4 auditoría + 4 recuperación), sin omitidas; 43 operaciones/55 ejecuciones en SQLite y D1, auditoría de 286 archivos sin hallazgos, dependencias/TypeScript/lint/schema/build/D1 independiente y ambos Workers aprobados (4 advertencias previas de lint). CI y nueva conformidad de cada HEAD siguen requeridos. Distribución false/null, sin permisos, overlays, despliegues o cambios en QA. Próximo paso mínimo: QA_HOSTED_EXECUTION_RUNBOOK. Los párrafos posteriores son registros de entregas anteriores; no sustituyen esta nueva revisión.

Estado vigente de código: main ca336b7 (PR #16 integrado, CI verde). PR #17 abierto con diagnóstico tipado, commit 0bcab1c y CI verde. Candidato dependiente feature/qa-execution-authorization implementa autorización temporal exclusiva de QA, todavía doblemente cerrada (false/null), y 43 operaciones/55 ejecuciones por motor SQLite y D1 con firmas sintéticas. 182 pruebas locales aprobadas; ver DELIVERY_READINESS, QA_EXECUTION_SECURITY_REVIEW y OPERATION_ACCEPTANCE_MATRIX. No hay SQL nuevo ni publicación en Sites. La evidencia alojada que sigue corresponde a d193562; no certifica estos candidatos ni ejecución real. Los párrafos con commits anteriores conservan evidencia histórica.

Entrega de recuperación [PR #19](https://github.com/JorgeTonos28/Vida_en_orden/pull/19), implementación a7220a6: verify:upgrade incorporado a CI/AGENTS, export/restore nativo LOCAL con ledger 8→13 (solo cinco pendientes), filas/vistas idénticas y 48 tablas/54 triggers/índice. 2.100 movimientos y 5.000 eventos históricos conservados, negocio cerrado. Suite local de 182 pruebas y controles completos aprobados, auditoría 286 archivos sin hallazgos. PR #18 b72081b con CI verde; no desplegado. PHASE2_UPGRADE_REHEARSAL y SITES_ADMIN_SUPPORT_REQUEST separan ese resultado del bloqueo administrativo de Sites. No recomendar aún actualización personal ni fase 7 completa.

Corte: 25 de noviembre de 2026. Main oficial `d193562` integra #4–#12 y #14, con CI posterior aprobado. La issue #15 cuenta con una QA completamente nueva autorizada, privada, versión 1/entorno 1, esquema hasta 0012:44 herramientas/31 lecturas y propuestas ficticias comprobadas sin negocio. Suite local166 aprobadas y Workers ampliados. Faltan recarga/reconexión visual, cuotas/carga y canal humano propio antes de recomendar activación futura. La issue #13 sigue abierta para respaldo nativo/ledger y upgrade de la instalación anterior, sin modificar. Ver ISSUE15_QA_ACCEPTANCE_REPORT, ISSUE13_ACCEPTANCE_REPORT y DEVELOPMENT_PROGRESS. Código, fuente privada Sites, versión, deployment y aceptación son estados distintos. La exposición histórica no está resuelta; su sustitución permanece suspendida.

## Referencias

- [Integración Site/MCP](SITE_MCP_INTEGRATION.md)
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md)
- [Ensayo local](PHASE2_UPGRADE_REHEARSAL.md)
- [Solicitud administrativa](SITES_ADMIN_SUPPORT_REQUEST.md)
