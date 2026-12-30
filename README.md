# Vida en Orden

Aplicación web para organizar tareas, subtareas, áreas, proyectos, eventos, bitácora y finanzas personales, con un servidor **Model Context Protocol (MCP)** integrado para consultar y, cuando exista autorización autenticada, proponer modificaciones desde ChatGPT.

Está construida con **React, Vinext/Next.js, Cloudflare Workers, D1 y Drizzle**. El transporte MCP se sirve desde `/mcp`. La aplicación conserva sus propias rutas de interfaz y negocio; **MCP no reutiliza `/api/action` para saltarse sus controles**.

La [prueba local de portabilidad con Node y SQLite](docs/PORTABILIDAD_FASE_0.md) documenta los comandos, resultados y límites de la fase 0.

> **Estado de referencia: 30 de noviembre de 2026.** GitHub `main` está en `5f92fd83306b0d6f0081227b78149f799aff074b`; PR #21–#26 están integrados y el CI posterior al merge de #26 aprobó. Este PR prepara la resolución fail-closed de los gates de release y no agrega migraciones.

## Estado del proyecto

**Código oficial integrado:** [`5f92fd83306b0d6f0081227b78149f799aff074b`](https://github.com/JorgeTonos28/Vida_en_orden/commit/5f92fd83306b0d6f0081227b78149f799aff074b). PR #26 añadió la política R1/R2 temporal y R3 por propuesta. Este PR prepara el gate de release y su CI/revisión siguen pendientes.

| Componente | Estado comprobado |
| --- | --- |
| Lecturas MCP | **31 herramientas** de lectura, con autorización, ámbitos privados/compartidos, filtros y paginación. |
| Propuestas y aprobaciones | **13 herramientas adicionales** de propuestas, seguimiento, aprobación y recibos, disponibles únicamente cuando el entorno y sus controles las exponen. |
| Catálogo de negocio | **45 tipos de operación** (tareas, planificación, eventos, finanzas y relaciones), con cobertura automatizada sintética. |
| Motor de ejecución | Diff, revisión/huella, WebAuthn, caducidad, concurrencia, idempotencia, auditoría y comprobaciones atómicas, **probados en SQLite/D1 locales**. |
| Pruebas del commit de referencia | CI posterior al merge de PR #26 aprobado en `5f92fd8`. El PR de gates de release está en revisión y aún no tiene resultado de CI. |
| Migraciones | `main`: `drizzle/0000`–`0015`; `0015` agrega las estructuras de autorización temporal. Este PR no agrega ni ejecuta migraciones. |
| Ejecución MCP alojada | **Pendiente** de habilitación específica y de firmas humanas reales para operaciones alojadas. |
| Instalación MCP en Sites existentes | El instalador integrado en PR #25 fue probado con una proyección sintética del binding D1 del Worker y conserva filas de negocio. |

Los valores de origen permanecen **`false / false / null`**. El PR de gates propone aceptar variables privadas estrictas solo si el SHA configurado coincide con el SHA estampado en el Worker real; una compuerta parcial, un build sin SHA o una discrepancia quedan cerrados. La fusión no publica ni configura Sites. El permiso `synthetic-qa` sigue reservado a una QA aislada.

### Código integrado no equivale a Site actualizado

El repositorio, la versión guardada en Sites, el deployment, la D1 y el estado del plugin son entidades diferentes. Existen instalaciones que permanecen en **fase 2, solo lectura**, aunque `main` ya integre el motor completo. Un merge no actualiza automáticamente sus aplicaciones ni sus datos.

Las propuestas, el registro WebAuthn y la ejecución de negocio conservan sus controles independientes. La política de riesgo está integrada en `main`, pero no está activada en el Site. Consulta el [estado técnico](docs/CURRENT_STATE.md), el [roadmap](docs/ROADMAP.md), la [política de autorización por riesgo](docs/MCP_RISK_BASED_WRITE_AUTHORIZATION.md), la [configuración de aprobación humana](docs/HUMAN_APPROVAL_SETUP.md), el [runbook de activación productiva](docs/PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md) y la [matriz de operaciones](docs/OPERATION_ACCEPTANCE_MATRIX.md).

## Capacidades de la aplicación

- **Organización:** tareas y subtareas, prioridades, dependencias, fechas, áreas, proyectos y bitácora.
- **Agenda:** eventos, planificación y relaciones con tareas y proyectos.
- **Finanzas:** cuentas, ingresos, gastos, ajustes, transferencias y comisiones; categorías y conceptos, presupuestos, obligaciones y ocurrencias, metas y reservas.
- **MCP de lectura:** consultas privadas y compartidas con filtros, paginación, validación de referencias y reportes financieros.
- **MCP de propuestas (cuando esté habilitado):** preparar cambios, revisar su impacto, solicitar aprobación humana, consultar estados y recibos; la **ejecución requiere una autorización adicional**.

Las transferencias entre cuentas propias no deben contabilizarse como ingresos o gastos por su importe principal; solo sus comisiones tienen impacto de gasto. Los cálculos financieros y la integridad referencial dependen de los servicios de dominio existentes; no dupliques el motor contable.

## Desarrollo local

Requisitos: **Node.js ≥ 22.13**, Git y npm. Las pruebas de D1 usan bases temporales **locales**, no instalaciones remotas.

```sh
git clone https://github.com/JorgeTonos28/Vida_en_orden.git
cd Vida_en_orden
npm ci
npm run dev
```

Antes de contribuir, ejecuta las verificaciones obligatorias de [`AGENTS.md`](AGENTS.md). En particular:

```sh
npm run audit:dependencies
npm run test:finance
npm run test:mcp
npm run test:audit
npm run test:recovery
npm run audit:public
npx tsc --noEmit
npm run lint
npm run verify:schema
npm run build
npm run verify:independent
npm run verify:worker
npm run verify:sites
npm run verify:upgrade
```

`verify:independent`, `verify:worker`, `verify:sites` y `verify:upgrade` operan sobre fixtures y D1 locales aisladas. **Sus resultados no certifican el backup ni el ledger de un Site administrado.** `verify:upgrade` ensaya la proyección histórica con aliases hasta 0019 en una base ficticia; `verify:sites` comprueba ahora el instalador MCP mediante el binding de un Worker local. Ninguno debe apuntar a producción. Más información en [ensayo de migración](docs/PHASE2_UPGRADE_REHEARSAL.md) y [procedimiento del instalador](docs/SITES_MCP_SCHEMA_INSTALL.md).

## Instalaciones independientes en ChatGPT Sites

Cada persona crea y administra **su propia instalación**, su D1 `DB`, propietario, audiencia, secretos y versiones. El repositorio no incluye datos reales, claves ni identificadores privados.

Para una instalación **nueva**:

1. Lee [instalación independiente](docs/NEW_INSTANCE_GUIDE.md) y [bootstrap de Sites](docs/SITES_METADATA_BOOTSTRAP.md).
2. Genera el candidato con `npm run prepare:sites -- <ruta-absoluta-nueva>`, partiendo de un commit integrado y verificado.
3. Configura **en privado** el identificador de tu Site en el manifiesto `.openai/hosting.json` y el binding `DB`; la fuente pública solo contiene un marcador.
4. Revisa `npm run verify:hosting` en el candidato privado y completa el flujo oficial de publicación y configuración owner-only.
5. Configura los secretos de identidad indicados en [MCP setup](docs/MCP_SETUP.md) y comprueba identidad, lectura, permisos y estado del motor.

**`prepare:sites` es `freshInstallationOnly`: no es un actualizador para D1 existentes.** Nunca uses una instalación independiente de otra persona, ni copies sus datos, WebAuthn, secretos o identificadores. Consulta también [guía de despliegue](docs/DEPLOYMENT.md) y [portabilidad](docs/PORTABILITY.md).

Para una instalación nueva, completa las migraciones oficiales de `drizzle/` mediante el flujo de Sites. Para una instalación existente compatible, el diagnóstico owner-only está en `/admin/mcp-schema`; el manifiesto fijo añade solo estructuras MCP y columnas aditivas, sin requerir el ledger administrativo.

## Actualizar un Site existente: instalador MCP aditivo

El instalador está diseñado para conservar el mismo Site, binding D1, propietario, URL, acceso, configuración y registros. Se ejecuta explícitamente desde `/admin/mcp-schema` con identidad de propietario; primero devuelve el plan de objetos fijo, luego verifica origen y CSRF antes de aplicar DDL. No es una herramienta MCP y no ejecuta SQL indicado por el usuario.

El instalador:

- Inspecciona `sqlite_master`, `PRAGMA table_info` y columnas base requeridas usando el binding D1 del Worker.
- Compara nombres, tipos, columnas, restricciones e índices/triggers con el manifiesto versionado; solo acepta variantes de columnas declaradas.
- Añade tablas, índices, triggers y columnas faltantes en un lote D1 atómico, incluyendo el singleton de infraestructura que usa los triggers de revisión. Un fallo aborta el lote; un estado ya aditivo puede reintentarse.
- Registra la versión y huella del manifiesto en metadatos MCP privados y una auditoría fija. No altera datos de negocio, migraciones históricas ni `d1_migrations`.
- Se detiene si una estructura existente no coincide con una forma compatible.

Antes de usarlo en un Site real, conserva el respaldo lógico privado acordado y verifica su alcance. El propietario aceptó para esta etapa el riesgo residual de no contar con una exportación integral restaurable de D1. El JSON lógico no incluye todo el DDL, ledger, triggers, índices ni metadatos internos del proveedor. El rollback revierte el código y conserva el esquema aditivo; no intenta eliminarlo ni restaurar D1.

No uses `migrate:fresh`, `DROP`, restauraciones destructivas, SQL enviado por el modelo ni edición manual del ledger. El instalador es compatible solo con el esquema base declarado en `BUSINESS_TABLES`; no es una reparación universal. Consulta la [guía portable](docs/SITES_MCP_SCHEMA_INSTALL.md), [actualización y rollback](docs/UPGRADE_AND_ROLLBACK.md) y [respaldo y recuperación](docs/MCP_BACKUP_RECOVERY.md).

## Autorización y seguridad MCP

- **Lecturas:** se ejecutan dentro del alcance autenticado; no requieren aprobación de cambios.
- **Preparación de propuestas:** no altera registros de negocio; puede crear metadatos de staging.
- **Ejecución:** PR #26 integró la autorización temporal WebAuthn R1/R2 por cinco días y WebAuthn específica R3 de 60 segundos desde `approved_at`. La clasificación se deriva en el servidor. El PR de gates sigue pendiente; no activa el Site y una confirmación textual no es una firma.
- **QA:** el perfil privado de ejecución temporal solo se usa con datos sintéticos, artefacto auditado y autorización administrativa independiente. No se porta a `main` ni a un Site personal.
- **Producción:** el runtime requiere las dos compuertas privadas y un SHA de release que coincida con el build embebido; la política permanece **desactivada por defecto**. La activación tiene un runbook y requiere autorización de despliegue.

Los límites actuales del motor de preparación (2.000 filas fuente entre 17 tablas fuera del historial auditado y 2 MiB por snapshot) pueden denegar planes grandes sin truncar datos. No se han certificado las cuotas efectivas del hosting para escala productiva.

Documentación: [seguridad QA](docs/QA_EXECUTION_SECURITY_REVIEW.md), [aprobación humana](docs/HUMAN_APPROVAL_SETUP.md), [política R1/R2/R3](docs/MCP_RISK_BASED_WRITE_AUTHORIZATION.md), [pruebas alojadas pendientes](docs/QA_HOSTED_EXECUTION_RUNBOOK.md) y [matriz de aceptación](docs/USER_ACCEPTANCE_TESTS.md).

## Contribuciones y mantenimiento

`main` conserva el código común integrado. Trabaja en ramas y abre PR con pruebas, revisión de seguridad y CI; **no hagas push directo a `main`**. Una fusión no autoriza desplegar el Site personal de ningún colaborador.

Lee [`AGENTS.md`](AGENTS.md), [colaboración](docs/COLLABORATION.md), [sincronización Sites/GitHub](docs/SITES_GITHUB_SYNC.md) y [continuidad técnica](docs/DEVELOPMENT_PROGRESS.md). La auditoría de la fuente actual **no acredita el saneamiento del historial público anterior**, todavía documentado como riesgo.

## Licencia

MIT. Las dependencias de terceros conservan sus respectivas licencias; consulta [LICENSE](LICENSE) y [seguridad](docs/SECURITY.md).
