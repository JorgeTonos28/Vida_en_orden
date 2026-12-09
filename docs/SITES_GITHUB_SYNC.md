# Flujo de trabajo Sites-first y sincronización diferida con GitHub

GitHub `main` conserva el código oficial estable. Para el Site original, el repositorio privado interno de Sites es la fuente activa de trabajo entre sincronizaciones. Las versiones de GitHub, la fuente de Sites, el artefacto guardado y el deployment son objetos separados; registra cada uno por su identidad propia.

Para una conciliación con diferencias entre ambas fuentes, aplica también [la guía de reconciliación Sites-first](SITES_FIRST_RECONCILIATION.md). La declaración de que un archivo público está actualizado no certifica por sí sola que el blob privado de Sites sea idéntico; coteja el contenido y registra el resultado en el manifiesto privado.

El estado inicial verificado y los cambios acumulados se registran en .openai/sites-sync-state.json. Ese archivo es privado del Site. No exportes a GitHub ni al TAR ningún archivo de .openai/, valores privados de configuración, datos reales, respaldos, logs o identificadores específicos de la instalación. La sincronización pública parte del árbol seguro de código/documentación; no copies manifiestos privados de hosting o build.

Antes de una migración o recuperación consulta primero [el runbook de respaldo lógico](MCP_BACKUP_RECOVERY.md). El JSON es una alternativa aceptada para cambios aditivos cuando Sites no ofrece exportación nativa disponible, con sus comprobaciones y riesgo residual documentados; no es una imagen completa de D1 ni habilita un restore destructivo.

### Manejo de exposición de credenciales

- Usa únicamente la ruta oficial de Sites/repositorio. `work_proxy` está diseñado para operar Git sin entregar un token de escritura al agente; no sustituyas el helper por credenciales copiadas a comandos, archivos, variables visibles o conversación.
- Si una operación pudiera devolver un secreto en bruto y ya se conoce esa exposición, no la invoques para probarla. Busca solo un mecanismo oficial alternativo que mantenga el secreto dentro de la plataforma o de una interfaz autenticada; si no existe, detén esa operación concreta y registra el bloqueo sin declarar el guardado completado.
- En una exposición confirmada clasifica el material: credencial Git temporal, token SIWC o grant WebAuthn. Con una autorización previa que cubra la contención, permisos suficientes y una operación oficial cuya expiración/revocación sea verificable, revoca o rota de inmediato y comprueba el estado sin leer el secreto. Respeta cualquier paso WebAuthn exigido por Sites; no pidas confirmación conversacional adicional si la autorización técnica vigente ya cubre la acción.
- Revocar un grant WebAuthn de la aplicación no rota el autenticador del propietario. La rotación de un token no corrige la ruta que lo expuso. Si no existe una operación de contención verificable, documenta exactamente la limitación y bloquea solo los flujos afectados; no crees bypass ni cierres el incidente por la rotación.

## Modo A: modificaciones cotidianas en Sites

Este es el modo habitual para solicitudes sobre el Site original.

1. Abre la última fuente remota con el helper oficial y revisa `git status`, el registro privado y solo los documentos pertinentes. No reconstruyas desde GitHub. Ante divergencia, conserva ambos estados y reconcilia antes de editar. Si el acceso de escritura requiere autenticación, confirma primero el modo seguro oficial; no solicites ni vuelques material de autenticación al contexto.
2. Clasifica el impacto mirando archivos, importaciones, flujos y dependencias tocados; el número de líneas no decide el riesgo. Usa esta tabla como regla operativa.

| Nivel | Alcance | Verificaciones de rutina |
|---|---|---|
| A — Ligero | Texto, CSS, espaciado, etiquetas o presentación; sin cambio de comportamiento, API, datos ni autorización. | Diff mínimo, `git diff --check` y revisión visual/preview cuando aporte evidencia. Corre solo el validador pertinente al archivo. No ejecutes suites financieras, MCP completas, migraciones, recuperación, upgrade ni auditorías sin una dependencia real del diff. |
| B — Funcional | Formulario, componente, navegación o comportamiento ordinario existente. | Pruebas del módulo y regresiones directas; TypeScript/build solo si el cambio afecta código compilado o lo necesita la vista previa/publicación. Revisa efectos colaterales de las dependencias tocadas. |
| C — Crítico | D1/DDL, autenticación, WebAuthn, MCP, permisos, finanzas, auditoría/idempotencia, contratos, operaciones sensibles o cambios destructivos. | Detén la vía rápida. Revisión de seguridad, pruebas amplias y aisladas, compatibilidad, rollback y autorización específica del efecto. Las pruebas nunca escriben en la D1 productiva. |

3. Trata como operaciones distintas: **editar/guardar fuente interna**, **vista previa**, **crear y desplegar versión**, **sincronizar GitHub**. Una petición de cambio ordinario permite editar, validar proporcionalmente y guardar en Sites; no implica automáticamente las otras operaciones. Publícalo solo cuando el propietario lo pida o el alcance lo autorice claramente. Sincroniza GitHub solo por orden expresa.
4. Agrupa varios cambios cotidianos antes de solicitar una publicación. Los documentos o el registro privado, sin cambio de runtime, no requieren build, TAR, versión Sites, deployment, cambio de pin ni nueva WebAuthn.
5. Para un release de código, fija primero el commit privado final, luego compila una vez desde ese `HEAD` y reutiliza esa salida. `scripts/package-existing-site-update.mjs` empaqueta el `dist` existente en modo `existing-site-code-only`; no vuelve a compilar. Nunca reconstruyas si no cambiaron entradas del build.
6. El helper oficial `site-workflow.mjs` en modo publicación corre sus comandos antes de crear un commit si quedan cambios pendientes, y luego combina el guardado/push con un empaquetado genérico. Por eso finaliza el commit local de la fuente privada antes del build; pasa al helper ese checkout y confirma que el `commit_sha` que devuelve no cambió. Vite inyecta por defecto el SHA de `HEAD`, así el build queda ligado al commit ya fijado. Si el helper genera otro commit, rechaza el artefacto y vuelve a construir desde el SHA final. El empaquetador genérico copia `drizzle/`, por lo que su TAR se descarta; publica solo el TAR validado por `scripts/package-existing-site-update.mjs`. El helper no ofrece un modo source-only y puede hacer una pasada de empaquetado redundante. No manejes credenciales ni pushes por una ruta propia; si no puedes demostrar el SHA exacto, detén la publicación y reporta el límite del helper.

El guardado remoto de una fuente/documento mediante ese helper usa la misma operación que empaqueta. Si el helper requiere `dist`, el empaquetado solo se permite cuando el propietario autoriza expresamente ese trabajo técnico y no llama después a `sites_save_site_version` ni a ningún deployment. El TAR genérico no se instala ni se publica para un Site existente. Si producir el `dist` exige una reconstrucción prohibida por el alcance vigente, conserva la edición pendiente y reporta que la fuente remota no se pudo persistir con este helper; no sustituyas el proceso por un push o credenciales alternativos.
7. Un cambio de código que produzca un nuevo Worker requiere nuevo SHA exacto, pin y release. La autorización WebAuthn previa no se transfiere: hasta la nueva firma personal R1/R2 queda fail-closed. Por eso conviene agrupar cambios antes de publicar; no conserves un SHA antiguo ni alteres la criptografía para reducir ese paso.
8. Actualiza `.openai/sites-sync-state.json` con una entrada compacta de archivos, riesgo, comprobaciones y estados separados (`implemented`, `tested`, `saved`, `previewed`, `published`, `githubSynced`). Modifica solo campos que cambiaron; no repitas snapshots MCP/financieros ni reserialices el historial completo en cada ajuste. Si no hubo publicación, registra `published: false`. La fuente guardada no es una versión de Sites.

Una solicitud explícita de un cambio ordinario autoriza desarrollarlo y avanzar por el flujo normal de Sites sin pedir una aprobación conversacional redundante. Esto no autoriza cambios no solicitados en D1, secretos, permisos, compuertas productivas o políticas de seguridad. Sites puede exigir una confirmación técnica adicional; nunca la eludas.

La suite completa de CI descrita abajo pertenece a una sincronización/PR de GitHub. No se ejecuta por costumbre en niveles A o B. No se hacen escrituras de prueba sobre la D1 productiva.

### Identidad y autorización MCP antes de publicar

- El release debe identificar el código real. Obtén el SHA del commit interno guardado y confirma que el artefacto se construyó desde él; el SHA de GitHub puede ser distinto.
- El build debe estampar ese SHA en `MCP_BUILD_RELEASE_ID`. La configuración privada `MCP_PRODUCTION_EXECUTION_RELEASE_ID` debe coincidir exactamente con ese nuevo SHA antes de desplegar. Nunca reutilices un SHA antiguo para código diferente.
- Los valores compartidos siguen fail-closed. No relajes comprobaciones de release, instalación, owner, origen, catálogo, credencial o política para evitar una interrupción.
- La autorización WebAuthn existente está ligada al propietario, instalación, origen, release y catálogo. Un nuevo release no hereda la autorización previa. R1/R2 requieren una nueva firma del propietario por cinco días; R3 conserva aprobación WebAuthn específica por propuesta y su ventana de 60 segundos. No simules ni reemplaces WebAuthn por texto.
- Si no se puede verificar el SHA exacto o preparar la configuración por el mecanismo oficial, detén la publicación. Si un nuevo deployment deja el MCP en `writes_disabled`, reporta la causa y solicita la autorización/acción del propietario que falte; no inventes una excepción.
- No cambies el catálogo, permisos, credenciales, llaves, umbral provisional de RD$50,000 ni la clasificación de riesgo del servidor como parte de una actualización visual.

### Acoplamiento actual entre UI, Worker y WebAuthn

`vite.config.ts` inyecta el SHA de `HEAD` en el Worker como `MCP_BUILD_RELEASE_ID`; la UI y el servidor MCP se publican en el mismo Worker. Por eso incluso un cambio solo visual que genere otro Worker cambia el release ligado al grant. No es seguro conservar el pin anterior ni afirmar que la autorización previa cubre el código nuevo. Agrupar ajustes visuales reduce despliegues y renovaciones, pero no las elimina.

Separar la distribución de assets visuales del Worker MCP podría evitar renovar WebAuthn cuando solo cambie el frontend, pero no está implementado ni se asume seguro por defecto. Requeriría un Worker MCP inmutable con hash propio, compatibilidad explícita entre versiones de UI/API, origen y cookies correctos, CSP, integridad/procedencia de assets y evidencia de que la UI no controla decisiones de autorización. Cualquier cambio de servidor, contratos, catálogo o flujo de aprobación seguiría requiriendo release nuevo y WebAuthn propia. Trátalo como propuesta arquitectónica futura con revisión de seguridad; no alteres el modelo actual para acelerar una publicación.

### Semántica de los indicadores

El health MCP, las capacidades, los endpoints de autorización y las páginas deben comunicar por separado: estado de cada compuerta productiva; coincidencia entre pin y build; disponibilidad global de ejecución; existencia de autorización R1/R2 válida para el release actual; necesidad y posibilidad de renovar WebAuthn; y preparación de una propuesta concreta. `renewalRequired` solo es verdadero cuando la configuración productiva/release ya está lista y falta el grant actual; `authorizationCanBeRenewed` requiere además una credencial WebAuthn confiable. `businessWritesEnabled` solo es verdadero cuando la configuración productiva completa coincide y el grant actual pasa sus comprobaciones. Una autorización anterior no cuenta aunque su fila siga almacenada.

La preparación por operación vuelve a validar el estado, el vencimiento y la autorización aplicable. R1/R2 requiere el grant temporal del propietario; R3 requiere la aprobación WebAuthn individual de esa propuesta. Una señal global de escrituras habilitadas no significa que toda propuesta pueda ejecutarse.

En `get_capabilities`, `phase: 3` indica que el motor de propuestas está disponible. `extendedReadsEnabled: false` deja ocultas las dos herramientas de lectura opt-in. `platformHumanApprovalVerified: false` indica que no se declara verificación nativa de aprobación humana por el host; la aprobación WebAuthn de la aplicación se informa y valida aparte. No alteres estos indicadores para aparentar una capacidad distinta.

### D1 y empaquetado

- Para cambios de código en el Site existente sin cambios de esquema, conserva `existing-site-code-only` y genera el TAR con `scripts/package-existing-site-update.mjs`. Comprueba que el artefacto no contiene `drizzle/` ni archivos `.sql`.
- No uses el empaquetador genérico que copia `drizzle/` al artefacto de una instalación existente.
- Una instalación nueva conserva las migraciones canónicas completas y el mecanismo legítimo de creación de esquema.
- No apliques migraciones automáticamente, no alteres el ledger de Sites y no ejecutes `migrate:fresh`, restauraciones o DDL en el Site existente.

### Reversión

Conserva la versión anterior de Sites y sus metadatos de artefacto. Si el cambio falla, restaura la versión de código conocida como sana mediante el rollback oficial y verifica interfaz, herramientas, identidad y lecturas. El rollback de código no revierte D1. Ante discrepancias de integridad, autorización o saldo, detén nuevas ejecuciones y sigue el runbook de incidente; no corrijas registros a ciegas.

## Modo B: sincronizar GitHub solo por orden expresa

Activa este modo cuando el propietario pida, por ejemplo, “sincroniza GitHub”, “sube los cambios”, “actualiza el repositorio oficial” o “prepara un release estable”. No lo actives por una simple solicitud de cambio en Sites.

1. Lee `lastReconciledMain` y los cambios pendientes del registro privado. Comprueba la última fuente remota de Sites, el `main` actual y la procedencia de cada cambio. La base registrada sirve para comparar; nunca es una instrucción para sobrescribir.
2. Reúne las modificaciones acumuladas desde esa base. Usa `merge-base` y comparación de tres vías si hay ancestro común; de lo contrario compara por archivo, contenido y procedencia. Conserva cambios de ambos lados y detente ante conflictos incompatibles o equivalencia no demostrable.
3. Exporta solo código y documentación pública pertinentes. Excluye `.openai/sites-sync-state.json`, `.openai/hosting.json`, variables, secretos, configuración de instalación, datos, respaldos, logs, artefactos e identificadores privados de infraestructura.
4. Actualiza pruebas y documentación segura. Antes de publicar la rama revisa `git diff --check`, `git diff --stat`, la lista de archivos, el contenido y la auditoría de secretos.
5. Ejecuta la suite completa obligatoria descrita en `AGENTS.md`. Crea una rama desde el `main` vigente y abre un único PR con los cambios acumulados; no hagas push directo a `main`.
6. Espera CI, revisión humana y resolución de comentarios. Fusiona solo con la autorización exigida y registra el commit integrado, PR y CI.
7. Después del merge, compara contenido integrado con la fuente actual de Sites y actualiza el registro privado. Si el Site ya ejecuta el mismo código, no guardes ni despliegues otra versión; reporta cualquier diferencia real antes de proponer una publicación.

Al sincronizar, registra los cambios incluidos, commit de GitHub, PR/CI, base de Sites y modificaciones que permanecen pendientes. GitHub no recibe secretos, D1 ni estado operativo de la instalación.

La automatización del repositorio cubre pruebas, build y auditorías; no publica automáticamente la instalación personal en Sites. El merge y el deployment son acciones distintas.

### Preparación y validación de la proyección Sites

Cuando un cambio de Sites deba entrar en GitHub, genera la proyección privada desde un commit público limpio mediante `prepare:sites` y sigue `SITES_METADATA_BOOTSTRAP.md`. Ejecuta `verify:hosting` en el checkout proyectado; debe aprobar sin instrucciones fuera de esquema. Conserva los SQL canónicos y no retires triggers ni omitas la validación. El bootstrap de metadatos ocurre solo durante registro o preparación explícita y autenticada, nunca durante GET, lecturas o denegaciones.

`prepare:sites` exporta el commit revisado con `git archive` y hashes; no copia el historial de GitHub al repositorio privado de publicación. Esa proyección sirve para desplegar, no crea una segunda fuente pública de desarrollo. Audita el diff y los archivos antes de abrir el PR, y conserva manualmente bajo control del propietario la audiencia, binding, D1 y secretos de cada Site.

## Registro y términos

El manifiesto privado `.openai/sites-sync-state.json` es la ficha compacta que sobrevive a las conversaciones. Actualiza el estado de cada cambio con `implemented`, `tested`, `saved`, `published` y `githubSynced`, además de rutas, SHAs, pruebas y versión cuando aplique. Registra artefacto y release MCP efectivos solo allí y evita secretos o datos personales.

“Guardado en la fuente de Sites” no significa “versión publicada”; “versión guardada” no significa “deployment activo”; “commit fusionado” no significa que Site se haya actualizado. Mantén esos estados separados en cada entrega.
