# Compatibilidad de migraciones en ChatGPT Sites

## Estado vigente · 29 de noviembre de 2026

GitHub `main` está en `67f19af49267011a284002ba1c56b6ecf763ff99`. El PR #25 prepara el instalador portable descrito en [SITES_MCP_SCHEMA_INSTALL.md](SITES_MCP_SCHEMA_INSTALL.md); su CI está en curso y falta revisión. El mecanismo aún no se ha ejecutado en un Site productivo.

La ruta histórica `prepare:sites` sigue siendo `freshInstallationOnly`. Para un Site nuevo se aplican sus migraciones oficiales completas mediante Sites. Para un Site existente compatible, el Worker puede inspeccionar el D1 al que ya está ligado y ejecutar el manifiesto fijo `/admin/mcp-schema`; esta ruta no consulta, falsifica ni actualiza `d1_migrations`.

El instalador deriva sus sentencias de esquema de las migraciones versionadas, valida objetos y columnas existentes contra variantes conocidas, añade únicamente faltantes en un lote D1 y verifica el resultado. `main` llega a `0014`; este PR agrega `0015` aditivamente. La versión del manifiesto sigue al identificador más alto de migración; toda ampliación debe añadir una migración nueva, nunca reescribir una aplicada. Se detiene ante un esquema no reconocido. Detalles de seguridad, huellas, recuperación y rollback están en la guía del instalador.

## Matriz

| Destino | Método | Requisito de ledger |
|---|---|---|
| Site nuevo con D1 propia vacía | `prepare:sites`, migraciones oficiales completas y binding `DB`. | Sites mantiene y aplica el ledger oficial como parte de la instalación nueva. |
| Site existente, esquema base compatible y sin infraestructura MCP | Publicar el Worker revisado en el mismo Site y confirmar el manifiesto desde `/admin/mcp-schema`. | No se requiere leer ni modificar el ledger para añadir el esquema MCP descrito. |
| Site existente con parte del MCP ya instalado | El instalador compara restricciones, SQL y columnas y añade únicamente faltantes compatibles. | No se requiere el ledger; las formas parciales deben estar enumeradas por el manifiesto. |
| Esquema personalizado o incompatible | El instalador falla cerrado; ampliar compatibilidad en una rama/PR con fixtures. | No se resuelve mediante aliases ni edición manual. |
| Migración nueva de dominio fuera del manifiesto | Crear migración oficial aditiva versionada, actualizar el modelo/manifiesto y probar antes de publicar. | Usar el flujo de migración oficial de Sites si esa migración no forma parte del instalador compatible. |

La colisión histórica `0010_obligation_stops.sql` / `0010_mcp_hardening.sql` queda contenida porque el instalador inspecciona D1 y aplica objetos fijos declarados, en lugar de ejecutar migraciones homónimas por su número. Los archivos originales permanecen intactos. El planificador `scripts/sites-upgrade-migration-plan.mjs` sigue disponible para ensayos locales; no es requisito del instalador ni un migrador remoto.

## Qué prueba la compatibilidad

`npm run verify:sites` prepara un esquema de Site fase 2 sintético, carga datos ficticios, llama al endpoint compilado del Worker con binding D1, instala y vuelve a instalar el manifiesto, valida referencias y compara saldos/presupuesto. `test:mcp` cubre columnas y definiciones en conflicto, objetos MCP parciales, rollback del lote, fallo/reintento del marcador y controles de identidad, origen y CSRF.

La suite confirma el comportamiento local de Worker/D1. No sustituye una autorización para publicar ni demuestra que el nuevo código esté desplegado en un Site administrado. Tras autorizar una actualización real, verificar el mismo proyecto/binding, interfaz, lecturas y datos con el procedimiento de [actualización/rollback](UPGRADE_AND_ROLLBACK.md).
