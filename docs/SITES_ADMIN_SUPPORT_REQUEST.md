# Solicitud de procedimiento administrativo para Sites

Estado: borrador preparado, **no enviado**. Este archivo es público: no agregar URL o ID del Site, propietario, binding real, filas, saldos, secretos, credenciales ni respaldos. Completar identificadores privados solo en el chat autenticado de soporte. Esta solicitud no autoriza ninguna operación.

## Texto para soporte

Necesito actualizar **la misma instalación existente** de Vida en Orden, conservando su Site, binding D1, propietario, permisos, configuración y datos. No autorizo crear otro Site, sustituir el binding, reinicializar o restaurar la base viva, ni habilitar escrituras MCP de negocio.

La fuente pública integrada que se propone revisar es `main 67f19af49267011a284002ba1c56b6ecf763ff99` del repositorio oficial. PR #21, #22 y #23 están fusionados. La integración de GitHub no ha publicado el Site. Las tres compuertas de ejecución continúan cerradas: `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`.

El código incluye dos historiales de migración con números repetidos y SQL distinto:

- Site: `0008_income_payment_mode.sql`, `0009_expense_payment_mode.sql` y `0010_obligation_stops.sql`.
- GitHub: `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql`, `0010_mcp_hardening.sql`, y la secuencia posterior hasta `0013_sites_domain_parity.sql`.

No se renumerarán ni repetirán migraciones ya aplicadas. `scripts/sites-upgrade-migration-plan.mjs` prepara aliases secuenciales a partir del ledger real y el esquema cotejado; es un planificador y no ejecuta SQL ni modifica el ledger. El ensayo 11→17 utilizó una base sintética y no permite inferir el ledger del Site existente.

Solicito una instrucción oficial, específica para esta instalación, que confirme:

1. Cómo obtener un snapshot D1 consistente y restaurable con registros, DDL, triggers, índices, ledger y metadatos internos, y cómo restaurarlo en una D1 aislada bajo control del propietario.
2. Cómo consultar el ledger real y el esquema completo, incluidos hashes o contenido de migraciones, para identificar exactamente qué falta.
3. Cómo llevar el commit público indicado al repositorio interno de artefactos de Sites y producir el paquete aceptado por la publicación de **esta misma instalación**. La fusión de GitHub no actualiza Sites automáticamente.
4. Cómo aplicar exclusivamente las migraciones pendientes al binding existente; indicar el orden admitido entre esquema y Worker, comportamiento ante fallo y cómo volver al código anterior sin alterar D1.
5. Qué paso requiere autenticación/confirmación del propietario y qué protección evita usar `prepare:sites`, que es para instalación nueva.

No ejecuten snapshot, restauración, migración, publicación, cambio de permisos/secretos ni habilitación de escrituras con esta solicitud. Primero necesito el procedimiento y el plan exactos para revisarlos y autorizarlos por separado.

## Estado comprobado por esta sesión

Las herramientas disponibles permiten consultar versiones/metadatos, binding, permisos, variables y páginas acotadas de tablas de aplicación. También permiten guardar/desplegar una versión privada si se proporciona el commit interno de Sites y su paquete. El origen de publicación es un repositorio interno de artefactos separado de GitHub; push no publica automáticamente.

Esta sesión no expone snapshot/restore nativo de D1, lectura completa del ledger/DDL ni un ejecutor de migraciones incrementales. El respaldo lógico privado permite cotejar o reconstruir algunas filas, pero no contiene ledger, DDL, triggers, índices y metadatos internos suficientes para restaurar D1 íntegramente. No adjuntar ni subir ese respaldo a GitHub.

## Canal y criterio de cierre

Presentar desde el chat autenticado de soporte en [help.openai.com](https://help.openai.com/). La solicitud no se ha enviado desde esta sesión. La integración estará lista para decidir la publicación cuando exista un procedimiento soportado para copia/ensayo aislado, inspección del ledger/esquema, sincronización del artefacto interno y migración incremental sobre el mismo binding.