# Compatibilidad de migraciones en ChatGPT Sites

## Modos de empaquetado

El código usa `.openai/site-build.json` para decidir qué conjunto de migraciones D1 se incluye en el artefacto de Sites:

| `d1Migrations` | Uso | Artefacto |
|---|---|---|
| `native` (predeterminado) | Site nuevo con D1 propia y vacía. | Copia byte a byte la carpeta canónica `drizzle/`, incluido `_journal.json`; Sites puede aplicar la cadena completa. |
| `existing-site-code-only` | Actualización de código sobre un Site cuya D1 ya está instalada. | El build omite `.openai/drizzle` y el TAR final se genera desde un proyecto temporal que contiene solo `dist/` y `.openai/hosting.json`; no incluye DDL de aplicación ni MCP. |

El repositorio mantiene intactos los SQL canónicos y su journal. El modo `existing-site-code-only` no modifica el ledger nativo `d1_migrations`, las tablas, los índices, los triggers ni los registros. Para un Site existente, las estructuras MCP continúan bajo el instalador fijo y explícito `/admin/mcp-schema`; el GET inspecciona en modo de solo lectura y un POST de instalación requiere confirmación owner-only.

El empaquetador genérico de Sites copia incondicionalmente la carpeta fuente `drizzle/` al TAR, aunque el build ya la haya omitido. Para una actualización existente, ejecuta `scripts/package-existing-site-update.mjs` con la ruta absoluta al `package-site.mjs` instalado por Sites. El script crea un proyecto temporal sin `drizzle/` y llama al empaquetador oficial; el formato final sigue siendo un TAR de `dist/`, pero no puede reintroducir migraciones.

Configura el modo existente solo después de confirmar que el Site ya tiene su D1 compatible:

```json
{
  "d1Migrations": "existing-site-code-only"
}
```

Este modo es para una actualización sin cambio de esquema. Una futura migración real de la aplicación requiere revisión de compatibilidad, ensayo y habilitación deliberada del flujo nativo; no se debe cambiar el modo a ciegas. Una política desconocida o mal formada detiene la compilación.

## Instalación limpia y actualización

- Site nuevo: conserva la cadena oficial completa de migraciones y el mecanismo nativo de Sites.
- Site existente: conserva su historial nativo; un artefacto solo de código no presenta migraciones pendientes al publicador. El esquema MCP se añade o verifica únicamente desde el instalador owner-only, que no lee ni actualiza `d1_migrations`.
- Esquema personalizado o incompatible: el instalador falla cerrado; no se resuelve con aliases, edición manual del ledger ni `CREATE TABLE IF NOT EXISTS` general.

No se alteran retroactivamente las migraciones de GitHub ni se deduce el estado del ledger a partir del número de una migración. El error `table ... already exists` por sí solo no demuestra qué fila del ledger seleccionó Sites.

## Pruebas

`tests/mcp-sites-migration-packaging.test.ts` comprueba que la instalación nueva conserva todos los SQL y el journal byte a byte, que el modo existente elimina incluso un paquete obsoleto en el TAR final (incluida la copia que el empaquetador genérico hace desde la raíz), y que un esquema/ledger/D1 sintéticos permanecen intactos. `npm run verify:upgrade`, `npm run verify:schema` y `npm run verify:sites` comprueban por separado las rutas de migración limpia, el manifiesto MCP y el Worker.

Las pruebas locales de Worker/D1 no sustituyen la comprobación del artefacto guardado ni autorizan una publicación. Antes de publicar un candidato, verifica el SHA de fuente, el SHA embebido y el hash del archivo empaquetado.
