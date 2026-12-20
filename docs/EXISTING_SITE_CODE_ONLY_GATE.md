# Gate de prepublicación para un Site existente

## Alcance y separación de controles

`verify:hosting` conserva su auditoría estricta de la cadena completa `drizzle/` y sigue siendo obligatoria para instalaciones nuevas y proyecciones públicas. Sus hallazgos de DML histórico en `0008` y `0010` no se corrigen, renombran ni ocultan.

Una actualización sobre la D1 de un Site ya instalado usa el control complementario `verify:hosting:existing-site-code-only`. Este modo no aprueba una instalación nueva, no ejecuta SQL y no sustituye el instalador administrativo. El control valida una transición por linaje comprobado: el marcador instalado debe coincidir con el manifiesto del último release publicado; el candidato debe conservar exactamente las migraciones y pasos hasta esa versión y añadir, si corresponde, una secuencia contigua de migraciones aditivas verificables. No se permiten excepciones por números de versión específicos. Una actualización de solo código tiene cero migraciones pendientes.

## Evidencia que debe ser reciente y verificable

Antes de ejecutar el gate, registra en un JSON temporal fuera del repositorio una proyección sin secretos de estas lecturas oficiales, con antigüedad máxima de 15 minutos:

- `Sites.list_sites`, `list_site_versions` y, cuando una versión tenga deployment ID, `get_deployment_status`: identidad del proyecto, estado activo, rol propietario, versión y SHA publicados, estado de cada intento posterior y política personalizada. No uses `get_site` mientras su respuesta pueda incluir SIWC sin redactar.
- Lectura de D1 del binding `DB`: nombres de tablas, columnas de `finance_transactions` y `mcp_stage_finance_transactions`, y la fila singleton de `mcp_schema_installation` (versión y digest). No incluyas filas financieras, IDs de instalación, correo, cookies, tokens, secretos, CSRF ni datos de propuestas.
- GET owner-authenticated de `/api/admin/mcp-schema`: compatibilidad y preparación del manifiesto instalado, sin conflictos ni objetos pendientes. El POST no se ejecuta durante esta fase.
- `Sites.get_environment_variables`: presencia de `MCP_SITE_PROJECT_ID` marcada como secreta. La igualdad se acredita únicamente mediante (a) un comparador oficial same-Site que devuelve match/mismatch sin revelar el valor, o (b) una escritura oficial cuyo destino sea el ID canónico devuelto por Sites, seguida de readback exitoso de la misma revisión, confirmando presencia, clasificación sensible y redacción. La ruta (b) no consulta ni reutiliza el valor anterior; un readback posterior en otra revisión no prueba por sí solo que la escritura persistida siga vigente.
- Manifiesto candidato generado, SHA completo del `HEAD`, SHA que lleva el Worker compilado y SHA-256 del TAR final.

El objeto debe usar `schemaVersion: 1`, `provenance: "official-sites-tools+owner-authenticated-schema-endpoint"`, `observedAt`, y secciones `site`, `database`, `compatibility`, `runtimeConfiguration`, `candidateManifest` y `release`. `runtimeConfiguration.siteProjectIdMatchesSite` debe ser `true` y `runtimeConfiguration.identityProof` debe registrar uno de los dos métodos oficiales. Para escritura/readback incluye solo `method`, `variable`, `target: "canonical-site-project-id"`, resultado de escritura, revisión de escritura, resultado de readback, revisión de readback, revisión actual, presencia, clasificación sensible y redacción; no incluyas ningún valor. Las tres revisiones deben coincidir. No guardes el JSON de evidencia en el TAR ni en GitHub. Si falta cualquier lectura o la ventana temporal venció, vuelve a consultar; no completes campos por inferencia.

### Antecedente de #56 y evidencia de identidad

El registro privado de #56 informa gate final aprobado, secreto presente y readback en la revisión de entorno 30, pero no conserva el origen del booleano de igualdad; no se usa como prueba actual. En la revisión de entorno 35, el propietario autorizó escribir `MCP_SITE_PROJECT_ID` usando como destino el ID canónico devuelto por Sites. La lectura oficial posterior confirmó que la misma revisión 35 sigue vigente, que la variable está presente, marcada sensible y redactada. Esta cadena acredita la igualdad de la configuración persistida para el próximo despliegue; no demuestra que producción ya esté usando esa revisión. El deployment activo v87 continúa asociado a la revisión 34. `/api/admin/mcp-schema` solo verifica compatibilidad de esquema y no compara identidades. El verificador exige un objeto explícito de evidencia del método, con revisiones iguales y sin valor secreto.

En la revisión de entorno 45, el propietario autorizó reemplazar `MCP_SITE_PROJECT_ID` con el identificador canónico del proyecto devuelto por Sites. La escritura y el readback oficial de la misma revisión confirmaron que está presente, marcada sensible y redactada; el valor secreto no se expuso. Esta prueba acredita la configuración guardada para el próximo deployment. Las lecturas seguras de Site se obtienen con `list_sites` y versiones; `get_site` sigue excluido mientras pueda incluir material SIWC sin redactar.

## Ejecución

1. Abre la fuente privada más reciente con el helper oficial de Sites. Verifica que el árbol esté limpio y que su `HEAD` sea la fuente que se va a preservar. No abras GitHub como sustituto.
2. Conserva `.openai/site-build.json` en `existing-site-code-only`; confirma que `.openai/hosting.json` identifica el mismo Site y el binding `DB`. Para identidad, usa exclusivamente uno de los dos métodos descritos arriba y registra su prueba en el objeto temporal. La revisión 45 acredita la configuración persistida para el próximo deployment; cualquier actualización posterior de variables invalida esa evidencia. No llames al endpoint de detalles de Site mientras su respuesta pueda incluir SIWC sin redactar.
3. Finaliza el commit privado antes de compilar. Inyecta `MCP_BUILD_RELEASE_ID` igual al SHA completo del `HEAD`; compila una sola vez.
4. Empaqueta el `dist` existente con el helper oficial de Sites a través de `scripts/package-existing-site-update.mjs`; el empaquetador no compila.
5. Ejecuta:

   ```text
   npm run verify:hosting:existing-site-code-only -- --evidence <ruta-absoluta-al-json-temporal> --archive <ruta-absoluta-al-tar.gz> --source-sha <sha40>
   ```

6. Conserva los resultados de `npm run verify:hosting`, `npm run verify:schema`, la prueba positiva/negativa del gate y la revisión de paquete. Un fallo de `verify:hosting` por `0008`/`0010` sigue siendo bloqueo para instalación nueva, pero no hace fallar esta vía privada si, y solo si, todo el control de Site existente aprueba.

## Qué comprueba el gate

- Estado, identidad, versión, SHA, pin del release y audiencia del Site; binding, marcador D1 y versión/digest exactos del manifiesto instalado. El único usuario interno debe ser el propietario; metadatos opcionales `pending`/`is_external` omitidos o nulos se toleran, pero valores explícitos `true` se rechazan. Los visitantes externos de solo lectura se admiten únicamente cuando su conteo coincide con membresías en `app_users`; se rechazan grupos y editores.
- Reconciliación de cada versión posterior al release activo: una versión sin deployment debe tener `deploymentId: null` y `deploymentStatus: "not_attempted"`; una versión con intento solo se acepta si `get_deployment_status` confirma el estado terminal `failed`. Estados pendientes, en curso, exitosos sin activar, IDs ausentes o combinaciones ambiguas bloquean el gate.
- Diagnóstico autenticado del esquema actual y el manifiesto candidato compilado.
- El manifiesto del release publicado se lee del commit privado que realmente produjo el deployment. El marcador D1 debe coincidir en versión y digest con ese manifiesto. El manifiesto candidato debe preservar exactamente ese prefijo y su lista de migraciones; las versiones pendientes tienen que ser contiguas hasta la versión candidata.
- Cada instrucción pendiente debe ser idéntica a su paso del manifiesto generado y pasar la clasificación acotada: creación de tabla o índice, trigger exacto que solo actualiza metadata MCP, o una columna primitiva `ALTER TABLE ADD COLUMN` compatible con filas existentes (nullable o con default literal y, si aplica, `NOT NULL`). El gate rechaza DML, `DROP`, cambios de datos, sentencias no reconocidas, restricciones no permitidas, objetos duplicados/existentes, referencias a tablas no comprobadas y diferencias SQL/manifiesto. El clasificador no convierte por sí solo una migración en autorización para DDL productivo.
- La transición preparada para #48 es D1 v21→manifiesto v25 mediante `0022`–`0025`, con 18 instrucciones DDL aditivas. Se comprobó en una D1 sintética el instalador v21→v25 atómico y la preservación de datos. No se ejecutó ninguna de estas migraciones en producción. Las migraciones históricas `0008` y `0010` no se alteran y no forman parte de las pendientes.
- La candidata local separada de #59 ensayó además la cadena aditiva v21→v26: preserva exactamente el prefijo v25 de privacidad y añade `0026_issue59_internal_notifications.sql`. `verify:upgrade`, `verify:worker` y `verify:sites` pasaron con datos sintéticos; no se ejecutaron DDL ni se consultó la D1 productiva para declarar preparado ese salto. Esto es evidencia de compatibilidad de código, no evidencia oficial reciente para el gate real ni autorización de instalación.
- Correspondencia exacta de `HEAD`, SHA del Worker, árbol `dist`, contenido del TAR y SHA-256 del artefacto. El empaquetador oficial serializa `dist/.openai/hosting.json`; para ese archivo obligatorio se compara el objeto JSON y sus campos permitidos contra la fuente, y se exige identidad y binding exactos. Los demás archivos sí deben coincidir byte por byte.
- Identidad de runtime tomada de `MCP_SITE_PROJECT_ID`, configurada en Sites como secreto y comparada internamente con la identidad oficial del proyecto. La evidencia solo conserva el resultado booleano. La presencia del secreto, una ruta del código que lo lea, una coincidencia entre fuente y `.openai/hosting.json` o una prueba con valores sintéticos no acreditan esta comparación productiva.
- Ausencia de archivos SQL, carpetas `drizzle/`/migraciones, respaldos, secretos, archivos de entorno, estado privado y configuración Sites no permitida. La única excepción es `dist/.openai/hosting.json`, ficha mínima requerida por Sites con `project_id`, binding y capacidades; no contiene credenciales.
- Escaneo de todos los bytes del artefacto en busca de credenciales, IDs/orígenes privados y datos de contacto. En source maps se analiza también el código propio; se exceptúa únicamente la heurística de correo en `sourcesContent` de dependencias externas para no confundir atribuciones públicas de licencias con datos del propietario. Los demás patrones siguen aplicándose al mapa completo y a sus dependencias.
- Presencia del endpoint fijo de esquema autenticado, owner-only, HTTPS, origen, CSRF, digest de esquema y cuerpo estricto. El request no acepta SQL ni nombres dinámicos. La instalación futura debe ocurrir únicamente desde `/admin/mcp-schema`.

El control no confía en un indicador `skip`, ni permite cambiar el estado a verde por una variable de entorno. No invoca el endpoint POST ni altera D1. Sus pruebas negativas deben cubrir evidencia ausente/vencida, identidad o audiencia distintas, binding/manifiesto incompatibles, esquema parcial o conflictivo, migración destructiva/modificada, archivo privado/SQL, SHA no coincidente y contrato del instalador relajado.

### Site privado con invitados Viewer de Vida en Orden

El modelo aprobado en #43 admite que el propietario comparta el Site como Viewer y gestione por separado la membresía personal de Vida en Orden. En este caso, el gate conserva el acceso privado `custom`, exige que el único usuario interno sea el owner, rechaza grupos y editores, y compara el número de visitantes externos de solo lectura con el total de membresías personales registradas en `app_users`. La aplicación vuelve a autenticar y resolver la membresía en cada operación; un Viewer sin cuenta activa no obtiene un espacio ni datos. MCP continúa owner-only. La evidencia conserva conteos, roles y estados, nunca IDs, correos ni nombres. Una audiencia pública, de workspace/tenant, con editores, grupos o más visitantes que membresías sigue bloqueada.

## Orden de transición, publicación y rollback

1. Conserva la versión publicada anterior y ejecuta el gate con el paquete exacto.
2. Guarda y publica el Worker en el Site privado con la audiencia existente intacta y sin DDL. Mantén el pin de release anterior: la aplicación nueva debe quedar en `release mismatch` y cerrar escrituras MCP hasta alinear el pin. Verifica el SHA guardado, hash del artefacto, versión y deployment exitoso.
3. En el Site recién publicado, el propietario abre `/admin/mcp-schema`, vuelve a inspeccionar los objetos que el diagnóstico marca pendientes y autoriza el POST desde el formulario autenticado. No ejecutes SQL manual ni migraciones desde el empaquetado. Si hay drift o conflictos, detén la instalación.
4. Después de comprobar `ready=true` para el manifiesto candidato, actualiza mediante la configuración oficial el pin privado al SHA exacto del Worker. Verifica en health que coincide y que todavía no se reutiliza un grant de otro release.
5. El propietario renueva WebAuthn R1/R2 personalmente para el release actual. Confirma la nueva autorización con health de solo lectura. R3 mantiene su confirmación por propuesta.
6. Verifica MCP, lectura, integridad de esquema y pantallas afectadas sin crear movimientos reales. La validación funcional móvil del propietario es una etapa aparte.

Si falla la publicación previa a DDL, conserva D1 intacta y vuelve al release anterior por Sites. Si, después de una autorización productiva separada, se instaló DDL y luego falla el release o la UI, revierte solo el código: las adiciones quedan intactas; no ejecutes `DROP`, migraciones inversas ni restauraciones. Si el lote de instalación falla, inspecciona desde la página autenticada y reintenta solo el lote fijo idempotente después de resolver drift. Un restore productivo nunca forma parte del rollback.

## Candidata de privacidad v25 — 11 de diciembre de 2026

La fuente candidata de #48 parte de la versión guardada v89, sin deployment; la versión productiva continúa en v87 y D1 permanece en v21. El paquete de v89 se preparó desde el SHA guardado y no incluye SQL ni `drizzle/`. El código previo a v25 detecta el marcador exacto v21 y deja ambos bloqueos apagados, conserva la aplicación anterior y rechaza cambios de política con `503 privacy_schema_required`. Estados desconocidos/intermedios fallan cerrados. Tras una instalación v25 autorizada, los defaults permanecen desactivados. Activar cualquier política exige primero dos autenticadores y códigos de recuperación; no activar antes de una prueba real de enrolamiento y recuperación del propietario.

El gate genérico y la ruta de instalación se prueban con fixtures y D1 local sintética. La comprobación completa de prepublicación todavía necesita evidencia oficial reciente del endpoint autenticado `/api/admin/mcp-schema`, la inspección de audiencia/runtime y el artefacto final de ese SHA. La migración DDL productiva requiere autorización aparte. El control estricto `verify:hosting` sigue denunciando DML histórico en `0008`/`0010`, como corresponde para instalaciones nuevas; no se cambia esa compuerta.

## Límite de las garantías

El gate verifica la evidencia oficial capturada y la correspondencia entre artefactos; no convierte un JSON lógico en imagen integral de D1. La cobertura y el ensayo de recuperación se rigen por `MCP_BACKUP_RECOVERY.md`. Una autorización de prepublicación no autoriza migración productiva, cambios de configuración privada ni sincronización con GitHub.

## Reconciliaciones de prepublicación — 17 de diciembre de 2026

El deployment fallido de una versión guardada no se considera un intento pendiente si la API oficial confirma que terminó en `failed`. El gate conserva el linaje y exige reconciliar todas las versiones entre la activa y la candidata; los estados no terminales y las combinaciones dudosas siguen bloqueados. También acepta metadatos de propietario omitidos o nulos que la API de Sites no proporciona, sin relajar el requisito de owner ni la comprobación de visitantes externos contra `app_users`.

La lectura del manifiesto desde commits usa un límite de salida de 16 MiB porque el manifiesto generado actual mide alrededor de 10.5 MB. Esto permite leer el archivo completo; no amplía ni omite las comprobaciones del gate.
