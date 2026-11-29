# Guía para instalar o actualizar Vida en Orden

El repositorio contiene el código compartido; cada Site mantiene su propio proyecto, binding D1, propietario, permisos, secretos y registros. No copies recursos de otra instalación.

## Elegir el escenario

| Escenario | Acción |
|---|---|
| Site nuevo y D1 vacía | Publica la fuente revisada de GitHub con el mecanismo oficial de Sites, crea una D1 propia vinculada como `DB` y aplica la cadena oficial de migraciones de `drizzle/` en orden. |
| Site existente compatible con la app, sin esquema MCP | Actualiza el código del mismo Site conservando su D1. El propietario abre `/admin/mcp-schema`, inspecciona los objetos faltantes y confirma la instalación aditiva del manifiesto fijo. |
| Conflicto o esquema personalizado | No ejecutes SQL manual ni alteres el ledger. Conserva el diagnóstico y prepara un PR que extienda explícitamente el manifiesto y las pruebas de compatibilidad; detén la instalación hasta que esa compatibilidad se revise. |

Consulta [instalación MCP en Sites](SITES_MCP_SCHEMA_INSTALL.md) y [actualización/rollback](UPGRADE_AND_ROLLBACK.md) antes de una operación real. `prepare:sites` genera una distribución para Sites nuevos; no es la vía para una D1 existente.

## Preparar el repositorio

Requisitos: Git y Node.js `>=22.13.0`.

```sh
git clone https://github.com/JorgeTonos28/Vida_en_orden.git
cd Vida_en_orden
git switch -c chore/mi-instalacion
npm ci
npm run verify:schema
npm run build
```

Antes de usar el código, comprueba el `main` vigente, el CI del commit, `AGENTS.md`, `docs/CURRENT_STATE.md` y el procedimiento correspondiente al escenario. El endpoint MCP y los cambios de negocio no quedan habilitados solo por instalar el esquema.

## Site nuevo

1. Crea un proyecto privado de Vida en Orden con Sites y una D1 propia.
2. Configura la base con el binding exacto `DB`.
3. Usa la fuente oficial de GitHub y guarda/publica la versión revisada desde el procedimiento de Sites.
4. Aplica la cadena completa de migraciones oficiales de `drizzle/` en orden. No edites SQL histórico ni uses los datos de demostración en producción.
5. Configura la política owner-only y los secretos propios requeridos por el Site. Los valores privados no se versionan.
6. Mantén `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID` vacío/no fijado. Completar esquema no autoriza escrituras.

## Site existente

1. Inspecciona URL/proyecto, versión, propietario, permisos, variables privadas y binding `DB`.
2. Conserva un respaldo lógico privado y anota conteos, integridad de relaciones y saldos con una fecha de corte. Si el respaldo no incluye DDL o metadatos del proveedor, registra esa limitación.
3. Publica primero el Worker revisado en ese mismo Site, sin cambiar su binding, identidad, permisos ni datos.
4. El propietario abre `/admin/mcp-schema`. El endpoint muestra una huella del manifiesto, una huella del esquema observado, los objetos a añadir y los conflictos. Si algo no coincide, se detiene.
5. Confirma el plan owner-only desde esa página. La aplicación solo ejecuta DDL fijo, versionado y faltante por el binding de la app; no recibe SQL del usuario ni de MCP y no toca `d1_migrations`.
6. Comprueba la interfaz y lecturas, vuelve a comparar los mismos conteos, referencias y saldos, y verifica que las tres compuertas de negocio siguen cerradas.
7. Registra la versión/commit y resultados del cambio en un lugar privado de la instalación.

El instalador compatible no es un migrador general de la interfaz: comprueba las tablas base declaradas y añade los objetos MCP versionados. Es idempotente y falla cerrado ante definiciones inesperadas. Si una actualización requiere otra columna de dominio, incorpora primero su cambio aditivo al manifiesto, con tests y revisión.

## Pruebas locales recomendadas

Para cambios de código, sigue la suite obligatoria en `AGENTS.md`, incluyendo `test:finance`, `test:mcp`, `test:audit`, `test:recovery`, `verify:worker`, `verify:sites` y `verify:upgrade`, junto con TypeScript, lint, build y auditorías. `verify:sites` crea una D1 local con el esquema sintético de una instalación fase 2, instala y repite el manifiesto por medio del Worker compilado, y compara lecturas financieras; no usa credenciales, datos ni bindings de Sites reales.

La suite local no afirma que se haya desplegado o migrado un Site. La publicación y la instalación de esquema son pasos separados y requieren la autorización correspondiente a la instalación propia.

## Instrucción para Codex Sites

```text
Trabaja sobre mi instalación autorizada de Vida en Orden. Lee AGENTS.md, README.md, docs/CURRENT_STATE.md y docs/NEW_INSTANCE_GUIDE.md. Consulta el main y CI vigentes.

Primero identifica si es un Site nuevo o una D1 existente. No crees otro Site para sustituir una instalación existente. En un Site existente, conserva URL, propietario, permisos, configuración, binding DB y todas las filas. Comprueba que el esquema base es compatible y usa /admin/mcp-schema para instalar únicamente el manifiesto MCP fijo. No uses prepare:sites para actualizar D1 existente, no repitas migraciones por sus números, no edites d1_migrations, no uses SQL remoto improvisado y no borres ni reinicialices registros.

Antes de publicar o instalar estructuras, prepara/valida el respaldo disponible y presenta el plan concreto. Mantén desactivados MCP_BUSINESS_WRITES_ENABLED, MCP_PRODUCTION_EXECUTION_ENABLED y MCP_PRODUCTION_EXECUTION_RELEASE_ID. El instalador de infraestructura no equivale a aprobar una propuesta de negocio.

Usa ramas y PR para todo cambio de código; espera revisión y CI. No fusiones automáticamente. No publiques datos personales, respaldos, credenciales, IDs privados ni configuraciones de la instalación.
```
