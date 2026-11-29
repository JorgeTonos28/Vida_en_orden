# Actualización incremental y rollback de Sites

## Estado vigente · 29 noviembre 2026

GitHub `main` confirmado por la base vigente de PR #24: `67f19af49267011a284002ba1c56b6ecf763ff99`; PR #21–#23 están fusionados. Esto identifica código integrado, no código publicado en Sites. La instalación personal no se modificó; las tres compuertas de escritura MCP siguen cerradas.

## Capacidades verificadas

- El helper oficial de Sites abre la fuente privada `cloudflare_artifact` y puede producir el paquete desde el commit interno exacto. Esa fuente es independiente de GitHub: el merge o un push público no la sincroniza ni publica automáticamente.
- La credencial de origen consultada indicó que push no publica por sí solo. La secuencia de publicación requiere un commit interno y un paquete reconocidos por Sites.
- El flujo de despliegue alojado ejecuta las migraciones incluidas **antes de subir el Worker**. Por tanto, publicar es una operación que puede cambiar D1 antes de que el nuevo Worker quede activo. Ante fallo o resultado incierto, se debe inspeccionar el ledger antes de reintentar; no asumir que DDL se revirtió.
- Las herramientas disponibles no exponen un snapshot D1 nativo y restaurable, una restauración aislada bajo control del propietario ni una lectura completa del ledger/DDL. La exportación lógica previa solo permite comparar/reconstruir los registros que incluye.
- El historial de versiones permite volver al código. No revierte migraciones ni recupera datos; cualquier restauración de D1 requeriría una copia íntegra probada, conciliación de cambios posteriores y aprobación aparte.

## Divergencia y planificación de migraciones

El Site usó `0008_income_payment_mode.sql`, `0009_expense_payment_mode.sql` y `0010_obligation_stops.sql`. GitHub tiene otras migraciones con los mismos números: `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql`, `0010_mcp_hardening.sql`, y sigue hasta `0013_sites_domain_parity.sql`. Los números no prueban qué se aplicó.

`scripts/sites-upgrade-migration-plan.mjs` acepta evidencia del ledger y esquema reales, propone aliases después del ledger y omite objetos solo cuando su existencia está verificada. Su resultado es `dry_run_only`: no ejecuta SQL ni modifica el ledger. El ensayo local 11→17 es sintético y no determina la instalación personal.

La publicación de Sites ya tiene un paso soportado de migraciones dentro del despliegue; no hay una operación independiente expuesta para “aplicar solo pendientes” ni para previsualizar el ledger real. La garantía incremental depende de obtener el ledger/esquema y un entorno aislado, calcular y revisar aliases con el planificador, empaquetar esas migraciones y dejar que Sites ejecute su migrador alojado normal. No renumerar historia, repetir SQL, editar ledger, improvisar SQL remoto ni ejecutar `prepare:sites` (solo instalaciones nuevas).

## Artefacto y secuencia preparada

La ruta concreta es:

1. Obtener por soporte una copia completa restaurable y un volcado/attestation de ledger y DDL; restaurar la copia en D1 aislada y verificar identidad de filas, referencias y esquema.
2. Correr `sites-upgrade-migration-plan.mjs` contra esa evidencia real. Revisar cada alias y SQL; ensayar el mismo paquete de migraciones en la copia aislada.
3. Sincronizar el código de `67f19af49267011a284002ba1c56b6ecf763ff99` con la fuente interna de Sites, conservando el manifiesto y configuración privada actuales y excluyendo credenciales, D1 local y datos. Crear un commit interno; nunca presentar el SHA público como si fuera el commit interno.
4. Empaquetar desde ese commit interno con el helper oficial. Guardar una versión candidata sin desplegar. Tras autorización productiva específica, desplegar sobre el mismo Site/binding; Sites aplica primero las migraciones empaquetadas y luego sube el Worker.
5. Mantener `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`.

No se ha creado todavía un paquete de actualización porque sus migraciones no pueden determinarse con seguridad antes del ledger real. No se sincronizó el código ni se guardó una versión en Sites.

## Comparación y rollback

Con la misma fecha de corte antes/después, cotejar por cuenta saldos calculados, movimientos confirmados/anulados, comisiones y transferencias sin doble conteo; presupuesto, ingresos previstos/recibidos, reservas y disponible; obligaciones, pagos, metas y aportes; tareas, subtareas, áreas, proyectos, eventos, relaciones y auditoría. Comparar IDs, referencias y valores. Investigar diferencias; no ajustar saldos para forzar coincidencia.

El rollback ordinario es volver al código de la versión Sites anterior en la misma instalación. Las migraciones aditivas y los datos permanecen. No intentar deshacer SQL ni restaurar D1 como parte de ese rollback. Recuperación de base exige copia nativa verificada, revisión de cambios posteriores y autorización independiente.

## Gate actual

La solicitud administrativa fue enviada por el chat autenticado de soporte de OpenAI; la respuesta está pendiente. La única puerta previa a una publicación segura es una ruta administrativa respaldada por soporte que proporcione copia restaurable/restore aislado y evidencia completa del ledger/esquema del binding existente. Con ello se completa el plan real y su ensayo antes de solicitar autorización de despliegue.
