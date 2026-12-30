## v124 · integridad financiera

- D1 v34 permanece sin cambios. La conciliación histórica requiere autorización R3 y conserva las referencias y comisiones originales.
- Las previsiones se atribuyen una sola vez y el flujo de caja sigue la cuenta efectiva. Se validaron UI, MCP y escenarios sintéticos entre espacios.
- La conciliación de datos de una instalación es independiente de la publicación del código.

# Estado actual · v123

- La instalación del propietario opera con D1 v34 y MCP en fase 3. Las escrituras se reabrieron después de renovar R1/R2 para el release.
- El propietario aceptó #95, #96, #97, #98 y la persistencia del espacio financiero. Los históricos de fondos en tránsito no fueron reclasificados.
- El cierre de sincronización se documenta en [RELEASE_V123_SYNC.md](RELEASE_V123_SYNC.md). Las referencias privadas permanecen en el registro de la instalación.

## v117 publicada con D1 v33 · aceptación pendiente

- La migración aditiva agregó seis columnas opcionales mediante el instalador oficial. No se realizó backfill ni se modificaron registros de negocio.
- El release MCP está alineado. Las autorizaciones R1/R2 del nuevo release requieren renovación personal mediante WebAuthn.
- La cobertura considera concepto, categoría, espacio y período. Las obligaciones históricas sin clasificación conservan una retención provisional. #68, #73 y #91 permanecen abiertos para aceptación.

# Estado actual reproducible

## v116 publicada; aceptación #68/#73 pendiente · 2026-12-23

- v116 se publicó desde la candidata verificada. La v115 permanece disponible como referencia de reversión. D1 conserva el manifiesto v32; no se ejecutaron DDL, migraciones ni escrituras de negocio.
- El release MCP coincide con el artefacto publicado y el esquema está listo. La autorización R1/R2 anterior no cubre v116: renewalRequired=true y businessWritesEnabled=false hasta la renovación WebAuthn personal del propietario.
- La UI y MCP comparten el resumen de cobertura de tareas. La ejecución confirmada, la asignación explícita, la desviación del estimado y la falta real de cobertura se calculan por período; compartir partida o concepto no crea una relación con una tarea.
- Las conciliaciones de asignaciones existentes conservan el presupuesto total y las porciones de otras tareas. Las reprogramaciones no liberan fondos ni eliminan vínculos históricos automáticamente.
- get_task y search_tasks exponen ejecución y cobertura efectiva; los filtros financieros MCP respetan espacio, cuenta y período según el contrato de cada herramienta. Los importes protegidos siguen sujetos al bloqueo financiero y los permisos de propietario.
- executionCoverageByMonth distingue ejecución, asignación vinculada e importe descubierto. allocationType identifica asignaciones base y additional. Los gastos previstos sin vínculo presupuestario no reducen el disponible.
- D1 mantiene límites de parámetros: las consultas de gasto se agrupan por tarea y mes en SQL y las colecciones grandes se pasan mediante JSON y json_each(?). No se modificó el esquema.
- La instalación limpia con npm ci resolvió Recharts 3.8.0 y es-toolkit 1.54.0; la auditoría de dependencias no encontró vulnerabilidades. El lockfile de GitHub ya contenía esa resolución y no se generó una actualización redundante.
- Las regresiones focales pasaron 52/52; el registro de la candidata documenta la suite MCP completa 289/289 y pruebas de volumen/D1/Workerd sintéticos. La PR #89 se fusionó como a234fdf1e5dced9445adc4c539b391ffa22d5eb2; CI #150 y la CI posterior al merge #151 terminaron correctamente, con todos los pasos completados y sin omisiones.
- El diagnóstico productivo fue de solo lectura. Identificó revisiones de cobertura que requieren comprobación humana, incluidas insuficiencias y casos ambiguos por alcance o porciones reservadas. No se reparó, liberó ni reasignó ningún fondo. La auditoría disponible no conserva fechas anteriores suficientes para clasificar de forma independiente todas las reprogramaciones históricas.
- #68 y #73 siguen abiertos para aceptación funcional y revisión selectiva de los casos históricos; #51 y #54 conservan sus pendientes externos. #82 y #83 permanecen cerrados.

## Producción v115 — cierre de #83 y sincronización GitHub · 2026-12-22

- v115 permanece como la última versión publicada y su deployment verificado sigue exitoso. D1/manifiesto está en v32; este cierre no ejecutó DDL, migraciones, escrituras de negocio ni otra publicación.
- El propietario confirmó la aceptación funcional de los avisos en su dispositivo. Renovó R1/R2; MCP confirmó `releaseMatches=true`, `renewalRequired=false` y `businessWritesEnabled=true`.
- La búsqueda de claves de avisos con JSON y `json_each(?)` evita crecer por encima del límite de parámetros D1. Las evaluaciones presupuestarias cargan estados por lotes y agrupan hasta 100 escrituras conservando compare-and-set. Los fallos financieros por subetapa se muestran como estado parcial sanitizado sin ocultar historial ni avisos ordinarios.
- PR #87 corrigió solo la resolución del lockfile a `es-toolkit` 1.54.0; Recharts quedó en 3.8.0. Sus CI #143/#144 pasaron las 20 comprobaciones, sin omisiones. El merge fue `7721244eee05b08e52bce6ef64d0f7662dfb5c65`.
- PR #86 sincronizó seis archivos funcionales y de pruebas y se fusionó como `21220a65eb22129506db724e78cc2900c58abda4`. CI #146 de la PR y #147 posterior al merge pasaron las 20 comprobaciones, sin omisiones. El primer intento #145 detectó un campo obligatorio faltante en un fixture; se corrigió el fixture sin tocar la lógica ni debilitar las pruebas.
- La comprobación estática de la fuente/build de v115 no encontró imports de `es-toolkit/compat` ni símbolos de la ruta de plantillas afectada. La remediación del lockfile es GitHub-only y no se incorporó al artefacto productivo; no se hizo un nuevo build o deployment.
- #83 está cerrado tras aceptación funcional y verificación técnica. #82 sigue cerrado; #51, #54, #68 y #73 siguen abiertos.

## Producción v114 — cierre técnico y sincronización GitHub · 2026-12-22

- v114 quedó guardada y publicada desde la fuente privada de Sites. D1/manifiesto sigue en v32; no se ejecutaron DDL ni escrituras de negocio.
- El health confirma coincidencia del release y disponibilidad de MCP. La compuerta de escrituras sigue cerrada hasta la renovación personal R1/R2 con WebAuthn para v114.
- PR #84 se fusionó como `112af43b4f9394d6bb2abb6217dd56161fd0e13b`; CI #138 de la PR y CI #139 posterior al merge pasaron todas las etapas, incluida MCP, auditoría, recuperación, TypeScript, lint, esquema, build, Sites, upgrade y escaneo de patrones comunes de credenciales.
- En cinco recargas calientes del navegador remoto, la mediana hasta ver la pantalla principal fue 1.766 s; la línea base fue 2.371 s (n=5 por muestra, reducción observada de 25.5%). Esto no mide el inicio frío de una PWA ni el desbloqueo WebAuthn real.
- El centro de avisos abrió sin 503 visible; la cobertura sintética de 120 avisos valida conteo y páginas. La paginación/historial real desde el dispositivo del propietario está pendiente de UAT.
- #82 y #83 permanecen abiertos hasta completar la validación funcional con el propietario. #51 y #54 siguen abiertos por sus pendientes propios. #68 y #73 no se modificaron en este ciclo.

## Producción v113 — cierre técnico y sincronización GitHub · 2026-12-21

- v113 está activa y D1/manifiesto continúa en v32. El pin MCP quedó alineado; la verificación de health disponible confirmó `releaseMatches=true`, `productionExecutionReady=true` y `businessWritesEnabled=true`. No se ejecutó DDL ni se modificaron datos financieros.
- GitHub `main` está en `4cd9ed6cb07dc9bba50848f36cf82b27437b6bba`, merge de la PR #80. La CI de la PR (#133) y la posterior al merge (#134) pasaron 23/23 etapas sin pasos omitidos.
- La corrección de distribución usa la atribución semántica (partida, concepto, tarea, proyecto y detalle normalizado): permite repetir partida/concepto cuando cambia la atribución y rechaza duplicados semánticos de forma atómica. Las pruebas de siete líneas y cinco tareas son sintéticas.
- La prueba de hosting conserva el fixture público sintético derivado del prefijo de migraciones públicas y sus comprobaciones de integridad; no depende del historial privado de Sites. Los archivos `.openai`, secretos y documentación operativa privada no se sincronizaron.
- v112 sigue guardada y no desplegada. No se registró la factura real ni se hicieron escrituras financieras productivas. La aceptación funcional de la factura permanece pendiente del propietario; #56 sigue abierto. #68 y #73 mantienen sus pendientes más amplios y #54 sigue abierto por contención de seguridad.
- El roundtrip MCP local excedió el límite de tiempo del ejecutor tras avanzar por D1/workerd. Las dos ejecuciones completas de CI en GitHub Actions pasaron la suite MCP; la evidencia distingue una limitación de velocidad local de una regresión.

### Capas de acceso del Site y de Vida en Orden

- **Audiencia del Site:** la política personalizada permite a la persona propietaria y a la usuaria Viewer invitada abrir la app publicada. Un rol Viewer no otorga edición de la fuente ni administración del Site.
- **Fuente privada de Sites:** se controla mediante el acceso de escritura al repositorio privado de la fuente. No se deriva de ser Viewer del Site ni de una membresía en la aplicación.
- **Membresías de Vida en Orden:** una invitación aceptada crea acceso de aplicación y un tenant individual; las consultas y cambios de negocio se limitan a ese tenant. La existencia de la membresía no amplía los permisos de Sites ni de la fuente privada.
- **MCP:** las rutas y herramientas MCP de esta instalación mantienen acceso exclusivo del propietario. Esta restricción no debe presentarse como una descripción de toda la audiencia del Site.
- **Auditoría disponible:** la invitación #43 registra creación y aceptación. Sites no expone historial por colaborador para la concesión Viewer, por lo que no se puede determinar de forma independiente cuándo ni cómo se agregó esa autorización.

## Candidata de integridad de listas de Compras #66 — 19–20 de diciembre de 2026

- La fuente privada de Sites parte del código publicado en v107 y conserva las correcciones previas. La corrección semver integrada en GitHub por PR #72 se incorporó al lockfile de esta fuente como cambio posterior a v107; no implica una nueva publicación.
- El alta rápida une la creación de la lista, el primer renglón y la auditoría en una operación idempotente. El catálogo marca la pertenencia exacta por producto, variante y presentación y presenta por separado el estado comprado.
- Las eliminaciones MCP de listas vacías están declaradas R3 y bloquean plantillas, renglones, sesiones y referencias no propias. La eliminación en lote falla completa cuando una lista no es elegible. No se modifica D1 productiva ni se ejecutan migraciones.
- La reconsulta productiva owner-only de solo lectura encontró 25 listas; 22 comparten un nombre normalizado. Veintiuna están vacías, no son plantillas y no tienen sesiones. Una conserva artículos y una sesión completada; queda excluida de cualquier lote. No se eliminaron filas ni se preparó una propuesta R3.
- La aparente discrepancia de D1 se resolvió: el overview de Sites devuelve 50 nombres como máximo en esta lectura y omitió tablas de Compras aunque MCP sí las lee; su contador de omisiones no refleja el recorte. El GET owner-authenticated de `/api/admin/mcp-schema` inspeccionó el manifiesto v31 completo y mostró la estructura lista, sin elementos pendientes ni conflictos. No faltaba `mcp_stage_finance_transactions` y no se ejecutó DDL.
- `MCP_SITE_PROJECT_ID` se verificó por escritura/readback oficial contra el ID canónico del mismo Site; la variable quedó como secreta, presente y redactada en la revisión 55. No se conservó ni expuso su valor. Esta revisión aplica a un deployment futuro.
- La compuerta `existing-site-code-only` aprobó la candidata v108 desde el SHA exacto `7daac94ceff37c7ce00e69d9780df63e348b7649` y el `dist` ya construido. El TAR se comparó archivo por archivo; el release anterior v107 terminó `succeeded`, el pin de producción coincide y no hay migraciones pendientes ni cambios D1. No se reconstruyó el Worker.
- El saneamiento productivo permanece sin cambios. Tras la autorización de publicación, se debe revalidar relaciones y listas y presentar una propuesta R3 solo para las listas que sigan elegibles; la lista con artículos y sesión se conserva.
- Regresiones finales: MCP 282/282, con roundtrip D1/Workerd (102 operaciones, 135 ejecuciones); Compras 12/12; UI 8/8; finanzas 19/19; auditoría 4/4; recuperación 14/14; TypeScript aprobado; ESLint sin errores (cuatro advertencias preexistentes); `npm audit` sin vulnerabilidades; manifiesto local v31/digest verificado. Ninguna prueba usó D1 productiva.
- El detalle de cambios y límites se encuentra en [ISSUE_66_SHOPPING_LIST_INTEGRITY.md](ISSUE_66_SHOPPING_LIST_INTEGRITY.md). La candidata quedó guardada como versión Sites v108 desde `7daac94ceff37c7ce00e69d9780df63e348b7649`, sin deployment; v107 sigue siendo producción.

## Candidata de correcciones financieras #68–#70 — 18 de diciembre de 2026

- Esta iteración parte de la fuente privada de Sites y de la v106 publicada, que coincidían al iniciar el trabajo. GitHub `main` sigue siendo una proyección anterior y no fue la base de implementación.
- #68 separa la desviación del estimado de la cobertura presupuestaria; reprogramar dentro del mismo mes conserva el vínculo. El ajuste concilia por mes sobre asignaciones existentes, respeta otras porciones y no aumenta el total de la partida. UI y MCP usan la misma acción de dominio.
- #69 conserva en el período el gasto y cobertura de una ocurrencia pagada, sin reactivar la obligación ni crear compromiso futuro. El selector MCP también incluye pagos del período con vencimiento anterior o posterior.
- #70 resuelve la tarifa por banco de origen y destino con fallback y cero explícito. Las operaciones nuevas guardan la tasa y bancos aplicados; editar solo el importe conserva la tasa histórica y cambiar modalidad aplica la regla vigente.
- La lectura owner-only de producción identificó dos asignaciones adicionales que deben compararse individualmente con la cobertura automática tras una eventual publicación y un cargo ACH ingresado como movimiento separado. No se borraron ni recalcularon. El detalle específico permanece en la conversación privada y no se copia a issues.
- El Worker se construyó una vez desde el commit funcional exacto `6ba4eee77e57d922c2e6e203ac73092f05f37188`. La versión Sites v107 quedó guardada con artefacto code-only desde ese SHA y sin deployment. Las pruebas de Worker, Sites, upgrade e instalación independiente pasaron con datos locales sintéticos. El chequeo de instalación se ejecutó sobre una copia pública sanitizada (registro privado omitido e ID de Site reemplazado por placeholder): aplicó localmente las 32 migraciones y verificó 121 tablas. Ejecutado sobre el checkout privado, el scanner señala los identificadores de `.openai/`, como corresponde; el escaneo de los 22 archivos públicos modificados no encontró datos privados. No se desplegó ni se modificó D1 o datos financieros productivos.
- El registro Sites-first de estos issues se encuentra en [ISSUES_68_69_70_FINANCE_REGRESSION.md](ISSUES_68_69_70_FINANCE_REGRESSION.md).

## Asignación de espacios en previsiones de tareas — 17 de diciembre de 2026

- La revisión de producción encontró los presupuestos, obligaciones y metas existentes con su espacio correcto. Las previsiones con gasto estimado sí carecían de espacio explícito; las partidas personales y sus vínculos indican que pertenecen al espacio personal. Caona Labs continúa sin partidas presupuestarias.
- El aviso de revisión que reaparecía al guardar una fecha se debe a que la previsión y su porción vinculada de presupuesto no coincidían en espacio. La acción de asignar espacio recalcula ahora el estado de revisión con los vínculos presupuestarios existentes y lo limpia cuando la asignación queda alineada.
- La causa de código era una función auxiliar de previsiones definida como privada en el servicio de tareas y utilizada sin importación por el motor de propuestas. Se exporta desde su módulo original y se importa en el servicio de propuestas; una regresión sintética cubre la reasignación y el recálculo.
- La interfaz vigente ya filtra categorías y previsiones por el espacio seleccionado; no se duplicó ese filtro. No se cambió D1, no se ejecutó DDL ni se modificaron movimientos. Las asignaciones de negocio pendientes se aplicarán mediante propuestas oficiales después de reautorizar R1/R2 para el nuevo release.

## Colchones financieros por cuenta y espacio — 15 de diciembre de 2026

- Los colchones explícitos de cuentas bancarias, de ahorro o efectivo activas y de espacios activos se suman una sola vez. Las cuentas de crédito y archivadas no aportan colchón.
- En una vista de espacio solo cuentan su reserva y las de sus cuentas. «Todos» suma las reservas de espacios y cuentas activas, incluidas las cuentas aún no asignadas.
- El colchón general heredado se aplica una sola vez en «Todos» mientras no exista ninguna reserva específica, incluso una reserva explícita de cero. Al definir una reserva específica deja de aplicarse el valor heredado. No se trasladan importes automáticamente.
- Finanzas, disponibilidad de Planificación y lecturas MCP usan la misma regla. El colchón reduce la disponibilidad, sin modificar saldos ni movimientos.
- La migración aditiva v28→v29 incorpora un campo nullable a cuentas y a su tabla de staging. No realiza backfill. La instalación productiva requiere autorización independiente.

Actualizado el 14 de diciembre de 2026. Los SHAs privados, la configuración de runtime, los artefactos, la salud detallada del MCP y los datos de la instalación se conservan solo en `.openai/sites-sync-state.json`.

## Configuración, bancos y espacios de Finanzas — 14 de diciembre de 2026

- Se reorganizó Configuración en secciones navegables para privacidad, usuarios y Finanzas; esta última separa preferencias, bancos y comisiones, espacios financieros y respaldos.
- El catálogo de bancos ahora es administrable y las comisiones se definen por banco de origen, con excepciones por destino y fallback a las tarifas generales ya existentes. El formulario de transferencia permite crear un banco sin abandonar el movimiento.
- Las cuentas admiten datos opcionales de titular y cuenta y presentan una tarjeta para compartir, copiar como texto o exportar como imagen. Las lecturas MCP omiten identificadores de cuenta por defecto; se incluyen solo cuando se solicitan explícitamente. La modificación de estos datos utiliza propuesta R3.
- Los espacios agrupan cuentas y partidas presupuestarias; Finanzas, disponibilidad de Planificación y componentes financieros del Resumen se filtran según la selección. Una apertura nueva toma el espacio predeterminado; los cambios de espacio y recargas dentro de la sesión mantienen la selección activa.
- Las rutas y sub-vistas, incluida una lista de Compras, se restauran después de volver del segundo plano o renovar el estado de privacidad.
- La candidata agrega la migración D1 aditiva v27→v28 `0028_daffy_carmella_unuscione.sql`; no contiene backfill ni cambios en registros de negocio. Producción continúa en D1 v27 y no se ejecutó DDL productiva.
- Verificación actual: esquema/manifiesto v28 verificado; tests sintéticos MCP del roundtrip en SQLite aprobados; roundtrip completo en D1/workerd aprobó 96 operaciones y 126 ejecuciones; TypeScript aprobado; lint sin errores (cuatro advertencias preexistentes). El control histórico `verify:hosting` continúa estricto y marca DML legítimo en migraciones 0008/0010; la comprobación separada `existing-site-code-only` requiere evidencia fresca del entorno y el paquete exacto.
- Las pruebas de aislamiento de #43 se ampliaron: dos invitados con bancos, cuentas y espacios de idéntico nombre conservan datos separados; accesos cruzados a banco, cuenta y espacio fallan por referencia no encontrada; el MCP del invitado permanece denegado. No se modificó la audiencia ni se alteraron datos reales.
- Estado operativo al iniciar esta revisión: Sites v95 publicado desde `524dce585b234569de9c34b469bd1ef02cf4eafd`, D1 v27 y entorno revisión 40. La lectura actual de `get_capabilities` confirma el release MCP activo. Con la autorización ya concedida para esta configuración canónica, `MCP_SITE_PROJECT_ID` se volvió a establecer como secreto desde el ID canónico y el readback oficial, redactado, confirmó la misma revisión 41. Esa revisión tomará efecto al desplegar; no se leyó el valor anterior.
- `verify:hosting` conserva su resultado estricto y detecta DML histórico legítimo en 0008/0010. El gate code-only se generalizó para el modelo aprobado de #43: Site privado en allowlist, owner como único usuario interno, sin grupos/editores y conteo exacto de Viewers externos contra membresías personales; el control de pertenencia de la app sigue en cada operación y MCP queda owner-only. La nueva regla pasó su prueba positiva y sus rechazos adversariales. No se aplicó DDL productiva, no se cambió la audiencia, no se modificaron cuentas reales ni se sincronizó GitHub. #54 sigue independiente y abierto.

## Revisión definitiva de #43 — 12 de diciembre de 2026

- Se mantiene el alcance aprobado: espacios personales independientes, invitados solo por la interfaz web, MCP exclusivo del propietario y acceso privado por invitación. La sección Usuarios y accesos explica que primero se autoriza a la persona como Viewer en ChatGPT Sites y luego se crea la invitación de Vida en Orden; no se concede rol Editor.
- Producción quedó publicada en v95 con D1 v27. La cuenta invitada Viewer completó las comprobaciones funcionales reportadas por el propietario; no se habilitó MCP a invitados. No se ejecutó DDL de v28 ni se cambió la audiencia durante esta revisión.
- La auditoría de solo lectura del ámbito financiero histórico encontró únicamente diez categorías y una fila de configuración financiera; no encontró cuentas, movimientos, presupuestos, obligaciones, ocurrencias, metas, repartos ni auditoría asociados. La creación conjunta y el solapamiento parcial de nombres sugieren una configuración anterior, pero no prueban quién es titular ni su origen. No se reasignó nada. Pruebas sintéticas confirmaron que una identidad invitada coincidente con ese valor histórico sigue recibiendo un tenant aleatorio independiente.
- La suite completa pasó 438/438; TypeScript y build pasaron, y ESLint terminó con cero errores y cinco advertencias preexistentes. El artefacto v95 es code-only (270 archivos reportados por Sites, sin SQL ni migraciones) y conserva su identidad de release exacta.
- El deployment v95 aparece exitoso en el inventario de versiones; el entorno actual está en revisión 40 y mantiene redactados los secretos. `get_capabilities` confirmó que el MCP productivo actual coincide con su release, tiene R1/R2 activas y R3 separada. Esa lectura no acredita la igualdad de identidad requerida para un nuevo release.
- El respaldo lógico nuevo se exportó el 12-dic a las 22:07 UTC y pasó parseo, validación de referencias restaurables, unicidad de IDs y cobertura declarada para el ámbito del propietario. Incluye Compras sin truncamiento reportado, pero Compras no se restaura desde este JSON; auditoría es referencia y no se reimporta. No incluye esquema físico/ledger D1, identidad de instalación ni estado interno de MCP, y no cubre el ámbito financiero histórico separado. No se restauró.
- La transición v26→v27 se instaló y #43 se cerró administrativamente después de la primera aceptación funcional. El ensayo demostró que la publicación de una actualización de código sobre D1 v27 es compatible; v28 seguirá una migración aditiva separada con autorización. #64 conserva la sincronización Sites-first pendiente.

## Recuperación de fuente y preflight #48/#59 — 12 de diciembre de 2026

- La fuente privada original se reabrió por el helper oficial de Sites. El HEAD verificado es `29bea8a42cb6abfa34fe5289ada1a2a516c651e5`, cuyo padre de código es `1591c23c040d643eeb9d6a7084461a6de72ca578`. La copia local anterior `e4da44c1` estaba desactualizada y no se usó para reconstruir ni reemplazar la fuente. Las correcciones de privacidad focalizada permanecen en el árbol.
- Sites conserva los snapshots v89 (#48), v90 y v91 (#59) sin deployment. La producción sigue en v87, con deployment exitoso, MCP listo y revisión de entorno aplicada 34. D1 sigue documentada en manifiesto v21. La configuración persistida actual está en revisión 35 y tendrá efecto solo en un deployment futuro.
- La identidad de `MCP_SITE_PROJECT_ID` quedó probada por la escritura expresamente autorizada al ID canónico del Site y el readback oficial exitoso en la misma revisión 35; el secreto sigue marcado sensible y redactado. No se leyó el valor previo ni se cambió de nuevo. El gate formal ahora requiere registrar explícitamente el método y la coincidencia de revisiones. Esta prueba solo cubre la configuración guardada; no acredita que v87 ya use la revisión 35.
- El gate integral de prepublicación no se declara aprobado: `sites_get_site` puede devolver material SIWC sin redactar, por lo que no se invoca hasta que la plataforma corrija el contrato. Sin esa lectura segura tampoco se recopila evidencia reciente de audiencia/propiedad para el gate completo.
- La contención SIWC sigue pendiente. Ninguna operación que vuelva a emitir el bearer fue repetida; no se usó el material expuesto. Se preparó un reporte sanitizado en `docs/SITES_SIWC_SECURITY_ESCALATION.md`. El issue #54 permanece abierto hasta revocación verificable y corrección del origen de exposición.
- La candidata independiente de #48 se guardó como Sites v92 desde SHA `fd20bfd7b351c7e7f64b21a6eff3989904a4213b`, con manifiesto v25 y artefacto local SHA-256 `95fa2d5592e10a77fc00ee01544b05e966cb790f377308450a015de3216d36f5`; Sites confirmó el mismo SHA de fuente, artefacto almacenado de 258 archivos y ningún deployment. El hash local y el hash de almacenamiento son evidencias distintas.
- La candidata independiente de #59 se guardó y reabrió como Sites v93 desde SHA `8c2571028bc9869cfeafc4ff55c34156ae643f31`, con manifiesto v26. El TAR local code-only es SHA-256 `d8502b4cd04709d0f9c601fa1e76d9fd81eb69a4c8d54ca5fb7e2255e5a719ff` (3,888,155 bytes, 279 entradas, 262 archivos escaneados); Sites confirmó el mismo SHA de fuente, hash de artefacto almacenado `sha256:b35819f024de997dcff41f5d5895e1681d1f19ef9162929243ae23294eb0a7b8`, 263 archivos reportados y ningún deployment. Los hashes locales y almacenados se mantienen separados y no se afirma equivalencia binaria.
- v92 y v93 son snapshots guardados, no publicaciones ni aprobaciones del gate integral. Un paquete genérico inicial del v93 incluyó migraciones y fue descartado; el artefacto guardado se rehízo con `existing-site-code-only` y se verificó sin SQL, migraciones, secretos detectables ni diferencias de archivos/build. No se guardó el artefacto genérico.
- No se publicó, no se ejecutó DDL y no se modificaron datos de negocio, permisos, autenticadores ni autorizaciones MCP. Las 52 pruebas previas siguen correspondiendo al mismo código funcional hasta `1591c23c`; en esta verificación se ejecutaron 67 pruebas dirigidas, TypeScript, build, `verify:schema`, `verify:worker` y `verify:sites` con datos sintéticos.
- #48 y #59 siguen abiertos. #56 permanece publicado/sincronizado mediante PR #63 y abierto, pendiente de aceptación funcional.

## Trabajo #48/#59 — 11 de diciembre de 2026

- Estado oficial comprobado: Site activo y owner-only; producción v87; D1 en manifiesto v21. El último snapshot guardado es v91, sin deployment. v89 (#48) y v91 (#59) son antecedentes, no candidatas definitivas del ajuste actual. El código corregido quedó guardado en la fuente privada mediante el helper oficial desde HEAD `e4da44c1`, commit `1591c23c040d643eeb9d6a7084461a6de72ca578`; aún no tiene candidata Sites nueva ni deployment.
- Se ajustó la frontera de privacidad: con Finanzas bloqueada, se retiran datos contables estructurados y vínculos contables. Tareas/subtareas, áreas, proyectos, eventos, planificación, notas y Compras conservan textos originales, fechas, relaciones ordinarias, gastos estimados y precios comerciales. No se detecta ni clasifica texto libre por heurísticas.
- La edición ordinaria de tareas, áreas, proyectos y eventos sigue disponible; acciones que alterarían contabilidad mantienen validaciones e integridad en el servidor. Sidebar, Resumen y Planificación muestran placeholders financieros; el header no expone montos. El centro interno protege avisos, IDs, contadores, reglas y destinos de obligaciones y presupuestos, y conserva contenido/configuración de registros ordinarios. Los resúmenes no incluyen datos contables.
- La frontera MCP es independiente: bloquear la interfaz no revoca ni restringe sesiones autenticadas de ChatGPT/MCP ni modifica R1/R2/R3. El bloqueo se describe solo para la app, sus endpoints, renderizado, cachés y fuentes de datos asociadas.
- Pruebas del ajuste: 52/52 pruebas sintéticas dirigidas, TypeScript, build, lint (0 errores, cinco advertencias), `verify:worker` y luego `verify:sites` con D1 sintética. Ambas verificaciones pasaron secuencialmente; fallos iniciales simultáneos por `dist` incompleto se repitieron correctamente tras el build. `verify:schema` y `verify:upgrade` no se repitieron porque el esquema no cambió. WebAuthn físico y validación visual manual móvil/escritorio siguen pendientes.
- Gate de identidad: el historial muestra que `siteProjectIdMatchesSite` fue requerido desde `57ae99e` y está presente en el código publicado v87. El registro de #56 afirma `finalArtifactGate: passed` y presencia/readback del secreto en revisión 30, pero no conserva la procedencia verificable del booleano de igualdad. Hoy Sites informa la revisión 34, confirma presencia secreta y redacta el valor; `/api/admin/mcp-schema` solo verifica esquema. El gate actual permanece fail-closed; no se publicó.
- Respaldo lógico del 11-dic: exportado 10:47 UTC, 1,069,412 bytes, SHA-256 `4682ecd4f2dfc0685ff61556cb8b0dd58db665c8d77803bfa071caaed93ba64a`; integridad, cobertura y relaciones verificadas conforme al runbook. Incluye 38 renglones y 27 observaciones de Compras, pero el importador no restaura Compras y el JSON no contiene esquema físico, ledger, autenticadores ni sesiones. Es respaldo lógico limitado, no recuperación integral de D1; verificar vigencia antes de DDL productiva.
- Transiciones separadas: #48 v21→v25 (`0022`–`0025`) y #59 v25→v26 (`0026`); instalación/reintento/preservación ensayados con datos sintéticos. No se ejecutó DDL productiva ni se cambiaron datos, Finanzas, permisos, secretos o autenticadores; no se publicó ni sincronizó GitHub.
- #56 sigue publicado/sincronizado mediante PR #63, abierto y pendiente de aceptación funcional del propietario. #48 y #59 también continúan abiertos.
## Reconciliación operativa Sites-first — 10 de diciembre de 2026

La sección siguiente recoge el preflight del día anterior. Su estado de producción permanece vigente salvo que una verificación posterior indique lo contrario; la sección del 11-dic registra los cambios de preparación y pruebas realizados en esta sesión.

## Reconciliación operativa Sites-first — 10 de diciembre de 2026

- La relectura oficial confirma el Site activo y owner-only en v87, con deployment exitoso y D1 en manifiesto v21. La fuente interna se abrió con el helper oficial, está limpia en su HEAD vigente y desciende del commit de v87; el código privado actual y el release publicado son estados diferentes.
- El registro privado confirma para #56 publicación en v87 y sincronización por PR #63 fusionado. GitHub mantiene el issue abierto (`issueClosed=false`); no se cambia ni se cierra mientras falte la aceptación funcional del propietario.
- Las secciones anteriores que dicen que #56 sigue sin publicar o sincronizar describen un estado histórico anterior y quedan supersedidas por esta reconciliación. No se repitió DDL ni se modificó Finanzas.

## Candidata de privacidad #48 — verificación posterior del 10 de diciembre de 2026

- La auditoría de hoy confirmó versión publicada v87, manifiesto D1 productivo v21 y fuente privada de trabajo en el helper oficial. La candidata local de privacidad está implementada con passkeys separadas de MCP, sesiones server-side, proyección sin datos financieros y recuperación mediante códigos de un solo uso. Los límites y la frontera pendiente de revisión están en `docs/ISSUE_48_PRIVACY_LOCK.md`.
- La candidata añade migraciones 0022–0025 y manifiesto v25; no se instalaron en producción. Las políticas siguen apagadas. Antes de activarlas faltan revisión crítica de arquitectura, recuperación probada con el propietario y autorización de DDL productivo.
- No se guardó de nuevo la candidata en Sites, no se publicó ni sincronizó a GitHub. No hubo escritura de negocio financiera ni cambio de autenticadores o credenciales. #56 sigue abierto, pendiente de aceptación y sincronización.

## Auditoría UX de Compras — 10 de diciembre de 2026

- El Site original sigue activo, privado y owner-only. El manifiesto productivo y la candidata coinciden en v21; el cambio no requiere DDL ni reinicializa los datos.
- La causa del catálogo invisible en “Productos y opciones” era que esa pantalla solo revisaba artículos sin categoría. El catálogo completo se añadió como gestor por categoría con búsqueda, edición y opciones comerciales anidadas; la revisión de pendientes se conserva debajo.
- Se añadieron el historial cronológico completo de observaciones y captura manual por presentación, y el detalle de facturas con renglones y conciliaciones separadas. La comparación solo equipara la misma presentación; las unidades desconocidas no generan precio unitario.
- Las listas ahora estiman por presentación, establecimiento y sucursal, separan subtotal/ITBIS/total conocidos y señalan importes parciales o precios no vigentes. El carrito separa referencia vigente y cifras reales; la diferencia solo se calcula con cantidades adquiridas, precio vigente y totales completos. El esquema no conserva un snapshot independiente del costo al inicio.
- El historial del Site expone las 27 observaciones de precios y los 38 renglones de la factura real. La conciliación de productos está completa, pero la factura conserva cantidades, precios unitarios o datos de encabezado desconocidos; la conciliación de importes permanece separada y no se completó arbitrariamente.
- La primera inspección encontró que una conciliación pendiente de líneas bloqueaba toda selección financiera. Se separó ese bloqueo: un gasto confirmado puede revisarse manualmente por fecha, total, moneda y cuenta aunque las líneas sigan pendientes; el servidor valida además la fecha exacta y rechaza movimientos duplicados. No se creó ni vinculó ningún movimiento.
- La reconciliación de factura evita repetir una observación confirmada idéntica. La ruta condicional quedó incluida en el staging MCP con una forma SQL limitada y probada; ningún dato productivo se cambió durante el desarrollo.
- La herramienta de lectura MCP no lista recibos completos; la verificación de los datos reales se hizo en la interfaz owner-only. La prueba móvil automatizada sigue pendiente; la revisión manual de escritorio y las pruebas sintéticas pasaron.
- Issue #31 sigue siendo el issue correspondiente; no se creó uno duplicado. No se completó ninguna firma WebAuthn en nombre del propietario: las escrituras MCP permanecen bloqueadas hasta su renovación personal para el release actual.

## Prepublicación histórica del issue #56 — 10 de diciembre de 2026

- Se releyó el Site por las herramientas oficiales: sigue activo, owner-only, versión publicada 84 y D1 en manifiesto v19. La compatibilidad autenticada del manifiesto instalado fue satisfactoria; el pin del release no se modificó.
- El primer escaneo del artefacto detectó el ID privado del Site compilado desde importaciones estáticas de `.openai/hosting.json` en rutas MCP de autorización. La candidata se corrigió para resolver `MCP_SITE_PROJECT_ID` como secreto de runtime; las rutas fallan cerrado cuando falta o es inválido. La variable secreta se configuró y su presencia/redacción se comprobó con el mecanismo oficial. Este cambio de entorno aún no se aplica a producción porque requiere un nuevo deployment.
- El gate ahora exige evidencia booleana de coincidencia entre esa variable y la identidad oficial, sin guardar el valor. El gate estricto de instalaciones nuevas y las migraciones históricas permanecen intactos. La publicación espera un build y TAR finales con SHA exacto, un segundo escaneo sin datos privados y las compuertas autenticadas de esquema y release.
- El respaldo lógico vigente y la prueba sintética se documentan en `ISSUE_56_DISTRIBUTED_EXPENSES.md` y `MCP_BACKUP_RECOVERY.md`. El JSON contiene Compras y el restaurador lo rechaza íntegramente; solo sirve de apoyo lógico a las migraciones aditivas, no es recuperación integral de D1 ni habilita restauración.
- No se aplicó DDL productivo, no se cambiaron movimientos, no se publicó y no se sincronizó GitHub. La validación visual y táctil del propietario se hará después de una publicación controlada; issue #56 sigue abierto.

## Verificación histórica del 9 de diciembre de 2026

- Sites conserva la versión 84 publicada; el deployment de esa versión figura como `succeeded` y owner-only. La fuente privada se abrió y verificó por su helper oficial; GitHub `main` continúa en `0e6cc6eda5d2c7c9d391361a7560f95b75271b60`. Estos estados son distintos y se verificaron por sus mecanismos oficiales.
- La candidata integral del issue #56 está implementada, pasó las pruebas sintéticas, se guardó en la fuente privada y se reabrió para confirmar persistencia. No se ha publicado, instalado en D1 productiva, sincronizado con GitHub ni aplicado a movimientos reales.
- La rotación/revocación de SIWC autorizada por el propietario se completó mediante la operación oficial. No se expone ni se reutiliza el valor anterior.
- El detalle del modelo, las dos migraciones aditivas, decisiones de cargos y controles de recuperación se documenta en `docs/ISSUE_56_DISTRIBUTED_EXPENSES.md`.

## Producción y fuente Sites — registro anterior al 9 de diciembre

- El último estado productivo registrado es v81 y el esquema MCP instalado es v18. En la auditoría del 5-dic no se reconsultó el Site/D1 en vivo por el incidente de credenciales del issue #54; verificar ese estado por una ruta segura antes de operar.
- La revisión financiera diaria se prepara en la fuente privada Sites. El nuevo catálogo de lectura MCP y las correcciones no están publicados; producción conserva el catálogo y el código del release activo hasta que el propietario autorice una publicación.
- La D1 productiva no recibió cambios de esquema. La fuente contiene la candidata aditiva 0019 para Compras; no se ejecutaron DDL, migraciones ni escrituras de negocio productivas.
- La herramienta MCP de proyección por fecha está implementada en código y pruebas locales; requiere publicación autorizada para aparecer en la conexión productiva de ChatGPT.
- El issue #31 está implementado y validado con D1 sintética; la auditoría final además corrigió la transición v18→v19 para que Compras permanezca deshabilitado hasta confirmar el manifiesto y su marcador. La candidata 0019 sigue sin instalarse. No se importó la lista del propietario ni se publicó o sincronizó GitHub.

## Issues

- #45: corrección de disponibilidad diaria, tratamiento de ocurrencias cerradas y desglose MCP; fuente Sites-first en preparación y pendiente de publicación.
- #46: selector jerárquico y resumen de costos continúan publicados desde v79. La corrección actual mantiene su integración con gastos previstos; QA móvil de la entrega original sigue pendiente.
- Los dos issues siguen abiertos y pendientes de sincronización. Esta tarea no modificó GitHub.

## Seguridad y pruebas

- El MCP diario consulta únicamente información privada del propietario autenticado y ejecuta lecturas `SELECT`. Los datos de pruebas proceden de SQLite y D1 local sintéticos.
- Las reglas de autorización, WebAuthn, pin y permisos no fueron modificadas. La fuente nueva aún no cambia el release ni la autorización WebAuthn de producción.
- La auditoría final corrigió la transición v18→v19 y sus pruebas sintéticas pasaron. Ese ajuste está en el checkout local de revisión; no se guardó de nuevo en la fuente remota porque el issue #54 sigue sin contención verificable y el acceso de escritura no se obtuvo.
- El issue #54 permanece abierto y sin comentarios; su causa raíz y contención no están verificadas. Durante la auditoría no se accedió a rutas de Sites que pudieran exponer credenciales. La evaluación de Compras y el plan de instalación están en `SHOPPING_PRODUCTION_READINESS.md`.
