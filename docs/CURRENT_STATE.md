# Estado actual reproducible

## Código público y publicación

- GitHub `main` verificado: `54a5989fadaf0ccfdee9fb732f95edb3e70fd373`.
- PR #33 está integrado; su commit fue `bd1c2a4be997303051e3455664ea9db051e08546` y el CI del HEAD revisado pasó en el run `46488049043`.
- PR #34 está integrado en el `main` indicado arriba y su CI pasó en el run `46498595244`.
- El Site original tiene activa la versión 64. Sites confirma su fuente y artefacto guardado; este repositorio no publica hashes privados del artefacto ni configuración de la instalación.
- La fuente de v64 parte del estado reconciliado con los PR #33 y #34. Los cambios funcionales ya publicados y los cambios del candidato actual se registran por separado; sincronizar GitHub no exige volver a publicar contenido idéntico.
- La versión 64 es la última publicación verificada. La corrección del estado de autorización descrita abajo está en revisión de código y no se ha publicado. No se cambió D1 ni la configuración privada para preparar esta corrección.

## Discrepancia de autorización temporal

La lectura autenticada de capabilities informa `businessWritesEnabled=true`; health también reporta `temporaryAuthorization.active=true` y `businessWritesEnabled=true`. Sin embargo, el estado antiguo no filtraba la autorización por el SHA del build vigente ni verificaba allí toda su evidencia vinculada. Por eso esos campos, por sí solos, no demuestran que exista un grant WebAuthn efectivo para el release actual. Una fila de autorización de una versión anterior no debe mostrarse como activa ni habilitar escrituras para otra versión.

La corrección preparada hace que la lectura del grant compruebe propietario, instalación, origen HTTPS, release del build, digest del catálogo, alcance R1/R2, expiración, revocación, desafío consumido y prueba WebAuthn frente a la credencial fijada. Separa además gates globales, preparación del runtime, renovación requerida y disponibilidad de una propuesta concreta. El ejecutor conserva su validación estricta; si una comprobación falla, la operación se deniega. El cambio no se ha desplegado, por lo que no debe usarse su semántica nueva para interpretar todavía la respuesta de v64.

La política sigue siendo WebAuthn R1/R2 por cinco días y WebAuthn individual R3 para propuesta, revisión y digest dentro de 60 segundos. El servidor clasifica el riesgo; el límite provisional es RD$50,000 por propuesta.

## Capacidades MCP observadas

- El servidor expone 42 herramientas: 31 de lectura y 11 de propuestas/aprobación. Esto no equivale al número de acciones internas del catálogo ni a las funciones de interfaz.
- El esquema productivo documentado es MCP v15 y no se observó staging pendiente.
- El catálogo vigente contiene 45 operaciones internas según las pruebas; su cobertura sintética no equivale a aceptación productiva individual. El informe y la matriz de aceptación conservan los límites de evidencia y escenarios pendientes: [informe de aceptación MCP](MCP_FINAL_ACCEPTANCE_2026-11-30.md) y [matriz de aceptación de operaciones](OPERATION_ACCEPTANCE_MATRIX.md).
- `phase: 3` señala que el motor de propuestas está disponible; no confirma por sí solo autorización para escribir.
- `extendedReadsEnabled: false` mantiene deshabilitadas las lecturas opt-in `inspect_attachment_context` y `get_financial_integrity_report`.
- `platformHumanApprovalVerified: false` significa que no se declara la aprobación humana nativa del host; la WebAuthn de la aplicación es una señal separada.
- Los indicadores globales de ejecución, el grant R1/R2 del release actual y la autorización de una propuesta concreta deben comprobarse de forma independiente.

## Datos, pruebas y recuperación

El Site conserva su D1 existente y el binding `DB`. El modo obligatorio para actualizaciones sin cambio de esquema es `existing-site-code-only`; el TAR debe excluir `drizzle/` y SQL. No se ejecutan migraciones ni se escriben registros de negocio para probar esta corrección. Las pruebas automatizadas usan bases sintéticas.

El propietario aceptó el riesgo residual del respaldo lógico disponible. No es un snapshot integral de D1 y puede excluir ledger u objetos internos; los archivos y detalles privados no se publican ni se usan como autorización para restaurar.

## Historial y sincronización

Sites es la fuente activa entre sincronizaciones; GitHub `main` conserva la versión pública estable. La fuente de trabajo de Sites incorpora los cambios ya reconciliados de PR #33 y #34. Esta corrección y los cinco documentos Sites-first se preparan para un único PR; todavía no están integrados en GitHub. `.openai/sites-sync-state.json`, `.openai/hosting.json`, configuración, credenciales, datos y hashes privados del artefacto permanecen fuera del repositorio público.

La comparación de los cinco documentos parte de las versiones actuales de ambos lados y conserva las instrucciones principales de GitHub sobre proyección, bootstrap, revisión, migraciones y saneamiento de historial, junto con las actualizaciones Sites-first. La guía [SITES_FIRST_RECONCILIATION](SITES_FIRST_RECONCILIATION.md) describe cómo preservar divergencias por archivo.

La issue #35 sigue abierta hasta que la candidata corregida se publique con autorización, el propietario renueve WebAuthn para el release exacto, se verifique MCP y se complete la reconciliación documental. Las issues [#29](https://github.com/JorgeTonos28/Vida_en_orden/issues/29), [#30](https://github.com/JorgeTonos28/Vida_en_orden/issues/30) y [#31](https://github.com/JorgeTonos28/Vida_en_orden/issues/31) continúan en el backlog futuro y no forman parte de esta corrección.
