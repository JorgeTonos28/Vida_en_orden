# Gate de prepublicación para un Site existente

## Alcance y separación de controles

`verify:hosting` conserva su auditoría estricta de la cadena completa `drizzle/` y sigue siendo obligatoria para instalaciones nuevas y proyecciones públicas. Sus hallazgos de DML histórico en `0008` y `0010` no se corrigen, renombran ni ocultan.

Una actualización sobre la D1 de un Site ya instalado usa el control complementario `verify:hosting:existing-site-code-only`. Este modo no aprueba una instalación nueva, no ejecuta SQL y no sustituye el instalador administrativo. La política actual admite únicamente el estado instalado v19 y las adiciones revisadas v20→v21 del issue #56, o una futura actualización de solo código con el esquema ya en v21. Otros linajes, manifiestos o saltos se rechazan hasta documentar y probar una matriz nueva.

## Evidencia que debe ser reciente y verificable

Antes de ejecutar el gate, registra en un JSON temporal fuera del repositorio una proyección sin secretos de estas lecturas oficiales, con antigüedad máxima de 15 minutos:

- `Sites.get_site` y `list_site_versions`: identidad del proyecto, estado activo, rol propietario, versión y SHA publicados, deployment exitoso y política personalizada con exactamente el propietario, sin grupos ni visitantes externos.
- Lectura de D1 del binding `DB`: nombres de tablas, columnas de `finance_transactions` y `mcp_stage_finance_transactions`, y la fila singleton de `mcp_schema_installation` (versión y digest). No incluyas filas financieras, IDs de instalación, correo, cookies, tokens, secretos, CSRF ni datos de propuestas.
- GET owner-authenticated de `/api/admin/mcp-schema`: compatibilidad y preparación del manifiesto instalado, sin conflictos ni objetos pendientes. El POST no se ejecuta durante esta fase.
- `Sites.get_environment_variables`: presencia de `MCP_SITE_PROJECT_ID` marcada como secreta; compara el valor dentro del proceso contra el `project_id` oficial y conserva solo `siteProjectIdMatchesSite: true/false`. Nunca guardes ni imprimas el valor.
- Manifiesto candidato generado, SHA completo del `HEAD`, SHA que lleva el Worker compilado y SHA-256 del TAR final.

El objeto debe usar `schemaVersion: 1`, `provenance: "official-sites-tools+owner-authenticated-schema-endpoint"`, `observedAt`, y secciones `site`, `database`, `compatibility`, `runtimeConfiguration`, `candidateManifest` y `release`. `runtimeConfiguration.siteProjectIdMatchesSite` debe ser `true`. No guardes el JSON de evidencia en el TAR ni en GitHub. Si falta cualquier lectura o la ventana temporal venció, vuelve a consultar; no completes campos por inferencia.

## Ejecución

1. Abre la fuente privada más reciente con el helper oficial de Sites. Verifica que el árbol esté limpio y que su `HEAD` sea la fuente que se va a preservar. No abras GitHub como sustituto.
2. Conserva `.openai/site-build.json` en `existing-site-code-only`; confirma que `.openai/hosting.json` identifica el mismo Site y el binding `DB`. Configura `MCP_SITE_PROJECT_ID` como secreto en el entorno de Sites, sin imprimir el valor, y compara internamente que sea igual al `project_id` oficial. Reabre el entorno para comprobar presencia y condición secreta.
3. Finaliza el commit privado antes de compilar. Inyecta `MCP_BUILD_RELEASE_ID` igual al SHA completo del `HEAD`; compila una sola vez.
4. Empaqueta el `dist` existente con el helper oficial de Sites a través de `scripts/package-existing-site-update.mjs`; el empaquetador no compila.
5. Ejecuta:

   ```text
   npm run verify:hosting:existing-site-code-only -- --evidence <ruta-absoluta-al-json-temporal> --archive <ruta-absoluta-al-tar.gz> --source-sha <sha40>
   ```

6. Conserva los resultados de `npm run verify:hosting`, `npm run verify:schema`, la prueba positiva/negativa del gate y la revisión de paquete. Un fallo de `verify:hosting` por `0008`/`0010` sigue siendo bloqueo para instalación nueva, pero no hace fallar esta vía privada si, y solo si, todo el control de Site existente aprueba.

## Qué comprueba el gate

- Estado, identidad, versión, SHA, pin del release y audiencia owner-only del Site; binding, marcador D1 y versión/digest exactos del manifiesto instalado. Si la API omite las propiedades opcionales `pending`/`is_external` de su único propietario, el control las acepta solo junto con autenticación como owner y cero visitantes externos; nunca acepta valores `true`.
- Diagnóstico autenticado del esquema actual y el manifiesto candidato compilado.
- En v19→v21, los nombres, hashes SHA-256, instrucciones, objetos y columnas exactos de `0020`/`0021`; no acepta DML, DDL destructivo, un hash distinto, columnas ya existentes ni objetos que no se puedan verificar. Las migraciones 0008/0010 no forman parte de las pendientes y permanecen intactas.
- Correspondencia exacta de `HEAD`, SHA del Worker, árbol `dist`, contenido del TAR y SHA-256 del artefacto. El empaquetador oficial serializa `dist/.openai/hosting.json`; para ese archivo obligatorio se compara el objeto JSON y sus campos permitidos contra la fuente, y se exige identidad y binding exactos. Los demás archivos sí deben coincidir byte por byte.
- Identidad de runtime tomada de `MCP_SITE_PROJECT_ID`, configurada en Sites como secreto y comparada internamente con la identidad leída por `get_site`/`.openai/hosting.json`. La evidencia solo conserva el resultado booleano.
- Ausencia de archivos SQL, carpetas `drizzle/`/migraciones, respaldos, secretos, archivos de entorno, estado privado y configuración Sites no permitida. La única excepción es `dist/.openai/hosting.json`, ficha mínima requerida por Sites con `project_id`, binding y capacidades; no contiene credenciales.
- Escaneo de todos los bytes del artefacto en busca de credenciales, IDs/orígenes privados y datos de contacto. En source maps se analiza también el código propio; se exceptúa únicamente la heurística de correo en `sourcesContent` de dependencias externas para no confundir atribuciones públicas de licencias con datos del propietario. Los demás patrones siguen aplicándose al mapa completo y a sus dependencias.
- Presencia del endpoint fijo de esquema autenticado, owner-only, HTTPS, origen, CSRF, digest de esquema y cuerpo estricto. El request no acepta SQL ni nombres dinámicos. La instalación futura debe ocurrir únicamente desde `/admin/mcp-schema`.

El control no confía en un indicador `skip`, ni permite cambiar el estado a verde por una variable de entorno. No invoca el endpoint POST ni altera D1. Sus pruebas negativas deben cubrir evidencia ausente/vencida, identidad o audiencia distintas, binding/manifiesto incompatibles, esquema parcial o conflictivo, migración destructiva/modificada, archivo privado/SQL, SHA no coincidente y contrato del instalador relajado.

## Orden de transición, publicación y rollback

1. Conserva la versión publicada anterior y ejecuta el gate con el paquete exacto.
2. Guarda y publica el Worker owner-only sin DDL. Mantén el pin de release anterior: la aplicación nueva debe quedar en `release mismatch` y cerrar escrituras MCP hasta alinear el pin. Verifica el SHA guardado, hash del artefacto, versión y deployment exitoso.
3. En el Site recién publicado, el propietario abre `/admin/mcp-schema`, vuelve a inspeccionar el esquema, revisa los objetos de v20/v21 y autoriza el POST desde el formulario autenticado. No ejecutes SQL manual ni migraciones desde el empaquetado. Si hay drift o conflictos, detén la instalación.
4. Después de comprobar `ready=true` para el manifiesto candidato, actualiza mediante la configuración oficial el pin privado al SHA exacto del Worker. Verifica en health que coincide y que todavía no se reutiliza un grant de otro release.
5. El propietario renueva WebAuthn R1/R2 personalmente para el release actual. Confirma la nueva autorización con health de solo lectura. R3 mantiene su confirmación por propuesta.
6. Verifica MCP, lectura, integridad de esquema y pantallas afectadas sin crear movimientos reales. La validación funcional móvil del propietario es una etapa aparte.

Si falla la publicación, conserva D1 intacta y vuelve al release anterior por Sites. Si se aplicó DDL y luego falla el release o la UI, revierte solo el código: las adiciones quedan intactas e inactivas para v84; no ejecutes `DROP`, migraciones inversas ni restauraciones. Si el lote de instalación falla, inspecciona desde la página autenticada y reintenta solo el lote fijo idempotente después de resolver drift. Un restore productivo nunca forma parte del rollback.

## Límite de las garantías

El gate verifica la evidencia oficial capturada y la correspondencia entre artefactos; no convierte un JSON lógico en imagen integral de D1. La cobertura y el ensayo de recuperación se rigen por `MCP_BACKUP_RECOVERY.md`. Una autorización de prepublicación no autoriza migración productiva, cambios de configuración privada ni sincronización con GitHub.
