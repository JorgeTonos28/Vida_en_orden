# Estado actual reproducible

## Estado de integración · 29 noviembre 2026

GitHub confirma `main` en `d0166846db9dcbb1805c09d04832426faf3a4601`; PR #21 quedó fusionado. El CI del HEAD de PR #21 (`8656a69e3932b5fef7f1976367d12efd8cb6d82b`) pasó. El CI de la ejecución posterior al merge encontró un fallo en una prueba MCP de agenda: un timestamp UTC que caía en el día siguiente se clasificaba por fecha UTC y quedaba fuera del día `America/Santo_Domingo`. PR #22 propone el ajuste y una regresión focalizada. No se publicó el Site personal ni se modificó su D1.

PR #21 integró la interfaz y los servicios recientes del Site, lecturas MCP compatibles, cálculos financieros compartidos y las operaciones para detener/reactivar obligaciones. El catálogo queda en 45 operaciones. Los flujos de propuestas mantienen autorización autenticada, ejecución atómica, idempotencia y auditoría; `MCP_BUSINESS_WRITES_ENABLED=false` y `QA_EXECUTION_RELEASE_ID=null` siguen cerrados por defecto.

Los archivos de migración local de Sites `0008`–`0010` están conservados byte por byte como fixtures del planificador. La secuencia GitHub conserva sus SQL históricos y agrega `0013_sites_domain_parity.sql`; el planificador asigna aliases nuevos después del ledger y no ejecuta SQL ni modifica el ledger. El ensayo 11→17 es sintético. No se pudo inspeccionar el ledger/DDL completo de una D1 administrada ni obtener una copia nativa/restaurable desde las herramientas disponibles.

La capacidad administrativa disponible permite inspeccionar versiones, binding y páginas de filas de las tablas de aplicación. No ofrece un snapshot nativo de D1, ledger/DDL completos ni una restauración aislada. Una captura lógica privada puede cotejar las filas, pero no reemplaza esas capacidades.

La actualización y publicación de cualquier instalación existente siguen pendientes de un procedimiento soportado, el inventario real del ledger y una autorización productiva específica. El código MCP y las pruebas locales no demuestran ejecución alojada ni habilitan escrituras reales.

GitHub API confirma `main` en `49027763077c0cbfa07a59f3da67b50aeb5cdc28`; la integración está abierta en el PR #21, rama `integration/site-mcp-parity-20261128`. Esta revisión atiende dos hallazgos independientes sobre reactivación. No se publicó en Sites ni se copiaron datos productivos.

El PR incorpora las vistas y servicios recientes de tareas/finanzas/calendario, reglas comunes de fechas, lecturas MCP extendidas y auditoría futura de tareas/notas. El catálogo pasa de 43 a 45 operaciones con detener/reactivar obligaciones. Reactivar usa las mismas reglas que actualizar para los campos revisados; el contrato MCP los acepta y las propuestas muestran los cambios. Si hay un vencimiento abierto con otra fecha, la operación falla antes de modificar datos. Las decisiones sobre faltantes variables y cierre de la tarea madre siguen explícitas. `MCP_BUSINESS_WRITES_ENABLED=false` y `QA_EXECUTION_RELEASE_ID=null` se conservan.

La migración histórica del Site `0010_obligation_stops.sql` colisiona por número con GitHub `0010_mcp_hardening.sql`. Ninguna se renumera retroactivamente: el nuevo SQL compartido es `0013_sites_domain_parity.sql`; un planificador seco asigna aliases consecutivos después del ledger real y omite solo columnas verificadas. El ensayo aislado con datos sintéticos pasó de ledger 11 a 17 y comprobó rollback/reintento. El ledger/DDL real de Sites sigue sin estar disponible, así que no se ha probado ni autorizado una actualización productiva.

El Site personal inspeccionado permanece owner-only, con 31 lecturas MCP y escrituras deshabilitadas. Su respaldo lógico está fuera del repositorio y no es una copia restaurable de toda D1. No se modificó Site, D1, permisos ni secretos. Ver [integración Site/MCP](SITE_MCP_INTEGRATION.md) y [ensayo local de actualización](PHASE2_UPGRADE_REHEARSAL.md).

El commit base pasó 208 pruebas y el CI. Para esta corrección, `tests/mcp-domain-financial.test.ts` pasa 16/16 con las dos regresiones nuevas; TypeScript está aprobado, lint da 0 errores (4 avisos de componentes heredados) y `audit:public` no detecta hallazgos en 290 archivos. El CI del nuevo commit es obligatorio antes de integrar.

La instalación no está lista para publicar: falta un snapshot D1 nativo consistente, ledger/DDL cotejado, restauración en una D1 aislada y confirmar que Sites aplica el código y solo las migraciones pendientes al mismo binding. `prepare:sites` no es un actualizador incremental. No fusionar, publicar ni habilitar escrituras automáticamente.

## Registro histórico de revisión #18 → #19 · 25 noviembre 2026

#19 incorpora por merge normal la corrección f5a0f81 de #18, sin diferencias en lib/tests/app; arnés de backup/restore/upgrade y CI propios preservados byte a byte. El árbol combinado audita 289 archivos sin hallazgos. Las 199 pruebas locales corresponden al mismo código de ejecución validado en #18; el CI de cada HEAD y la nueva conformidad siguen requeridos. Ver DEVELOPMENT_PROGRESS para trazabilidad y estado final de recuperación.

Main oficial 0162720 integra #17, con CI posterior aprobado. La revisión de #18 sobre b72081b solicitó cerrar también el acceso directo a commit; no se considera aprobada por el CI anterior. La corrección exige un autorizador presente, resultado estricto (vencimiento entero/vigente y máximo 15 minutos, release de 40 hex, huella de 64 hex) y convierte fallos a writes_disabled sin efectos. El lote SQL ya no admite vencimiento nulo y registra la autorización siempre en la misma transacción. Recuperar un recibo confirmado sigue siendo lectura idempotente.

Fixtures de ejecución usan permisos administrativos sintéticos firmados y la política real; se retiró el reloj histórico incompatible con el vencimiento SQL. El caso positivo usa aprobación WebAuthn independiente para tarea y gasto ficticios. Validación local: 199 pruebas (14 financieras + 177 MCP + 4 auditoría + 4 recuperación), sin omitidas; 43 operaciones/55 ejecuciones en SQLite y D1, auditoría de 286 archivos sin hallazgos, dependencias/TypeScript/lint/schema/build/D1 independiente y ambos Workers aprobados (4 advertencias previas de lint). CI y nueva conformidad de cada HEAD siguen requeridos. Distribución false/null, sin permisos, overlays, despliegues o cambios en QA. Próximo paso mínimo: QA_HOSTED_EXECUTION_RUNBOOK. Los párrafos posteriores son registros de entregas anteriores; no sustituyen esta nueva revisión.

Estado vigente de código: main ca336b7 (PR #16 integrado, CI verde). PR #17 abierto con diagnóstico tipado, commit 0bcab1c y CI verde. Candidato dependiente feature/qa-execution-authorization implementa autorización temporal exclusiva de QA, todavía doblemente cerrada (false/null), y 43 operaciones/55 ejecuciones por motor SQLite y D1 con firmas sintéticas. 182 pruebas locales aprobadas; ver DELIVERY_READINESS, QA_EXECUTION_SECURITY_REVIEW y OPERATION_ACCEPTANCE_MATRIX. No hay SQL nuevo ni publicación en Sites. La evidencia alojada que sigue corresponde a d193562; no certifica estos candidatos ni ejecución real. Los párrafos con commits anteriores conservan evidencia histórica.

Entrega de recuperación [PR #19](https://github.com/JorgeTonos28/Vida_en_orden/pull/19), implementación a7220a6: verify:upgrade incorporado a CI/AGENTS, export/restore nativo LOCAL con ledger 8→13 (solo cinco pendientes), filas/vistas idénticas y 48 tablas/54 triggers/índice. 2.100 movimientos y 5.000 eventos históricos conservados, negocio cerrado. Suite local de 182 pruebas y controles completos aprobados, auditoría 286 archivos sin hallazgos. PR #18 b72081b con CI verde; no desplegado. PHASE2_UPGRADE_REHEARSAL y SITES_ADMIN_SUPPORT_REQUEST separan ese resultado del bloqueo administrativo de Sites. No recomendar aún actualización personal ni fase 7 completa.

Corte: 25 de noviembre de 2026. Main oficial `d193562` integra #4–#12 y #14, con CI posterior aprobado. La issue #15 cuenta con una QA completamente nueva autorizada, privada, versión 1/entorno 1, esquema hasta 0012:44 herramientas/31 lecturas y propuestas ficticias comprobadas sin negocio. Suite local166 aprobadas y Workers ampliados. Faltan recarga/reconexión visual, cuotas/carga y canal humano propio antes de recomendar activación futura. La issue #13 sigue abierta para respaldo nativo/ledger y upgrade de la instalación anterior, sin modificar. Ver ISSUE15_QA_ACCEPTANCE_REPORT, ISSUE13_ACCEPTANCE_REPORT y DEVELOPMENT_PROGRESS. Código, fuente privada Sites, versión, deployment y aceptación son estados distintos. La exposición histórica no está resuelta; su sustitución permanece suspendida.

## Código integrado y aceptación pendiente

Corrección de auditoría del PR #12 revisada e integrada, **sin actualizar el Site preexistente**; una QA nueva la valida alojada hasta 0012. Revisión prepara sin revocar la vigente y publica sucesora/head/invalidación/autorización/nonces/auditoría en un lote CAS; errores conservan la anterior y carreras no sobrescriben al ganador. Historial audit_log ya no consume el snapshot: se copia solo un marcador indexado por owner y eventos nuevos append-only. Migración aditiva 0012, sin editar SQL anteriores. Ver [seguimiento técnico](PR12_AUDIT_FOLLOWUP.md), [recuperación](ISSUE13_ACCEPTANCE_REPORT.md) y [QA nueva](ISSUE15_QA_ACCEPTANCE_REPORT.md).

La mitigación no elimina el límite conjunto de 2.000 filas fuente de las otras 17 tablas, incluidos archivados/movimientos históricos. No se recortan ni borran datos para aceptar propuestas. Se necesita preparación por conjuntos de lectura para mayor escala; no se declara capacidad productiva completa. El Site descrito abajo conserva 5359d43/SQL hasta 0011: la firma humana previa no prueba este candidato nuevo alojado.

React/Vinext sobre Workers/D1 DB, con servicios de dominio únicos en lib/domain y facades para la UI. MCP nunca llama a /api/action. Tareas/áreas/proyectos mantienen el scope compartido original; finanzas/eventos el propietario autenticado. No se incluyen datos, secretos o configuración de una instalación real.

Motor inmutable de propuestas con staging, diff por acción/impacto, identidad/huella, TTL, replay/idempotencia, concurrencia, WebAuthn, evidencia, batch atómico, auditoría y recibos. 19 acciones no financieras y 24 financieras reutilizan servicios existentes. Se incluyen validación/límites, adjuntos texto/CSV/JSON, informe interno, leases, recuperación y endurecimiento. Ver MCP_PARITY_MATRIX para acciones y excepciones.

SQL originales 0000–0010 intactos; 0011 añade metadata_version. 48 tablas y 54 triggers en el contrato. Para Sites se genera una proyección DDL con hashes; los metadatos se inicializan una vez desde registro o preparación explícitos y autenticados, sin negocio/DDL durante requests. GET, lecturas y denegaciones no inicializan. Nuevas propuestas ligan versión de metadatos a su huella; versiones antiguas/futuras se deniegan sin destruir recibos. Ver SITES_METADATA_BOOTSTRAP.

| Configuración privada | Herramientas | Efectos |
|---|---:|---|
| Sin flags |31 |Lectura; sin bootstrap/mantenimiento |
| Solo ampliaciones |33 |Lectura; informe requiere metadatos inicializados explícitamente |
| Solo propuestas |42 |Lecturas y metadatos/staging |
| Ambos |44 |Las dos superficies anteriores |

Las 31 conservan nombre, contrato, readOnlyHint=true y destructiveHint=false. Las herramientas que mutan metadatos tienen anotaciones acordes. businessWritesEnabled=false en fábrica y transporte: ni APPROVED permite negocio. No existe approve/enroll/SQL en MCP; argumentos, confirmed o un documento no sustituyen la firma humana.

## Publicación y pruebas observadas

**QA nueva de issue #15:** fuente pública d193562, proyección nueva 13 SQL/21 DML diferidas, sin datos/configuración anteriores. Propietario autorizó expresamente creación/publicación/configuración; Sites confirmó versión 1/entorno 1 owner-only y fuente privada trazable.48 tablas nativas inicialmente vacías; health verifica presencia de54 triggers/índice0012.31 lecturas reales (22 válidas/nueve not_found) no inicializan. Preparación inicializa metadatos propios una vez; idempotencia/conflicto, revisión fallida conservada, revisión2 con tarea/cuenta solo staging, INVALIDATED/PENDING_APPROVAL/CANCELLED y commits writes_disabled aprobados. Cero negocio/staging/ejecuciones/credenciales/evidencia; revisión0, metadatos1. Plugin activado por el propietario; no credencial WebAuthn heredada ni firma nueva. Informe consistente vacío y adjunto no confiable sin efectos. Cuotas/CPU/memoria, DDL/ledger completo y recarga/reconexión visual no certificados. Referencia inexistente devuelve error genérico internal_error, con fallo cerrado/regresión de preservación; mejora de diagnóstico pendiente. Ver ISSUE15_QA_ACCEPTANCE_REPORT.

Los párrafos siguientes conservan la evidencia histórica del Site de desarrollo anterior (hasta 0011); no atribuir su firma o configuración a la QA nueva.

El código corregido 5359d43 se publicó desde un commit privado trazable en **el mismo Site nuevo de desarrollo**, owner-only, versión Sites 2/entorno 2, MCP provisionado y 48 tablas alojadas observadas. Los hashes de migraciones coinciden con la versión 1. El propietario creó personalmente su credencial; el servidor verificó el registro y se fijó únicamente su clave pública en una variable privada. Se redesplegó la misma versión con entorno 2, sin código/SQL nuevos. Identidad/URL/deployment permanecen privados; no se cambió la instalación personal ni el Site original.

El candidato a05433d aprobó 143 pruebas, TypeScript, lint sin errores/cuatro advertencias previas, schema sin cambios, build, auditoría fuente 261 archivos/cero hallazgos, npm cero alertas y D1 independiente. Worker completo/proyectado: 31 lecturas, bootstrap, WebAuthn sintético, CSRF, inscripción no confiable, anti-framing y compuerta cerrada; 27 QA API/UI cada uno. CI y clon GitHub aprobados. Servicio alojado sin identidad de visitante denegado 401 en MCP/enrollment; página anti-framing aprobada. Estos resultados no certifican una persona, hardware ni aceptación ChatGPT.

El primer registro humano reportó un 503 «Falta migrar la base MCP», reproducido antes de la primera propuesta. Se corrigió el bootstrap y se añadieron tres regresiones; **146 pruebas (14 financieras,128 MCP,4 auditoría) aprobadas**. Suite completa, CI y clon verificados. El reintento humano terminó correctamente: nonce de registro consumido para el propietario, metadata_version=1 y revisión de negocio 0.

El plugin de desarrollo está conectado:44 herramientas, perfil coincidente con el registro y schemaReady/metadataReady verdaderos (54 triggers). Las 31 lecturas se invocaron en plataforma: 22 válidas/nueve not_found esperados, cero fallos/entidades. Informe consistente, texto no confiable sin aprobación/efectos e idempotencia verificados. El propietario firmó una propuesta ficticia: APPROVED para la misma revisión/huella, evidencia WebAuthn persistida ligada al propietario/clave/origen/desafío y nonce consumido dentro del TTL. Commit devolvió writes_disabled; cero tarea/workspace/ejecuciones y revisión de negocio 0. Esta prueba positiva no habilita ejecución. platformHumanApprovalVerified sigue conservador en false: una prueba de una instalación no cambia la política global. La expiración posterior del plan no borra esta evidencia histórica.

La instalación independiente existente se comprobó sin cambios: fase 2, 31 lecturas, ejecución deshabilitada y cero incidencias referenciales. No se usaron sus datos/configuración para desarrollar.

## Límites vigentes

Registro y firma del propietario ya verificados; código revisado e integrado. Respaldo nativo/ledger, autorización de actualización, habilitación separada y aceptación de ejecución futura siguen pendientes. Dos capturas iguales/restauración lógica en memoria conservan 48 tablas,18 filas,54 triggers e identidad/evidencia; 0012 no cambia datos. No equivalen a snapshot nativo ni a migración alojada. Binarios/OCR, bancos, importación/restauración MCP y acciones inexistentes en la UI no se inventan. Cuotas/carga alojadas y retención de propuestas/evidencia requieren validación/política operativa. Copias históricas, diffs, forks y cachés siguen siendo riesgo abierto.

Las protecciones efectivas consultadas exigen PR/verify y bloquean force/delete, pero admiten cero aprobaciones y no exigen check actualizado con base. La cuenta ejecutora solo lee el oficial y publica en su fork. Se exige revisión humana por procedimiento; no se eluden controles ni se fusiona por tener CI verde.

Continuidad/commits: DEVELOPMENT_PROGRESS. Informe: IMPLEMENTATION_REPORT. Aceptación: USER_ACCEPTANCE_TESTS. Actualización/rollback: UPGRADE_AND_ROLLBACK. Todo distingue verificación local, publicación y aceptación; fase 7 no se declara completada.


## Autorización productiva

El complemento de autorización productiva se prepara en PR #23, dependiente del arreglo de agenda del PR #22. Está separado del permiso QA y vuelve a validar la firma WebAuthn de la propuesta exacta antes de ejecutar. No cambia migraciones ni activa escrituras: los cierres de código y el release ID productivo siguen en falso/nulo. La instalación Sites no recibe este código hasta que el PR se revise e integre y luego se autorice explícitamente una actualización soportada.
