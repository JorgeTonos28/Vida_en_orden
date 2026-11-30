# Vida en Orden — aceptación final MCP

**Corte:** 30 de noviembre de 2026  
**Base:** GitHub `main` `9250746205718dceea9cbb39a078838725e291e2`  
**Entrega:** PR de cierre en revisión; no fusionado ni publicado desde este sprint.

## A. Estado general de las fases

| Fase | Clasificación | Evidencia / límite |
|---|---|---|
| 0 · seguridad, amenazas y recuperación | Implementado con limitación aceptada | Owner-only, defaults fail-closed, rollback/recuperación y auditoría cubiertos. El respaldo lógico existente no equivale a snapshot integral; el propietario acepta ese riesgo y sus exclusiones. |
| 1 · identidad y lecturas MCP | Implementado y observado | El conector autenticado reconoció al propietario, devolvió 42 herramientas y health disponible. No se hizo una consulta masiva de datos personales durante este sprint. |
| 1.1 · transporte y conformidad | Implementado y probado | Suite de transporte/conformidad del servidor y Worker. |
| 2 · paridad de lecturas | Implementado; referencias observadas | El validador autenticado informó cero incidencias. Las 31 herramientas base y sus límites están en la matriz; el Site se mantiene como fuente de datos. |
| 3 · propuesta y autorización | Implementado y activo en el Site observado | R1/R2 WebAuthn por cinco días; R3 por propuesta y revisión, 60 segundos. Health reportó autorización R1/R2 activa y escrituras efectivas habilitadas. No se alteraron. |
| 4 · acciones no financieras | Implementado y probado sintéticamente | 19 acciones presentes en el catálogo y ejercitadas en SQLite y D1/workerd local; no todas aceptadas individualmente en producción. |
| 5 · acciones financieras | Implementado y probado sintéticamente | 26 acciones en el catálogo; centavos, transferencias, comisiones, reservas, obligaciones, idempotencia y reversión cubiertos. No se usó D1 productiva para pruebas ficticias. |
| 6 · lecturas ampliadas | Implementado, opt-in y no habilitado en el plugin observado | Dos herramientas; evaluación en sección F. La ausencia de cuota/telemetría del host impide certificar límites de producción. |
| 7 · integración y aceptación | Código integrado; aceptación parcial | El Site v63 y GitHub `main` compartían el código antes de este PR. No se publica en este sprint. Quedan pruebas humanas de interfaz/dispositivo y aceptación R3 real si el propietario la instruye. |

## B. Correcciones de código

1. **Categoría financiera incompatible.** En `v2-service.ts`, una categoría válida del propietario cuyo tipo no coincide con `income`/`expense` lanzaba `Error` sin tipo. El motor lo propagaba como `internal_error`. Ahora la incompatibilidad lanza `DomainValidationError` y se traduce a `category_type_mismatch` HTTP 422 con mensaje seguro. Una categoría inexistente o ajena sigue devolviendo el error indistinguible `reference_not_found` 404. Errores desconocidos continúan propagándose sin reclasificación. La regresión cubre ingreso/gasto cruzados, edición, categoría inexistente/ajena, cero propuestas y staging limpio.
2. **Evidencia del recibo.** `verifyExecution()` solo consultaba la firma de `mcp_approval_evidence`; R1/R2 no guardan firma WebAuthn por propuesta y por eso aparecían como `missing`. La verificación ahora distingue `temporary_owner_webauthn` de `proposal_webauthn`. Para R1/R2 comprueba el evento de uso, el digest del permiso, owner, instalación, origen HTTPS, release, catálogo, alcance, duración, vigencia/revocación al ejecutar, desafío consumido y prueba WebAuthn archivada. Devuelve `signatureVerifiedAgainstRecordedKey: null` para dejar claro que no hubo firma por propuesta. Para R3 vuelve a verificar la evidencia WebAuthn individual ligada al digest.

No cambiaron las reglas criptográficas, TTL, riesgo, umbral, esquema D1 ni mecanismos de commit. El audit event ahora registra contexto no secreto del grant (origen, catálogo, instalación, alcance y `authorizedAt`) para que el recibo sea verificable sin registrar desafío, credencial, prueba o clave.

## C. Matriz resumida de aceptación

| Área | Código/pruebas | Evidencia del Site | Pendiente real |
|---|---|---|---|
| Tareas, estados, jerarquía, fechas, proyectos y eventos | 19 operaciones no financieras; casos de relaciones, estados, fechas, rollback y reintentos | Propietario autenticado; uso real de tareas reportado anteriormente | No se ejecutó un UAT individual de las 19 acciones durante este sprint. |
| Ingresos, gastos, transferencias y comisiones | Operación sintética en centavos; fee ACH; conciliación de saldo al libro | Uso real de finanzas reportado anteriormente; referencias sin incidencias | No se ejecutó una operación ficticia en la D1 real. |
| Presupuesto, obligaciones, pagos y recurrencia | Casos parcial/total, variable, detención/reactivación, reserva y no duplicación | Solo lectura de integridad de referencias durante este sprint | Aceptación productiva individual de cada variante pendiente. |
| Metas, aportes, reservas y reversión | Casos de reserva/consumo/restauración, idempotencia y auditoría | Sin escrituras de metas en este sprint | Aceptación alojada específica pendiente. |
| Referencias, permisos, concurrencia y rollback | Suite MCP/Worker/D1 local, CAS, fallo de batch y aislamiento | `validate_references`: cero incidencias | No se sometió la D1 real a prueba concurrente ni destructiva. |
| R1/R2/R3 | Emisión, ejecución sintética, caducidad, revocación, release distinto, replay y firma R3 | Health: auth temporal activa, gates efectivos habilitados | R3 productivo requiere una acción real expresa del propietario; no se simula en producción. |

Las 45 operaciones se ejercitan en **57 ejecuciones sintéticas** y se comparan contra las claves reales de `actionRegistry`; las pruebas pasan en SQLite y D1/workerd local. No afirmar cobertura funcional de la interfaz completa ni aceptación productiva de las 45.

## D. Seguridad

- Release actual y autorización se verifican estrictamente en ejecución; un release distinto no hereda una autorización anterior.
- R1/R2 duran cinco días exactos y se pueden revocar; no usan una firma por propuesta.
- R3 exige firma por propuesta/revisión/digest y ventana de 60 segundos desde `approved_at`.
- El servidor calcula riesgo; RD$50,000 es umbral provisional por propuesta. Las propuestas R2 distintas no se agregan; esa exposición acumulada fue aceptada provisionalmente por el propietario.
- Identidad owner-only, referencias, staging, autorización, idempotencia y auditoría se mantienen. Cualquier fallo crítico requiere cierre/revocación mediante el mecanismo oficial; este PR no cambia gates.
- `get_capabilities` marca `platformHumanApprovalVerified=false` por contrato del servidor; ello no sustituye el health de la autorización propia WebAuthn. Health autenticado sí reportó autorización R1/R2 activa.

## E. Fase 6

**Mantener las dos lecturas ampliadas deshabilitadas en producción por ahora.** Son de solo lectura y owner-scoped, pero no se necesitan para las 42 herramientas observadas y `MCP_EXTENDED_READS_ENABLED` es una configuración separada que no se autorizó cambiar.

- `inspect_attachment_context` admite texto/CSV/JSON suministrado por el modelo hasta 32 KiB, muestra una vista previa limitada, marca la fuente como no confiable y no aprueba ni escribe. No descarga archivos, procesa PDF, hace OCR ni verifica autenticidad. Un detector de frases sospechosas no es protección completa contra prompt injection; el contrato solo garantiza que la herramienta no ejecuta ni autoriza acciones.
- `get_financial_integrity_report` compara vistas del libro de la aplicación, compromisos y movimientos por mes. Lee hasta 500 cuentas y verifica revisión antes/después; devuelve parcial/retry si procede. No compara con el banco y no repara saldos.
- No se midieron cuotas reales de Sites, límites de CPU/memoria, latencia bajo historiales amplios ni carga del host; no hay telemetría administrativa expuesta en esta revisión.

## F. Documentación e incidencias

Se actualizaron ROADMAP, CURRENT_STATE, MCP_CURRENT_STATE, MCP_PARITY_MATRIX, OPERATION_ACCEPTANCE_MATRIX, USER_ACCEPTANCE_TESTS, DEVELOPMENT_PROGRESS, PENDIENTES, SECURITY y los runbooks de autorización/recuperación. La bitácora histórica en `DEVELOPMENT_PROGRESS.md` no se reescribe; este documento la supersede para el estado actual.

- **PR #32:** integrado en `main`; el CI asociado al HEAD fue reportado exitoso. La API de GitHub consultada no devolvió una ejecución específica asociada al SHA de merge.
- **PR #24:** sigue abierto, no mergeable y basado en un SHA anterior; es documental y no se incluyó. No se comentó, cerró ni fusionó.
- **Issue #13:** sigue abierta; describe un Site de desarrollo y migración 0012 anterior, no aprueba cambios a producción.
- **Issue #15:** sigue abierta aunque un comentario documenta la QA aislada completada en PR #16. No se cerró automáticamente.
- **Issues #29, #30, #31:** se mantienen como backlog futuro; no implementadas.

## G. Pruebas, QA y límites

| Verificación | Estado |
|---|---|
| `npm run test:finance` | 14 aprobadas. |
| `npm run test:mcp` | 230 aprobadas; incluye nuevas regresiones financieras/autorización y 45 operaciones en SQLite/D1 local. |
| `npm run test:audit` / `npm run test:recovery` | 4 / 4 aprobadas. |
| TypeScript | `npx tsc --noEmit` aprobado antes de la suite completa. |
| Auditoría pública / dependencias | `npm run audit:public`: 332 archivos, sin hallazgos. `npm run audit:dependencies`: cero vulnerabilidades. |
| Lint | `npm run lint`: sin errores; 4 advertencias preexistentes de imports/componentes sin uso en `components/v2-modules.tsx`. |
| Esquema | `npm run verify:schema`: aprobado; manifest v15, 121 pasos / 113 objetos, migraciones canónicas hasta 0015. Solo inspección local; sin migrar D1 productiva. |
| Build | `npm run build`: aprobado. El empaquetador reportó advertencias existentes de config loader, source maps e imports dinámicos. |
| Instalación independiente | `npm run verify:independent`: aprobada sobre D1 local temporal; cadena de migraciones completa y consulta smoke exitosa. |
| Worker | `npm run verify:worker`: aprobado con Worker local, datos sintéticos y certificado de loopback. |
| Sites | `npm run verify:sites`: aprobado con proyección de esquema Sites sintética; DDL MCP idempotente en la base local de prueba. No contactó el Site original. |
| Upgrade / recuperación | `npm run verify:upgrade`: aprobado en fixture local sintético; rollback del fallo, restauración de ledger, repetición sin cambios y preservación de datos verificadas. El ledger nativo de Sites no es accesible desde esta prueba (`sitesLedgerVerified=false`, `sitesUpgradeVerified=false`). |
| CI completo del PR #33 | Aprobado en la revisión del commit de implementación `1a9e981644aadc73af810323b26f2dc896088f7d`, workflow `46487249878`; todas las etapas del job `verify` terminaron correctamente. El cierre documental posterior del PR dispara una nueva ejecución de CI antes de la revisión/fusión. |
| QA sobre D1 productiva | Ninguna prueba de escritura ni migración. Solo lectura de salud, perfil, capacidades y referencias. |

La instalación reproducible se ejecutó con `npm ci`. También hubo advertencias del entorno sobre `http-proxy` de npm, proxy de Wrangler y carga/esbuild de dependencias; no impidieron la instalación ni las pruebas. La CI del PR aún debe confirmar la matriz GitHub de `.github/workflows/ci.yml`.

## H. Pendientes exclusivamente humanos o externos

- Completar el review/merge del PR final conforme a las protecciones de GitHub; Codex no lo fusiona.
- Ejecutar una operación R3 real solo cuando el propietario la instruya expresamente y la apruebe con WebAuthn.
- Confirmar compatibilidad visual en ChatGPT móvil/voz. Las pruebas automáticas no prueban disponibilidad de herramientas en Voice.
- Medir cuotas/rendimiento solo si Sites expone el panel o logs administrativos con autorización.
- Verificar el nuevo procedimiento Sites-first en una modificación ordinaria futura, guardada/publicada por el mecanismo oficial, sin PR ni sincronización automática. Este sprint crítico no demuestra esa aceptación práctica.

## I. Publicación futura

Este PR no actualiza el Site. Si se decide publicar después del merge: leer de nuevo la fuente interna más reciente; aplicar solo los archivos revisados con comparación de tres vías; conservar `existing-site-code-only`, binding D1 y archivos privados; no incluir migraciones SQL; preparar y comprobar un nuevo SHA embebido antes de cualquier publicación. Un nuevo release invalida las autorizaciones ligadas a release anterior; WebAuthn R1/R2 debe renovarse personalmente después de la publicación autorizada, y ninguna firma R3 se reutiliza. No ejecutar DDL ni cambiar D1 para este cambio de código.

## J. Veredicto

**Listo con limitaciones aceptadas**, una vez que el CI completo del PR sea satisfactorio y exista la revisión humana exigida. El código y las 45 operaciones tienen amplia cobertura sintética y el Site real muestra uso funcional del motor; los únicos límites no eliminables en este sprint son la aceptación productiva individual incompleta, la prueba R3 real deliberadamente no ejecutada, métricas de host no accesibles, compatibilidad móvil/voz no verificada y respaldo lógico no integral ya aceptado. Ninguno autoriza alterar producción durante este cierre.
