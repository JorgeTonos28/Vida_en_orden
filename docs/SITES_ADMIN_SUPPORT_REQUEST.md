# Solicitud de procedimiento administrativo para Sites

Estado: solicitud técnica enviada por el chat autenticado de soporte de OpenAI; respuesta pendiente. Este archivo es público y no contiene identificadores privados del Site, propietario, binding, datos personales, respaldos ni credenciales. El mensaje y cualquier respuesta detallada permanecen en el canal privado. La solicitud no autoriza operaciones.

## Alcance solicitado

Actualizar la misma instalación existente de Vida en Orden, conservando Site, binding D1, propietario, permisos, configuración y todos sus datos. No crear otro Site, sustituir el binding, reinicializar/restaurar la base viva ni habilitar escrituras MCP.

La fuente pública integrada es `main 67f19af49267011a284002ba1c56b6ecf763ff99` del repositorio oficial; PR #21, #22 y #23 están fusionados. La integración de GitHub no publica automáticamente Sites. Las tres compuertas de ejecución siguen cerradas: `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`.

## Divergencia que debe resolverse

El Site y GitHub desarrollaron historiales distintos con los mismos números:

- Site: `0008_income_payment_mode.sql`, `0009_expense_payment_mode.sql`, `0010_obligation_stops.sql`.
- GitHub: `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql`, `0010_mcp_hardening.sql`, y la secuencia continúa hasta `0013_sites_domain_parity.sql`.

No se renumerarán ni repetirán migraciones aplicadas. `scripts/sites-upgrade-migration-plan.mjs` calcula aliases secuenciales solo con un ledger real y un esquema cotejado; es dry-run y no ejecuta SQL ni altera el ledger. El ensayo sintético 11→17 no establece el estado de la D1 existente.

## Capacidad administrativa requerida

Se solicitó al soporte confirmar/proporcionar un procedimiento autorizado para:

1. Obtener un snapshot D1 consistente, completo y restaurable, incluyendo registros, DDL, triggers, índices, ledger y metadatos; y restaurarlo en una D1 aislada bajo control del propietario.
2. Obtener, sin cambios, una lectura/attestation completa del ledger aplicado y del esquema real, con los datos necesarios para identificar migraciones y objetos ya presentes.
3. Importar el commit público al repositorio interno de artefactos y construir el paquete aceptado por Sites para la misma instalación.
4. Aplicar exclusivamente migraciones pendientes al binding existente, indicando la secuencia y qué estado queda si las migraciones se aplican pero falla la subida del Worker.
5. Volver al código anterior sin alterar D1 y aclarar qué cambios de esquema/datos no se revierten.
6. Identificar las confirmaciones del propietario requeridas para cada paso.

El flujo documentado de Sites aplica las migraciones alojadas **antes** de subir el Worker. El helper oficial puede abrir la fuente interna y preparar un paquete de un commit interno; no importa automáticamente GitHub. La subida de código no garantiza reversión de las migraciones.

La primera publicación mantendrá cerradas las tres compuertas MCP. No se solicita ni autoriza ejecutar snapshot/restore, sincronizar o publicar código, migrar D1, cambiar permisos/secretos ni modificar datos.

## Estado y siguiente paso

El mensaje se presentó realmente en el canal oficial de soporte; no hay respuesta visible aún. Cuando llegue, se comprobará que el procedimiento cubre la misma instalación y el binding actual. Hasta tener una copia restaurable/ensayada y una attestation del ledger/esquema, no se puede producir el plan real de aliases con garantías suficientes.

No adjuntar respaldos ni publicar identidad, URL, project ID, binding real, propietario, saldos o filas en GitHub.
