# Flujo de trabajo Sites-first y sincronización diferida con GitHub

GitHub `main` conserva el código oficial estable. Para el Site original, el repositorio privado interno de Sites es la fuente activa de trabajo entre sincronizaciones. Las versiones de GitHub, la fuente de Sites, el artefacto guardado y el deployment son objetos separados; registra cada uno por su identidad propia.

Para una conciliación con diferencias entre ambas fuentes, aplica también [la guía de reconciliación Sites-first](SITES_FIRST_RECONCILIATION.md). La declaración de que un archivo público está actualizado no certifica por sí sola que el blob privado de Sites sea idéntico; coteja el contenido y registra el resultado en el manifiesto privado.

El estado inicial verificado y los cambios acumulados se registran en `.openai/sites-sync-state.json`. Ese archivo es privado del Site. No lo exportes a GitHub ni al TAR publicado. Tampoco exportes `.openai/hosting.json`, valores privados de configuración, datos reales, respaldos, logs o identificadores específicos de la instalación.

## Modo A: modificaciones cotidianas en Sites

Este es el modo habitual para solicitudes sobre el Site original.

1. Lee `AGENTS.md`, `docs/CURRENT_STATE.md`, `.openai/sites-sync-state.json` y el runbook aplicable.
2. Abre la última fuente remota del Site con el helper oficial de Sites. No ejecutes `git fetch` de GitHub para reconstruir el trabajo. Si la fuente remota avanzó o el historial local diverge, conserva ambos estados y reconcilia antes de editar.
3. Revisa el diff actual, identifica el módulo afectado y clasifica el riesgo. No sobrescribas cambios no sincronizados.
4. Implementa el cambio mínimo, ejecuta pruebas proporcionales y revisa el diff para detectar efectos colaterales.
5. Distingue claramente el cambio local, la vista previa, la fuente interna guardada, la versión guardada de Sites y el deployment productivo. La vista previa no es una publicación.
6. No crees ramas remotas, commits, PR o sincronizaciones de GitHub. Guarda/persiste la fuente únicamente por el mecanismo oficial de Sites. Publica solo cuando corresponda y respeta la confirmación técnica que Sites exija.
7. Antes de una publicación, conserva la versión anterior, verifica proyecto, owner-only, binding `DB`, origen HTTPS, permisos, variables privadas, esquema, release, herramientas y autorización WebAuthn. Verifica el SHA del build contra el commit fuente exacto.
8. Actualiza `.openai/sites-sync-state.json` con el cambio, estado, pruebas, fuente, artefacto y versión. Si la publicación no se hizo, déjalo expresamente como pendiente.

Una solicitud explícita de un cambio ordinario autoriza desarrollarlo y avanzar por el flujo normal de Sites sin pedir una aprobación conversacional redundante. Esto no autoriza cambios no solicitados en D1, secretos, permisos, compuertas productivas o políticas de seguridad. Sites puede exigir una confirmación técnica adicional; nunca la eludas.

### Riesgo y pruebas proporcionales

| Clase | Ejemplos | Comprobaciones mínimas |
|---|---|---|
| Ligero | Textos, etiquetas, estilos y diseño | Diff acotado, vista previa visual, comprobación de build/typecheck pertinente y ausencia de cambios ajenos. No exige CI completo de GitHub. |
| Funcional | Formularios, validaciones, componentes, reglas ya existentes y cálculos mostrados | Pruebas dirigidas del módulo, regresiones del dominio afectado, build y verificación de que no cambió el esquema ni otro módulo. |
| Crítico | D1/DDL, autenticación, WebAuthn, compuertas MCP, contratos/herramientas, auditoría, idempotencia, finanzas/saldos/reservas/transferencias, permisos, acceso o cambios destructivos | Detén el flujo rápido. Revisión reforzada, pruebas amplias y aisladas, verificación de seguridad, compatibilidad, respaldo/rollback y autorización explícita para el efecto crítico. Migraciones requieren su proceso separado. |

Las comprobaciones nunca apuntan a la D1 productiva ni crean datos de negocio de prueba.

### Identidad y autorización MCP antes de publicar

- El release debe identificar el código real. Obtén el SHA del commit interno guardado y confirma que el artefacto se construyó desde él; el SHA de GitHub puede ser distinto.
- El build debe estampar ese SHA en `MCP_BUILD_RELEASE_ID`. La configuración privada `MCP_PRODUCTION_EXECUTION_RELEASE_ID` debe coincidir exactamente con ese nuevo SHA antes de desplegar. Nunca reutilices un SHA antiguo para código diferente.
- Los valores compartidos siguen fail-closed. No relajes comprobaciones de release, instalación, owner, origen, catálogo, credencial o política para evitar una interrupción.
- La autorización WebAuthn existente está ligada al propietario, instalación, origen, release y catálogo. Un nuevo release no hereda la autorización previa. R1/R2 requieren una nueva firma del propietario por cinco días; R3 conserva aprobación WebAuthn específica por propuesta y su ventana de 60 segundos. No simules ni reemplaces WebAuthn por texto.
- Si no se puede verificar el SHA exacto o preparar la configuración por el mecanismo oficial, detén la publicación. Si un nuevo deployment deja el MCP en `writes_disabled`, reporta la causa y solicita la autorización/acción del propietario que falte; no inventes una excepción.
- No cambies el catálogo, permisos, credenciales, llaves, umbral provisional de RD$50,000 ni la clasificación de riesgo del servidor como parte de una actualización visual.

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
