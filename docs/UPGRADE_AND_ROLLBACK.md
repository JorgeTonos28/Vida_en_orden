# Actualización y reversión

## Regla por tipo de instalación

| Instalación | Procedimiento |
|---|---|
| Nueva | Mantén las migraciones canónicas completas de `drizzle/` y sigue la guía de instalación/bootstrap. |
| Site existente, cambio solo de código | Conserva el ledger nativo y usa `existing-site-code-only` más `scripts/package-existing-site-update.mjs`. El TAR no debe contener `drizzle/` ni SQL. No se ejecuta DDL ni migración. |
| Site existente, esquema MCP compatible que falta | Inspecciona el estado mediante `/admin/mcp-schema` con identidad/CSRF/origen correctos y autorización explícita del propietario. El instalador solo aplica DDL fijo faltante de su manifiesto. Código y esquema son acciones distintas. |
| Esquema personalizado, conflicto o migración de dominio necesaria | Detén el flujo Sites-first ordinario. Diseña y prueba un upgrade específico en bases aisladas, documenta compatibilidad y rollback, y solicita aprobación separada antes de modificar D1. |

El instalador MCP portable no es un migrador general. No uses `migrate:fresh`, no modifiques manualmente `d1_migrations` ni el ledger de Sites y no apliques migraciones canónicas nuevas sobre el Site existente por defecto.

## Actualización Sites-first de código

1. Abre la fuente más reciente del repositorio interno de Sites con el helper oficial. Conserva los cambios no sincronizados; si hay divergencia, reconcilia antes de continuar.
2. Revisa la versión de producción anterior, su SHA, el artefacto, el estado de acceso y el manifiesto privado de sincronización. No reconstruyas desde GitHub si Sites tiene trabajo más reciente.
3. Para un cambio sin esquema, confirma el modo `existing-site-code-only`, construye desde el commit interno exacto y prepara el TAR con `scripts/package-existing-site-update.mjs`. Rechaza el paquete si contiene `drizzle/` o archivos SQL.
4. Verifica proyecto, URL original, propietario/audiencia, binding `DB`, acceso owner-only, origen HTTPS, esquema MCP y configuración privada sin cambiarla incidentalmente.
5. Comprueba que el SHA fuente, el `MCP_BUILD_RELEASE_ID` embebido y el artefacto correspondan exactamente. Si Sites enmascara las variables secretas y el runtime no permite demostrar el release activo, detén la publicación en vez de asumir igualdad.
6. Un nuevo release no hereda una autorización WebAuthn anterior. Tras guardar/desplegar el release exacto, el propietario debe completar otra autorización cuando el MCP lo requiera. R1/R2: cinco días; R3: autorización por propuesta y 60 segundos. No alteres estas reglas ni uses aprobaciones de otro release.
7. Verifica deployment, herramientas MCP, esquema, interfaz, acceso, salud de autorización, y lecturas/conteos financieros contra la misma fecha de corte cuando el alcance lo requiera. Las escrituras de prueba se hacen únicamente en D1 sintética.
8. Registra por separado fuente guardada, pruebas, versión, deployment, hash, rollback y estado de GitHub. La sincronización GitHub solo comienza por orden expresa.

## Lectura correcta del estado de autorización

Un grant R1/R2 solo se considera activo cuando coinciden el propietario, la instalación, el origen, el SHA del build actual, el catálogo y el alcance, la prueba WebAuthn sigue verificándose con la credencial fijada y no ha vencido ni sido revocado. Por tanto, un grant de la versión previa debe mostrarse como inactivo para el nuevo build. `businessWritesEnabled` debe ser falso si falla cualquier gate global o el grant actual.

La página y los endpoints distinguen gates globales, pin/build, grant actual, necesidad de renovar WebAuthn y disponibilidad de la propuesta consultada. Una operación R3 solo está lista si su aprobación WebAuthn individual está vigente; el grant R1/R2 nunca la sustituye. `phase: 3`, `extendedReadsEnabled` y `platformHumanApprovalVerified` describen capacidades distintas y no deben utilizarse como sustitutos del estado de ejecución.

## Historia de migraciones

Las migraciones publicadas no se renumeran ni editan retroactivamente. En instalaciones nuevas se ejecuta la cadena oficial completa. En un Site existente se conserva el historial nativo; el instalador `/admin/mcp-schema` usa el manifiesto MCP versionado y aplica únicamente objetos/columnas faltantes que haya validado. No consulta ni modifica `d1_migrations`. El `main` reconciliado contiene la cadena canónica MCP hasta `0015`; su presencia en GitHub no la convierte en una migración pendiente para un Site existente.

La validación del instalador compara definiciones en `sqlite_master` y columnas de `PRAGMA table_info`, incluidos tipo, nulabilidad, valor predeterminado y clave primaria; solo acepta variantes históricas declaradas y se detiene ante conflictos. La colisión histórica entre el `0010` de Sites y el `0010_mcp_hardening.sql` de GitHub no se resuelve renumerando migraciones ni editando el ledger. `scripts/sites-upgrade-migration-plan.mjs` es una herramienta local de proyección/ensayo, no un migrador remoto ni requisito del instalador portable.

El modo `existing-site-code-only` es obligatorio para publicar código sobre el Site existente sin cambios de esquema. El empaquetador genérico de Sites vuelve a copiar `drizzle/` desde la raíz y puede reproducir DDL ya instalado; por eso nunca uses ese paquete para una actualización de código de la instalación existente. Los archivos del instalador y las migraciones originales siguen disponibles para sitios nuevos.

Un cambio futuro de esquema debe tener migración aditiva compatible, pruebas de upgrade y reversión en bases sintéticas, análisis de los objetos/productos afectados y revisión reforzada. No conviertas una publicación rápida de UI en una actualización de esquema.

Si falla el lote DDL transaccional del instalador, vuelve a inspeccionar y confirma el rollback antes de reintentar. Si el DDL confirmó pero no se pudo escribir la marca de instalación, el instalador idempotente puede reanudarse tras verificar el estado. La instalación de esquema MCP y la autorización para escrituras de negocio son acciones distintas.

## Reversión

- Conserva una versión anterior funcional de Sites antes de publicar.
- Si falla el código, usa el rollback oficial de Sites para volver a la versión anterior. Verifica Worker, UI, identidad, permisos, binding, MCP y lecturas.
- El rollback de código no revierte D1, migraciones, secretos ni revisión de entorno. No ejecutes `DROP`, restauraciones lógicas o cambios manuales del ledger como parte del rollback.
- Si el runtime no acepta el release, la autorización es inválida o los datos/saldos/referencias difieren, detén las ejecuciones y conserva el estado para diagnóstico. No escribas ni reconcilies registros a ciegas.
- Solo procede con recuperación de datos conforme a `MCP_BACKUP_RECOVERY.md`, con corte, alcance y consecuencias identificados y autorización específica. El riesgo residual del respaldo lógico disponible fue aceptado; no es un bloqueo para una actualización de código ni autorización para restaurar.

## Verificación local y límites

`verify:sites`, `verify:upgrade` y `test:mcp` usan bases locales sintéticas. Comprueban la ruta Worker/D1 y el manifiesto, pero no sustituyen la comprobación de un deployment administrado por Sites. No copies datos productivos ni uses la D1 remota para pruebas.
