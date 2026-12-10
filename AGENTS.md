# AGENTS.md — Vida en Orden

## Propósito y fuente de verdad

Vida en Orden es una aplicación de tareas, planificación, áreas, proyectos, finanzas y bitácora con un servidor MCP hospedado en ChatGPT Sites.

- GitHub `main` es el repositorio oficial de versiones estables, contratos, migraciones, pruebas y documentación compartida.
- Para el Site original, su repositorio privado interno de Sites es la fuente de trabajo activa durante las iteraciones solicitadas por el propietario. Los cambios Sites-first se acumulan allí hasta que el propietario ordene sincronizarlos con GitHub.
- Cada instalación es la fuente de verdad de sus propios datos, usuarios, secretos, permisos y configuración de Sites.
- Nunca uses datos financieros, tareas, eventos, respaldos, logs o credenciales de otra instalación para desarrollar o probar.
- Al comenzar una tarea Sites-first lee este archivo, abre la fuente interna más reciente y revisa `.openai/sites-sync-state.json`, el estado de Git y solo los archivos/documentos afectados. Lee `docs/CURRENT_STATE.md` si el cambio depende del estado operativo; `docs/ROADMAP.md` solo para alcance, prioridades o backlog; y el runbook del área cuando el diff toque ese riesgo. No releas documentación ajena a un ajuste visual.
- Inspecciona el código real, las migraciones y las pruebas antes de asumir que una función existe.
- No confundas fase funcional, commit GitHub, versión de Sites, deployment o release.

## Modos de trabajo

### Sites-first, modo habitual para el Site original

1. Abre la fuente remota más reciente con el helper oficial; revisa el estado local, el registro privado y los archivos del cambio. No reconstruyas desde GitHub ni descartes cambios internos. Si hay divergencia, detente y reconcilia.
2. Clasifica por impacto real y dependencias del diff, no por su tamaño. Usa la matriz de `docs/SITES_GITHUB_SYNC.md`: ligero, funcional o crítico. La matriz de riesgo prevalece sobre cualquier lista genérica de pruebas; la suite completa corresponde a una sincronización GitHub o a riesgos críticos justificados.
3. Por defecto, una solicitud de cambio permite editar, guardar la fuente interna y ejecutar comprobaciones proporcionales. Vista previa, nueva versión/publicación y sincronización GitHub son acciones distintas: no las encadenes automáticamente. Publica solo cuando se solicite o esté claramente autorizado en el alcance; respeta la confirmación técnica de Sites.
4. Para cambios ligeros no ejecutes suites financieras, recuperación, upgrade, auditorías ni sondeos exhaustivos MCP si el diff no los afecta. Para cambios funcionales ejecuta pruebas dirigidas. Para cambios críticos detén el flujo rápido y usa revisión y pruebas reforzadas aisladas.
5. Agrupa cambios cotidianos antes de publicar. Para un candidato Worker final, compila una vez desde la fuente comprometida exacta y reutiliza esa salida para el paquete seguro; no reconstruyas si no cambió ningún archivo de entrada.
6. Todo código publicado que cambie el Worker debe conservar SHA exacto entre fuente, `MCP_BUILD_RELEASE_ID`, artefacto y pin privado. Un release nuevo no reutiliza WebAuthn anterior; R1/R2 queda cerrado hasta la nueva firma del propietario. No cambies esa validación para acelerar.
7. Registra cada cambio en `.openai/sites-sync-state.json` con una entrada compacta y solo los estados aplicables. Actualiza únicamente los campos que cambiaron; no dupliques snapshots MCP/financieros ni reformatees el historial completo. Conserva la versión anterior antes de publicar. El registro y `.openai/hosting.json` son privados: nunca los exportes a GitHub.

Para rutas de propuestas, aprobación y permisos QA, resuelve el ID del Site desde la variable privada `MCP_SITE_PROJECT_ID` en runtime. No importes `.openai/hosting.json` desde código de Worker: puede incrustar la identidad privada en chunks del artefacto. La variable se configura como secreta con la herramienta oficial de Sites; valida internamente que su valor coincida con `hosting.json`, sin imprimirlo. El paquete solo puede incluir la ficha mínima `dist/.openai/hosting.json` que exige Sites.

Una solicitud expresa de un ajuste ordinario autoriza el trabajo y el flujo normal permitido por Sites sin pedir una aprobación conversacional redundante. No autoriza cambios de D1, secretos, permisos, compuertas o políticas críticas que no estén incluidos en la solicitud. La autorización del propietario no sustituye una confirmación que Sites exija técnicamente.

### GitHub, sincronización por lotes bajo orden expresa

Activa el modo GitHub únicamente cuando el propietario pida sincronizar, subir cambios o preparar un release estable. Lee el registro privado de sincronización, identifica todos los cambios pendientes, compara ambas fuentes y reconcilia por tres vías o equivalente. Nunca sobrescribas una fuente sin analizarla. Exporta solo código y documentación saneados; ejecuta la suite completa obligatoria; abre un PR único y conserva revisión humana, CI y autorización de merge. No hagas push directo a `main` ni vuelvas a publicar en Sites código que ya esté ejecutándose idéntico allí. Sigue `docs/SITES_GITHUB_SYNC.md`.

## Regla de seguridad principal

Los valores compartidos y los builds nuevos permanecen fail-closed por defecto. El Site personal solo ejecuta escrituras cuando su configuración privada autorizada, su SHA de release exacto, el catálogo, propietario, instalación y origen están validados en el servidor. No cambies ni reinterpretes las compuertas al hacer una edición de código. R1/R2 conservan la autorización WebAuthn del propietario por cinco días; R3 requiere WebAuthn para cada propuesta, con su ventana vigente de 60 segundos. La clasificación se calcula en el servidor y el umbral provisional es RD$50,000 por propuesta. No se agrega un límite de una sola operación. La interfaz conserva `/api/action` por compatibilidad, pero `/mcp` no debe invocarlo.

La ruta `/api/action` permanece solo por compatibilidad de la interfaz existente; no la uses desde el transporte MCP ni como alternativa al motor de propuestas y su autorización.

El release está ligado a su SHA real. Si un cambio guardado crea un nuevo commit/build, estampa ese SHA en `MCP_BUILD_RELEASE_ID` y verifica que el identificador privado de ejecución coincida exactamente antes de desplegar. Una autorización WebAuthn de otro release no se reutiliza: el propietario debe completar otra autorización para el nuevo release cuando el MCP vuelva a estar listo. No cambies catálogo, permisos, claves, política criptográfica ni release ID para evitar esa reautorización. Si no puede mantenerse la identidad exacta entre fuente, artefacto y variables privadas, no publiques.

El instalador de esquema MCP es una excepción estrecha para infraestructura: instalación nueva usa las migraciones oficiales; una instalación existente compatible puede usar `/admin/mcp-schema` tras autenticación de propietario, inspección de compatibilidad y confirmación explícita. El endpoint compara las columnas/restricciones y definiciones de objetos con el manifiesto versionado, y vincula el POST a las huellas del manifiesto y esquema inspeccionado, además de verificar origen HTTPS y CSRF. Solo ejecuta DDL fijo faltante y escrituras fijas en metadatos MCP; nunca recibe SQL, no se expone como herramienta MCP, no toca datos de negocio ni modifica `d1_migrations`. No se ejecuta automáticamente al cargar el Site ni durante lecturas. Instalar esquema no inicializa por sí sola las credenciales WebAuthn, no habilita herramientas de propuestas y no habilita escrituras de negocio.

No publiques ni introduzcas:

- datos de producción o fixtures copiados de una instalación real;
- `.env`, `.dev.vars`, tokens, cookies, API keys, secretos, dumps, respaldos o logs privados;
- identificadores de Sites, cuentas, usuarios o proyectos privados de otra instalación;
- una ruta MCP de SQL arbitrario, CRUD genérico o autorización basada en argumentos del modelo.

Si detectas un secreto o dato personal, detén el trabajo, elimina el material de la copia propuesta, repite la auditoría y documenta el incidente. No reescribas historia compartida con `force push`.

No incrustes valores personales como patrones de un auditor: usa reglas genéricas y fixtures ficticios. Los informes públicos solo incluyen categorías, rutas y ubicación; los valores, espejos y diffs contaminados permanecen fuera de Git. Distingue siempre fuente actual saneada de historial público purgado.

Una retirada histórica requiere inventariar ramas, tags, PR, forks, Actions y cachés. Sigue `docs/HISTORY_SANITIZATION_PLAN.md`: prepara y prueba primero un candidato local sin red. Cualquier publicación de raíz nueva, reemplazo de historia, cambio de visibilidad o eliminación de repositorio/fork exige aprobación específica del objetivo y del procedimiento. No desactives ni omitas protecciones. No merges ni copies `.git` de clones anteriores a una distribución nueva.

## Ramas y pull requests

`main` representa la última versión integrada, estable y verificada.

La configuración deseada para `main` es: pull request obligatorio, CI obligatorio y satisfactorio, sin force-push ni eliminación de la rama, y revisión humana antes del merge. El estado efectivo de las reglas debe comprobarse en GitHub; si la cuenta no permite leer o modificar branch protection/rulesets, sigue el procedimiento manual de `docs/COLLABORATION.md` y no declares la protección aplicada.

Para cada cambio que se vaya a integrar en GitHub (incluidas sincronizaciones por lotes desde Sites), y únicamente después de una orden expresa del propietario:

1. Sincroniza `main` con `git fetch origin` y `git pull --ff-only`.
2. Crea una rama `feature/`, `fix/`, `docs/` o `chore/` con un alcance claro.
3. Inspecciona dependencias, migraciones, contratos y compatibilidad antes de editar.
4. Implementa el cambio mínimo necesario.
5. Ejecuta las pruebas pertinentes y una auditoría de secretos.
6. Actualiza `CURRENT_STATE.md`, `ROADMAP.md`, `CHANGELOG.md` y contratos afectados cuando corresponda.
7. Publica la rama y crea o actualiza un pull request hacia `main`.
8. Informa el enlace del PR, el commit, las pruebas, las migraciones, el rollback y los riesgos.

No hagas pushes directos a `main` después de la inicialización. No fusiones un PR sin comprobaciones satisfactorias y autorización del responsable. No uses `force push` sobre ramas compartidas. Estas reglas no convierten cada cambio Sites-first en un PR automático.

## Calidad y pruebas

Para una actualización ordinaria de Sites, selecciona pruebas según riesgo: comprobación visual y diff para textos/estilos; pruebas dirigidas y regresiones pertinentes para cambios funcionales; suite amplia y revisión reforzada para cambios críticos. No ejecutes pruebas que escriban en D1 productiva. La lista completa siguiente rige la preparación de un PR de sincronización con GitHub; no la ejecutes por defecto para un ajuste cotidiano Sites-first. Al preparar ese PR, ejecuta como mínimo:

```sh
npm ci
npm run audit:dependencies
npm run test:finance
npm run test:mcp
npm run test:audit
npm run test:recovery
npm run audit:public
npx tsc --noEmit
npm run lint
npm run verify:schema
npm run build
npm run verify:independent
npm run verify:worker
npm run verify:sites
npm run verify:upgrade
```

Añade pruebas proporcionales para:

- contratos MCP, JSON-RPC, paginación y límites;
- identidad, owner-only, scopes y aislamiento entre instalaciones;
- migraciones y recuperación en una base local aislada;
- reglas financieras, redondeo, transferencias, comisiones, reservas y no doble conteo;
- relaciones entre tareas, proyectos, movimientos, obligaciones y metas;
- compatibilidad de herramientas existentes;
- regresiones de la interfaz;
- detección de secretos y ausencia de efectos secundarios.
- instalador MCP: D1 local mediante Worker binding, esquema parcial/compatible, idempotencia, conflicto de estructura, rollback/reintento y owner/origin/CSRF.

No declares aprobada una comprobación que no pudiste ejecutar. El script `scripts/qa-v2.mjs` modifica su entorno de prueba: nunca lo apuntes a producción.

`npm run verify:independent` debe ejecutarse después del build. Crea una base D1 local temporal, aplica todas las migraciones SQL contiguas desde `drizzle/0000` en orden y la elimina al terminar; no acepta ni necesita credenciales productivas.

`npm run verify:upgrade` no admite argumentos ni destinos: crea dos D1 locales temporales con datos ficticios, exporta/restaura mediante Wrangler nativo y ensaya el planificador histórico de migraciones aliasadas (hasta `0019`). Nunca usa un Site, credenciales remotas o bases existentes. Borra sus dumps ficticios al finalizar. Este planificador histórico no es requisito del instalador portable MCP; ver `SITES_MCP_SCHEMA_INSTALL.md` y `PHASE2_UPGRADE_REHEARSAL.md`.

`verify:schema` ejecuta Drizzle en una copia temporal y exige cero migraciones nuevas; además comprueba que el manifiesto del instalador sigue derivando de las migraciones. `verify:worker`, después del build, arranca el Worker compilado sobre HTTPS loopback y D1 temporal, prueba las 31 lecturas, aprobación criptográfica sintética, denegaciones y QA de la interfaz. `verify:sites` usa una proyección sintética de la fase 2, siembra solo datos de prueba, ejecuta el diagnóstico/DDL/reintento por la ruta HTTP del Worker con binding D1 y compara lecturas financieras antes/después. Nunca usa un Site, D1 remota ni credencial real. `qa-v2.mjs` rechaza destinos que no sean loopback y redirecciones; conserva esa restricción.

`npm run audit:public` inspecciona la fuente versionada, sin imprimir valores detectados. Su modo `-- --history` inspecciona todos los objetos locales, también los inalcanzables; no demuestra por sí solo la retirada de refs o cachés del servidor. Mientras el saneamiento remoto esté pendiente, CI verde no equivale a historial limpio. El estado de las fases funcionales y del sprint de cierre se rige por el roadmap; esta instrucción no autoriza iniciarlos automáticamente. Las escrituras reales del Site original dependen de su configuración privada y autorización vigentes, no del estado de un build sintético ni de una bandera pública. El mandato de desarrollo de noviembre y el cierre técnico documentado no autorizan iniciar automáticamente nuevas fases ni a reemplazar la fuente activa de Sites.

La auditoría de la fuente actual y la limpieza histórica del remoto son comprobaciones diferentes. Si el plan de saneamiento histórico sigue pendiente, conserva la advertencia: CI verde y `audit:public` sobre el árbol actual no demuestran que refs, forks, Actions o cachés remotos hayan sido purgados. Sigue `docs/HISTORY_SANITIZATION_PLAN.md`; no reescribas historia ni cambies visibilidad como parte de una sincronización ordinaria.

## Datos, migraciones y compatibilidad

- Las migraciones de `drizzle/` se aplican en orden y son parte del contrato de instalación.
- Prueba una migración en una base independiente antes de tocar una instalación existente.
- Antes de planear un respaldo, migración o recuperación, consulta `docs/MCP_BACKUP_RECOVERY.md`; aplica el procedimiento ya aceptado antes de reabrir investigaciones resueltas. El propietario acepta el respaldo lógico JSON como alternativa operativa cuando una exportación nativa de D1 no está disponible, en particular para cambios aditivos y solo si el archivo es reciente, su hash/alcance/conteos son verificables y una restauración compatible pasa en entorno aislado. Es una copia lógica parcial, nunca una imagen integral de D1 ni una autorización general para reemplazar o destruir datos. Identifica límites por propietario, auditoría, Compras y colecciones truncadas; usa `test:recovery` solo con datos ficticios y no restaures en producción sin autorización específica.
- Nunca ejecutes `migrate:fresh`, `DROP`, restauraciones o migraciones destructivas en producción sin autorización explícita.
- Prepara y verifica un respaldo cuando el cambio pueda afectar datos.
- Una actualización no debe activar ni desactivar compuertas por efecto incidental. Un nuevo release exige que el propietario autorice la configuración privada con el SHA exacto y, cuando corresponda, complete WebAuthn de nuevo.
- Si dos instalaciones tienen versiones distintas, documenta la matriz de compatibilidad y el procedimiento de actualización/reversión.
- Una publicación de código no restaura ni cambia automáticamente datos de D1.

## Seguridad del MCP

- La identidad llega de Sites por headers autenticados; los argumentos de una herramienta nunca pueden elegir `userId`, propietario o scope.
- Toda ejecución nueva exige autorización válida dentro de `ProposalEngine.commit()`, también por llamada directa; el transporte no sustituye esa guarda. Los fixtures positivos usan permisos sintéticos firmados mediante la política real, sin bypass de tests. Recuperar un recibo ya confirmado es lectura y no vuelve a ejecutar negocio.
- El servidor debe fallar cerrado sin identidad o sin política de propietario.
- Las consultas MCP deben permanecer tipadas, acotadas, paginadas y de solo lectura.
- Las 31 lecturas conservan `readOnlyHint=true` y `destructiveHint=false`. Las herramientas opt-in de propuestas declaran sus efectos de metadatos con anotaciones correctas; no equivalen a escritura de negocio. Mantén cerrados los defaults de fábrica y transporte. El Site privado puede tener escrituras habilitadas únicamente bajo su configuración autorizada y validada; el estado efectivo se comprueba mediante health autenticado, no se infiere de los defaults compartidos. Cualquier nuevo release requiere coincidencia SHA y autorización WebAuthn nueva, no una excepción en el código.
- La distribución compartida conserva `MCP_BUSINESS_WRITES_ENABLED=false` y `QA_EXECUTION_RELEASE_ID=null`. Un perfil privado QA armado requiere revisión independiente del artefacto, autorización administrativa específica y permiso WebAuthn propio ligado a proyecto/origen/D1/owner/release/catálogo. Nunca portar ese overlay o permiso a main u otra instalación; cada propuesta necesita además su aprobación humana. Ver QA_EXECUTION_SECURITY_REVIEW. Las firmas sintéticas solo prueban aislamiento local, no intención humana ni ejecución alojada.
- Reutiliza los servicios y cálculos de dominio existentes; no crees un segundo motor financiero.
- El propietario aceptó el riesgo residual conocido del respaldo lógico para una migración aditiva. No vuelvas a bloquear ese alcance solo por falta de export nativo si el procedimiento documentado satisface sus comprobaciones; tampoco extiendas esa aceptación a restauraciones destructivas o cambios de datos. Ver `docs/MCP_BACKUP_RECOVERY.md`.
- La clasificación R1/R2/R3 debe derivarse en servidor de la acción validada, cambios reales, importe, reversibilidad, alcance e impacto financiero. Nunca aceptes una clase de riesgo del modelo. La autorización temporal de cinco días solo abarca R1/R2, parte de `authorized_at`, es revocable y se verifica por propietario/instalación/release/catálogo en cada commit; R3 sigue exigiendo WebAuthn específico dentro de los 60 segundos desde `approved_at`.
- Toda indicación de autorización activa debe filtrar también el release compilado actual, propietario, instalación, origen, digest del catálogo, alcance y vencimiento; la página/health verifican la evidencia WebAuthn fijada. Un grant de una versión anterior no es efectivo para el build actual. Mantén separados los gates globales, la autorización temporal R1/R2, la preparación de ejecución productiva y la autorización de una propuesta concreta; una propuesta R3 lista requiere WebAuthn específico.
- En `get_capabilities`, `phase: 3` significa que el motor de propuestas está disponible, no que haya escrituras productivas autorizadas. `extendedReadsEnabled` refleja el opt-in de las dos lecturas adicionales. `platformHumanApprovalVerified: false` significa que no se afirma la verificación de aprobación humana nativa del host; no describe ni reemplaza el WebAuthn de la aplicación.
- Una revisión prepara el reemplazo sin revocar la vigente y publica head/invalidación/autorización/desafíos/auditoría en un solo lote CAS. Si falla, conserva la anterior; ante carrera consulta estado. Una revisión en curso no equivale a cancelar.
- El presupuesto de preparación de 2.000 filas excluye el historial audit_log, pero no recorta ninguna de las otras 17 tablas. Su staging usa solo un marcador de contexto y eventos nuevos append-only; lecturas históricas nuevas requieren un conjunto explícito y revisión. Ver docs/PR12_AUDIT_FOLLOWUP.md; no borrar historia para eludir límites.
- No expongas secretos, SQL dinámico, datos de otros propietarios ni referencias cruzadas fuera del alcance autorizado.

### Contención de exposición accidental de credenciales

- Si una respuesta o archivo expone material de autenticación, evita repetirlo, copiarlo al log o incluirlo en un reporte. Clasifica el tipo antes de actuar: credencial Git temporal de escritura, token de bypass SIWC o grant/autorización WebAuthn son distintos y no se revocan de la misma manera.
- Si existe una operación oficial de revocación/rotación con alcance, permisos y efecto de expiración comprobables, y ya hay autorización técnicamente válida que cubre la acción, ejecuta la contención sin solicitar una confirmación conversacional redundante. Conserva las aprobaciones autenticadas que la plataforma requiera y verifica el resultado mediante un estado oficial que no revele el secreto.
- Una credencial Git temporal se revoca o deja expirar solo mediante el mecanismo oficial del repositorio/Sites; `work_proxy` no requiere transportar un token al agente. Un token SIWC de bypass es credencial privilegiada: no llames a una operación que devuelva el valor en bruto para intentar demostrar su revocación. Un grant WebAuthn R1/R2/R3 es autorización de la aplicación; revocar el grant no rota la llave o autenticador WebAuthn. No confundas la renovación/revocación del grant con la recuperación del autenticador.
- Si no hay una vía oficial verificable, no simules una rotación ni construyas un acceso alternativo. Documenta la operación bloqueada y limita la contención a las acciones que dependan de ella. La contención automática no corrige la causa raíz; conserva abierto el incidente hasta que esta y la recuperación se verifiquen.

## Publicación y Sites

Distingue siempre entre código implementado, probado, publicado en una rama, fusionado, guardado como versión de Sites, desplegado y verificado en producción.

- El `project_id`, bindings, secretos y audiencia pertenecen a cada instalación y no se comparten en el repositorio.
- El manifiesto versionado usa marcadores seguros; cada colaborador debe configurar su propio Site.
- Un merge en `main` no debe desplegar automáticamente la instalación personal de otro colaborador.
- Las actualizaciones críticas de producción requieren autorización expresa, revisión reforzada, validación y rollback. Para cambios ordinarios, el pedido expreso de modificar el Site permite avanzar por el flujo normal de Sites, respetando sus confirmaciones técnicas.
- Si Sites no permite automatizar una parte del flujo, documenta el paso manual exacto; no lo simules.
- Para una instalación nueva o proyección pública, conserva `prepare:sites`, `SITES_METADATA_BOOTSTRAP.md` y `verify:hosting` estricto; no retires triggers ni edites migraciones legítimas para limpiar hallazgos. Para un Site existente, no uses ese resultado histórico como sustituto de evidencia: conserva `.openai/site-build.json` en `existing-site-code-only` y ejecuta `verify:hosting:existing-site-code-only` con evidencia oficial reciente, el SHA final y el TAR exacto. El control también exige que `MCP_SITE_PROJECT_ID` esté configurada en Sites como secreto y verificada contra la identidad del proyecto. Sigue íntegramente `docs/EXISTING_SITE_CODE_ONLY_GATE.md`; el control falla cerrado, nunca instala D1 y no admite secretos, SQL ni migraciones dentro del paquete. No edites `0008`/`0010` ni modifiques el ledger. La instalación de esquema productiva se realiza únicamente desde `/admin/mcp-schema` con confirmación autenticada del propietario. CI local verde no certifica el estado del host.

## Colaboración por fases

Varios desarrolladores pueden trabajar en fases diferentes, pero cada PR debe declarar dependencias, contratos afectados, migraciones, pruebas y criterios de aceptación. Para incorporar un PR de otra fase:

1. revisa el diff y el commit base;
2. confirma que sus migraciones son compatibles y están completas;
3. prueba el PR en una instalación aislada;
4. resuelve conflictos preservando la semántica financiera y los alcances MCP;
5. ejecuta la suite completa antes de fusionar;
6. actualiza el estado y el roadmap sin avanzar una fase artificialmente.

Para recuperar una versión usa un commit o tag verificado, crea una rama de rollback y sigue el procedimiento de la instalación. No restaures una base productiva solo porque el código anterior compile.

## Definición de entrega

Un cambio Sites-first queda descrito por su diff, pruebas, estado (local, probado, guardado, publicado) y entrada privada de sincronización. No requiere PR mientras no se ordene sincronizar GitHub. Una sincronización queda lista cuando código, pruebas, documentación y PR describen el mismo estado, CI y revisión están aprobados, no hay secretos y el rollback está documentado.
