# Actualización y reversión

## Regla por tipo de instalación

| Instalación | Procedimiento |
|---|---|
| Nueva | Fuente oficial de Sites y migraciones completas de `drizzle/` en orden. `prepare:sites` solo genera esta distribución nueva. |
| Existente, compatible, sin motor MCP | Publica una versión revisada en el mismo Site/binding; inspecciona y aplica el manifiesto fijo desde `/admin/mcp-schema`. No requiere leer ni cambiar el ledger histórico para añadir el esquema MCP declarado. |
| Esquema personalizado, incompleto o en conflicto | Detén la instalación. No fuerces SQL ni cambies el ledger. Añade compatibilidad mediante código, manifiesto y pruebas revisados antes de reintentar. |

El instalador portable no es un migrador general de toda la aplicación. Ver [procedimiento del instalador MCP](SITES_MCP_SCHEMA_INSTALL.md). Si una versión futura cambia el esquema de dominio fuera de los objetos/columnas declarados, debe incluir migración oficial nueva, aditiva y compatible, o ampliar el manifiesto explícitamente.

## Publicaciones de código en el flujo Sites-first

Para un Site existente, cambios ordinarios se desarrollan sobre la fuente de Sites sin sincronización inmediata con GitHub. Antes de cada publicación, revisar el diff efectivo del Site, probar la ruta afectada y confirmar la fuente y el artefacto actuales. No sobreescribir cambios internos más recientes con un checkout de GitHub anterior. Un cambio documental en la fuente no requiere automáticamente una versión funcional nueva.

En actualizaciones sin cambios de esquema usar el modo **`existing-site-code-only`**, con el empaquetado temporal verificado que omite `drizzle/` y SQL incluso si el empaquetador genérico intenta reinsertarlos. No usar esta modalidad para ocultar una migración que sí sea necesaria. La D1 y el historial de migraciones quedan intactos.

En una instalación ya activada con MCP productivo, una nueva compilación de código cambia el SHA del release. Verificar exactamente la fuente, `MCP_BUILD_RELEASE_ID`, el artefacto y el identificador privado esperado antes del despliegue. La autorización WebAuthn previa está ligada al release y debe renovarse por intervención del propietario siguiendo el canal oficial. Si no puede hacerse de manera segura, detener la publicación. No eliminar las verificaciones, reutilizar firmas antiguas ni dar por activadas escrituras por el mero éxito del deployment.

Al sincronizar GitHub por lotes, un merge ya aplicado funcionalmente en Sites no exige republicación. En caso de divergencia, realizar reconciliación de tres vías y validar los cambios; el rollback de versión revierte código pero no transacciones ni DDL. Ver [flujo Sites/GitHub](SITES_GITHUB_SYNC.md).

## Preparación de una actualización existente

1. Confirma el commit integrado y el CI del código candidato. Publicar un merge no actualiza automáticamente ningún Site.
2. Comprueba el proyecto de destino, su versión, owner-only, configuración y que el binding del Worker continúa siendo `DB`.
3. Conserva una exportación lógica privada actualizada y comprueba lectura, relaciones y cálculos. Anota antes del cambio los conteos y saldos necesarios para comparar. El respaldo lógico no conserva necesariamente metadatos internos del proveedor, DDL completo ni ledger.
4. Construye el paquete desde la fuente exacta y vigente de la instalación mediante el mecanismo oficial de Sites. Conserva URL, propietario, permisos, configuración y binding. Para una instalación nueva, mantener las escrituras cerradas hasta su activación autorizada; para una instancia productiva ya habilitada, verificar previamente las compuertas/release y completar la autorización del nuevo release por el canal oficial, sin reutilizar la firma anterior.
5. Publica el Worker de código. Si la actualización necesita estructuras MCP, el propietario inicia `/admin/mcp-schema`, revisa el manifiesto y autoriza el lote DDL fijo después del diagnóstico. No se ejecuta durante build, despliegue, lecturas ni a través de MCP.
6. Verifica interfaz, binding, identidad/permisos, lecturas MCP, herramientas de propuestas configuradas, conteos/referencias y saldos contra el mismo corte. Comprueba el estado efectivo de las compuertas y autorización según el modo de esa instalación: cerradas en una instalación nueva no activada, o con release/permiso nuevos verificados en producción habilitada.

La autorización para publicar código y la autorización de la página owner-only para añadir esquema son acciones distintas. La aprobación para instalar infraestructura no habilita operaciones de negocio.

## Historia de migraciones

Las migraciones publicadas no se renumeran ni se editan retroactivamente. En instalaciones nuevas se ejecuta la cadena oficial completa. Para el esquema MCP compatible de una instalación existente, el instalador obtiene las sentencias DDL desde el manifiesto generado y aplica solo objetos/columnas faltantes después de verificarlos directamente en D1. `main` incluye las migraciones MCP canónicas hasta `0015`, cuya autorización temporal ya está integrada. No consulta ni modifica `d1_migrations`.

Esto evita la colisión numérica histórica del `0010` original de Sites con el `0010_mcp_hardening.sql` de GitHub: los identificadores se conservan y la actualización MCP compatible usa definiciones comprobadas, no ordena ni reproduce aliases del ledger. El planificador histórico `scripts/sites-upgrade-migration-plan.mjs` sigue siendo una herramienta de proyección/ensayo; no se usa como migrador remoto ni como requisito para el instalador portable.

El manifiesto fija SQL generado y revisado, compara las definiciones en `sqlite_master`, los campos en `PRAGMA table_info`, y valida las columnas existentes contra sus tipos, nulabilidad, valores predeterminados y claves primarias. Solo admite las variantes históricas explícitas producidas por las migraciones compartidas. Un conflicto detiene la operación.

## Rollback

- Si falla una publicación, vuelve al código de la versión previa mediante la función de versión de Sites. Esto revierte el Worker/UI, no los cambios de D1.
- Conserva las estructuras MCP aditivas. El código anterior no depende de ellas; no hagas `DROP` ni reviertas el ledger.
- No ejecutes una restauración lógica como parte automática del rollback. Úsala solo con autorización explícita y después de identificar qué datos se reemplazarían y desde qué corte.
- Si el instalador falla durante su lote DDL, el lote transaccional se revierte; vuelve a inspeccionar. Si el DDL confirmó pero falló el registro de la marca, repite el instalador para completar el marcador.
- Si los datos, saldos o referencias no coinciden tras publicar, detén nuevas escrituras y determina el origen antes de restaurar o corregir registros.

## Verificación local y límites

La suite `verify:sites`, `verify:upgrade` y `test:mcp` usa bases locales sintéticas. Comprueba la ruta de D1 del Worker y el comportamiento del manifiesto, pero no sustituye validación del Site administrado. No se usan operaciones de prueba ni fixtures sobre contabilidad real.
