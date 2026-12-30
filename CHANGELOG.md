# v124 · integridad financiera y conciliación histórica

- Se admiten vínculos R3 de fondos con pagos históricos íntegros y cerrados. Se preservan movimientos, comisiones, estados y auditoría.
- La atribución económica prioriza el espacio explícito. Las proyecciones distinguen propiedad económica y cuenta de cobro o pago.
- Se conserva D1 v34 sin migraciones nuevas. Se verificaron la publicación y la aceptación funcional del propietario. Véase [la validación](docs/FINANCIAL_HISTORICAL_RECONCILIATION.md).

# v123 · fondos en tránsito, navegación móvil y persistencia del espacio

- D1 v34 incorpora la estructura aditiva para flujos explícitos y conciliación aprobada. Los históricos permanecen sin reclasificar.
- Se corrigen la navegación de aprobaciones, la eliminación en lote de listas vacías y el ancho móvil. La selección del espacio financiero se conserva al revalidar y recargar.
- Aceptación funcional del propietario completada. Véase [cierre v123](docs/RELEASE_V123_SYNC.md).

# Publicación v117 · transición presupuestaria v33

- El manifiesto MCP se genera desde las migraciones revisadas y se verifica con `npm run verify:schema`.

- Se corrige la compensación entre obligaciones y asignaciones por concepto, espacio y período. Las porciones reservadas para tareas permanecen protegidas.
- D1 v33 añade seis columnas opcionales sin backfill. Las obligaciones históricas sin clasificación mantienen una retención conservadora hasta su revisión.
- La publicación Sites-first conserva es-toolkit 1.54.0 y Recharts 3.8.0. La renovación WebAuthn del nuevo release es independiente. #68, #73 y #91 siguen abiertos.

# Publicación v116 y sincronización de #68/#73 · 2026-12-23

- La candidata privada autorizada se publicó como v116; v115 se conserva para reversión. D1 mantiene manifiesto v32, sin DDL, migraciones ni escrituras productivas de negocio.
- UI y MCP comparten el resumen financiero de tareas. La corrección separa desviación del estimado, gasto ejecutado y cobertura; conserva la asignación histórica, no duplica cobertura existente y no libera fondos al cerrar tareas.
- Se verificaron reprogramación en el mismo período, exceso de gasto con cobertura suficiente, ratificación idempotente, preservación de porciones de otras tareas, anulaciones/correcciones, atomicidad, consultas agrupadas y límites D1.
- El artefacto validado contiene es-toolkit 1.54.0 y Recharts 3.8.0. No se cambió ninguna otra dependencia para esta candidata.
- La PR #89 se fusionó como a234fdf1e5dced9445adc4c539b391ffa22d5eb2. CI #150 y CI posterior al merge #151 terminaron correctamente, con todos los pasos ejecutados y sin omisiones.
- El diagnóstico productivo posterior fue de solo lectura. Los casos ambiguos y las insuficiencias reales siguen para revisión humana; no se modificaron registros ni se repararon asignaciones.
- #68 y #73 permanecen abiertos hasta la aceptación funcional del propietario y la revisión histórica selectiva. El pin está alineado; se requiere una nueva autorización R1/R2 para habilitar escrituras MCP.

## Cierre técnico de v115 y sincronización de #83 · 2026-12-22

- v115 sigue siendo la versión productiva; el propietario aceptó el centro interno de avisos en su dispositivo. D1 continúa en v32, sin DDL, migraciones ni escrituras de negocio.
- La generación de avisos consulta claves con JSON y `json_each(?)`, mantiene dos parámetros D1 por consulta y agrupa el trabajo presupuestario. Las escrituras se agrupan hasta 100 sentencias por lote y conservan compare-and-set.
- Los fallos financieros aislados devuelven estado parcial sanitizado; el historial y los avisos ordinarios continúan disponibles. La reejecución conserva la deduplicación y no convierte errores en éxito.
- El propietario renovó R1/R2. MCP confirmó `releaseMatches=true`, `renewalRequired=false` y `businessWritesEnabled=true`.
- La PR #87 corrigió GHSA-mc5p-3gj7-h877 solo en `package-lock.json`, resolviendo `es-toolkit` 1.50.0 a 1.54.0; Recharts 3.8.0 no cambió. CI #143 y CI posterior al merge #144 pasaron las 20 comprobaciones cada una, sin omisiones. Merge: `7721244eee05b08e52bce6ef64d0f7662dfb5c65`.
- La PR #86 sincronizó seis archivos de funcionalidad y pruebas. CI #145 encontró un fixture sintético sin `frequency`; el fixture se completó sin reducir aserciones. CI #146 y CI posterior al merge #147 pasaron 20/20, sin omisiones. Merge: `21220a65eb22129506db724e78cc2900c58abda4`.
- La revisión estática del código y build de v115 no encontró imports de `es-toolkit/compat` ni la ruta vulnerable de plantillas. El lockfile corregido no forma parte del artefacto v115 y no hubo nuevo build, versión ni deployment de Sites.
- #83 quedó cerrado tras la aceptación. #82 continúa cerrado; #51, #54, #68 y #73 permanecen abiertos.

# Cierre técnico y sincronización v114 · 2026-12-22

- v114 quedó guardada y publicada desde la fuente privada de Sites. D1/manifiesto continúa en v32; no hubo DDL ni cambios en registros de negocio.
- El health posterior confirmó que el release coincide y el MCP está disponible. Las escrituras de negocio permanecen cerradas hasta que el propietario renueve R1/R2 mediante WebAuthn para este release.
- La PR [#84](https://github.com/JorgeTonos28/Vida_en_orden/pull/84) sincronizó siete archivos de código y pruebas y se fusionó como `112af43b4f9394d6bb2abb6217dd56161fd0e13b`. CI de PR #138 y CI posterior al merge #139 finalizaron satisfactoriamente, incluida la suite MCP y las verificaciones de esquema, build, Sites, upgrade y patrones comunes de credenciales.
- Cinco recargas calientes en el navegador remoto tardaron una mediana de 1.766 s, frente a 2.371 s de la línea base (n=5 en cada muestra). Esta medición cubre la pantalla principal visible; no representa arranque frío de PWA ni comprobación/desbloqueo WebAuthn en el dispositivo del propietario.
- El centro de avisos cargó en el navegador remoto sin un 503 visible. Un fixture sintético de 120 avisos cubre conteo y paginación; la comprobación manual de historial paginado en el dispositivo del propietario sigue pendiente.
- La PR no contiene metadatos privados, credenciales, archivos `.openai` ni migraciones. #82 y #83 siguen abiertos hasta completar la comprobación funcional del propietario; #51 y #54 mantienen sus pendientes de infraestructura y seguridad.

# Historial: cierre técnico y sincronización v113 · 2026-12-21

- La versión v113 ya activa conserva D1/manifiesto v32; esta sincronización no ejecutó DDL, no registró movimientos y no creó otro deployment.
- La PR [#80](https://github.com/JorgeTonos28/Vida_en_Orden/pull/80) sincronizó la corrección de atribución semántica. El merge quedó en `4cd9ed6cb07dc9bba50848f36cf82b27437b6bba`.
- La CI de la PR (#133) y la posterior al merge (#134) pasaron 23/23 etapas, incluida la suite MCP, sin omisiones.
- La factura real de siete distribuciones no se usó en pruebas y su aceptación funcional sigue pendiente del propietario. #56 permanece abierto.

# Correctiva de distribuciones MCP v113 — atribución semántica · 2026-12-21

- La identidad de una distribución incluye partida, concepto, tarea, proyecto y detalle normalizado; cambiar el ID o el orden no hace que una atribución duplicada sea distinta.
- Se permiten repeticiones de partida y concepto cuando cambia la atribución por tarea, proyecto o detalle. La validación compartida se aplica tanto al escribir como al validar referencias; las ediciones duplicadas se rechazan atómicamente.
- Las pruebas sintéticas cubren una factura de siete líneas, cinco tareas, estabilidad de IDs/orden, rechazo de duplicados y una sola cabecera contable. No se crea un movimiento durante la preparación.
- Sin cambios de esquema ni escrituras financieras productivas. La aceptación de la factura real sigue pendiente del propietario.

# Cierre técnico de publicación v111 · 2026-12-21

- El deployment vigente conserva la fuente privada `c33d89c7e052145b6bbff5349202f462a8e51872`, su artefacto verificado y D1 v32; el pin MCP quedó alineado.
- Tras la renovación WebAuthn, el health confirmó `releaseMatches=true`, `productionExecutionReady=true` y `businessWritesEnabled=true`. No se ejecutó DDL ni se modificaron datos productivos.
- La sincronización Sites-first se fusionó por PR #78 en `d7100069bd8852d1edc7ec9a6c67fdf9f0205746`; CI posterior al merge #130 pasó 23/23.
- La excepción de la factura real con siete distribuciones permanece sin identificar y pendiente de validación funcional del propietario.

# Correctiva MCP v111 — límites de parámetros D1 · 2026-12-21

- Evita que el historial de gastos, distribuciones o tareas haga crecer los binds de consultas de cobertura y lectura financiera; conserva el débito único por movimiento distribuido.
- Añade regresiones sintéticas para 99, 100, 101 y 350 gastos; distribución de siete líneas y cinco tareas; paginación con 120 movimientos distribuidos; jerarquías y aislamiento.
- No cambia reglas financieras ni esquema. D1 continúa en v32; no hubo DDL ni operaciones financieras productivas de prueba.
- La excepción del intento productivo con la factura real de siete distribuciones sigue sin identificarse y no se declara resuelta.
# Corrección del instalador y exportación lógica de solo lectura · 2026-12-20

- El inspector v32 reutiliza una lectura de columnas por tabla y limita la concurrencia para no repetir 193 `PRAGMA table_info` seriales al revisar D1 v31.
- `/api/backup` ya no inicializa espacios y valida privacidad sin actualizar marcas de dispositivo/sesión. La UI del instalador muestra error recuperable y permite reintentar después de un timeout.
- Pruebas sintéticas confirman un plan v31→v32 compatible con una sola tabla pendiente, ausencia de escrituras en el modo de validación y preservación de la actividad de sesión en las rutas normales.
- La compuerta de Site existente contempla la transición ya desplegada v31→v32 solo si el pin anterior corresponde al baseline instalado, el plan pendiente coincide exactamente y MCP confirma escrituras cerradas.
- El cambio no se ha publicado; no se ha generado el respaldo lógico productivo y no se ejecutó DDL ni se modificaron datos reales.

# Corrección de espacios en previsiones de tareas · 2026-12-17

- Se corrigió el motor de propuestas para que la acción de asignar espacio pueda consultar los vínculos de presupuesto de una tarea y recalcular su estado de revisión.
- Se añadió una regresión sintética que confirma que una previsión se asigna al espacio destino y que la revisión vinculada se limpia cuando presupuesto y tarea quedan alineados.
- La inspección productiva fue de solo lectura: las obligaciones, metas y presupuestos ya tenían espacios; las previsiones personales siguen pendientes de asignación mediante propuestas oficiales. No se aplicó DDL ni se modificaron movimientos financieros.

# Auditoría UX de Compras · 2026-12-10

- “Productos y opciones” ahora permite consultar y editar el catálogo completo por categoría, con variantes, presentaciones, alias, etiquetas, preferencias e historial asociado.
- La sección de precios expone el historial completo y captura observaciones manuales por presentación, establecimiento y sucursal. Diferencia registros confirmados vigentes de históricos y no calcula comparaciones por medida si falta tamaño o unidad.
- Listas y carritos muestran estimaciones conocidas, impuestos/total cuando se pueden determinar y faltantes explícitos. El carrito contrasta totales reales con precios vigentes usando cantidades adquiridas; no altera Finanzas.
- El historial de factura muestra todos los renglones y conciliaciones por productos, importes y movimientos existentes. La conciliación financiera puede revisarse aparte si hay fecha, total y un gasto exacto; el propietario lo elige manualmente y el servidor vuelve a validar la fecha, moneda, cuenta del propietario y duplicados. No se crea otro gasto.
- Reconciliar una factura ya no duplica una observación de precio confirmada con los mismos datos. El flujo de staging acepta únicamente la consulta condicional específica y acotada.
- No se añadieron cambios de esquema ni se escribieron movimientos financieros. La revisión del Site mostró el catálogo existente, las 27 observaciones y los 38 renglones de factura; los datos incompletos de cantidad o importe siguen visibles como pendientes.

## Publicado y verificado · 2 de diciembre de 2026

### Escenario conservador de ingresos · Issue #38 · 2026-12-01

- Se agregó la certeza del ingreso (confiable, incierto o por clasificar) a obligaciones, con `NULL` para registros existentes y propagación explícita a recurrencias.
- Resumen e Informes comparten el selector de proyección completa/conservadora. Se excluye solo la porción pendiente incierta; el selector se comparte entre ambas vistas y persiste por navegador.
- La proyección conserva cobros confirmados, gastos, fechas, presupuestos y reservas; no modifica saldos ni registros.
- Migración aditiva `0016_income_reliability.sql`, pruebas del cálculo/acciones/instalador y guía de rollback añadidas. PR #49 está fusionado con CI aprobado. El Site v71 ya contiene la funcionalidad; el manifiesto productivo v16 está listo y compatible. No se ejecutó la migración en este cierre.

## No publicado

### Cierre variable y edición de pagos vinculados · 2026-11-30

- La edición de movimientos vinculados respeta la modalidad de la obligación: las variables admiten actualizar el método de pago cuando su cierre real supera el esperado; las fijas conservan la validación del tope esperado.
- Se añaden regresiones sintéticas para transferencia al mismo banco en una obligación variable con cierre excedente y para conservar el rechazo en modalidad fija.
- Sin cambios de esquema, migraciones ni datos productivos.

### Empaquetado compatible para Sites existente · 2026-11-30

- El modo predeterminado `native` sigue copiando intactas las migraciones canónicas para un Site nuevo.
- El modo `existing-site-code-only` omite `.openai/drizzle` en el build y prepara el TAR final desde un proyecto temporal sin `drizzle/`. Esto evita que el empaquetador genérico de Sites vuelva a añadir la carpeta fuente.
- Se añaden regresiones para instalación nativa, actualización existente, contenido del TAR final, archivos canónicos inalterados y esquema/ledger sintético preservado.
- No se modifican D1, migraciones canónicas, datos de negocio ni compuertas productivas. Se conserva el riesgo residual aceptado del respaldo lógico existente sin añadir un requisito de export integral.

### Preparación de release productivo fail-closed · 2026-11-30

- El runtime requiere ambas compuertas privadas exactamente en `true` y que el SHA esperado de release coincida con el commit SHA estampado en el Worker durante el build. La rama pública conserva defaults `false / false / null`.
- No se añaden topes artificiales por número de acciones ni una caducidad adicional. R1/R2 mantienen cinco días y R3 su aprobación WebAuthn exacta.
- El umbral provisional de RD$50,000 es por propuesta y no se acumula entre propuestas; la exposición acumulada queda documentada como riesgo aceptado temporalmente.
- El propietario aceptó el riesgo residual del respaldo lógico disponible para esta etapa; no se requiere nueva investigación de exportación integral para esta corrección.

### Autorización proporcional al riesgo integrada · 2026-11-29

- Esta rama añade permiso WebAuthn temporal R1/R2 con vencimiento absoluto de cinco días, revocación, alcance de propietario/instalación/origen/release/catálogo y comprobación en el lote de ejecución.
- R3 se calcula en servidor según acción, delta, alcance, importe e impacto de liquidez; conserva WebAuthn individual y ventana fija de 60 segundos desde `approved_at`.
- La captura de propuestas expone campos recibidos, referencias verificadas e inferencias declaradas; los campos obligatorios faltantes y las inferencias que no coinciden bloquean la preparación.
- Migración aditiva `0015_married_butterfly.sql` agrega tablas de desafío/autorización. No se ejecuta como parte de esta preparación de release.
- Pruebas focalizadas cubren vencimiento, revocación, bindings, clasificación de riesgo, captura ambigua y denegación de R3 sin firma específica.

### Instalador portable MCP para ChatGPT Sites · 2026-11-29

- PR #25 está integrado en `main`; el `main` actual incluye también PR #26 y CI posterior aprobado. La ruta administrativa owner-only `/admin/mcp-schema` inspecciona y añade el manifiesto fijo desde el binding D1, sin depender del ledger ni recibir SQL arbitrario.
- Manifiesto versionado derivado de migraciones 0008–0014; comparación de definiciones/columnas, huella del esquema y del manifiesto, CSRF/origen y reintento idempotente.
- DDL por lote D1, verificación posterior y marca/auditoría MCP; no toca registros de negocio, historial de migraciones ni compuertas de ejecución.
- Siete regresiones focalizadas del instalador y 199 pruebas MCP pasaron antes de su integración; el CI de PR #25 aprobó. No hay instalación productiva verificada por esta evidencia.

- PR #23 integró la autorización R3 por propuesta y PR #26 la autorización temporal R1/R2. El PR actual prepara un SHA de build verificable y compuertas privadas estrictas; no modifica Sites/D1 ni activa negocio.

# Historial de cambios

## Historial de agenda por fecha local · 2026-11-29

- El historial de tareas convierte timestamps UTC al día calendario de America/Santo_Domingo al filtrar y devolver actividades, incluido el cruce de medianoche UTC.
- La CI del PR #21 pasó; la ejecución del merge detectó la discrepancia en una prueba MCP de agenda. Este cambio agrega una regresión sintética de esa frontera y corrige el filtro.
- No se agregan migraciones ni se habilitan escrituras de negocio. El CI completo de PR #22 debe pasar antes de integrar.

## Paridad del Site y lecturas MCP · 2026-11-28

- Integradas las funciones recientes de tareas, finanzas, obligaciones, calendario, transferencias e interfaces móviles junto con sus servicios de dominio; UI y MCP comparten reglas financieras y de fechas.
- Extendidas las 31 lecturas para obligaciones fijas/variables y detenidas, pagos, presupuesto e ingresos comparables, jerarquía/agenda, transferencias y bitácora por dominio. Sin herramienta nueva para cambios solo visuales.
- Añadidas `finance.obligation.stop` y `finance.obligation.reactivate`; decisiones de faltante variable y finalización de tarea madre quedan explícitas. Las escrituras de negocio siguen deshabilitadas.
- Añadida migración aditiva 0013 y planificador seco para mapear migraciones de GitHub después de un ledger nativo verificado; sin reescribir 0008–0012 ni editar ledger. El ensayo sintético reproduce la colisión Site/GitHub 0010 y rollback/reintento.
- La revisión independiente del PR #21 detectó que reactivar descartaba los campos editados y podía ignorar una fecha ante un vencimiento pendiente. La corrección reutiliza las mismas reglas de actualización de dominio dentro de la transacción; una fecha incompatible ahora se rechaza claramente sin modificar registros.
- El contrato de reactivación ahora admite los campos editables de obligación y las propuestas conservan los valores aprobados; el vencimiento sigue siendo obligatorio. Dos regresiones cubren persistencia completa y conflicto de fecha sin efectos.
- Al cierre del 28 de noviembre, el PR #21 seguía pendiente de revisión. No se publicó ni migró la base productiva; ledger y respaldo D1 nativos de Sites seguían pendientes. Ver `docs/SITE_MCP_INTEGRATION.md`.
- Verificación focal local: 16/16 pruebas financieras MCP; TypeScript aprobado; lint sin errores (cuatro avisos de componentes heredados) y auditoría pública sin hallazgos. El CI final de esta revisión se ejecuta en el PR.


## Revisión de autorización obligatoria en el motor · 2026-11-25

- commit exige autorizador y valida su resultado completo/vigente, release y huella antes de toda ejecución nueva; ausencia, excepción o datos inválidos deniegan writes_disabled sin efectos. El lote SQL no acepta un deadline nulo y audita la autorización atómicamente.
- Regresiones directas y MCP, comparación de todas las tablas ante denegación, permiso firmado más aprobación independiente, tarea/gasto ficticios y recuperación idempotente de recibos tras cierre. Fixtures legítimos usan la política criptográfica real y reloj vigente; no hay bypass de tests.
- Main0162720 incorpora #17; cadena pendiente #18 → #19, con nueva revisión/CI requeridos. Procedimiento mínimo de QA alojada documentado sin habilitar cierres, crear Sites, instalar permisos ni desplegar. Actualización personal mantiene su gate administrativo de respaldo/ledger.

## Ensayo nativo local de actualización y recuperación · 2026-11-25

- Nuevo verify:upgrade en CI/AGENTS: export/restore con Wrangler LOCAL en dos D1 ficticias, ledger 8→13 con solo cinco pendientes y repetición sin cambios, todas las filas/vistas preservadas, 48 tablas/54 triggers/índice0012. Incluye historia de 2.100 movimientos y 5.000 eventos de auditoría; sin purga para sortear límites.
- D1 foreign_key_check y comprobación SQLite del SQL exportado; documentada denegación nativa de integrity_check. No se certifican integridad física ni backup/ledger de Sites.
- Regresión nativa de fallo tras CREATE INDEX de 0012 en un fixture temporal: revierte DDL/ledger, preserva filas/vistas y permite reintentar solo la pendiente. Migraciones compartidas intactas. Reconsulta nativa de QA confirma owner exclusivo, versión 1 y 18 tablas de negocio vacías.
- Runbook de fase2, rollback conservador y solicitud administrativa de soporte preparados. Sin SQL nuevo, despliegue, cambio de instalación, envío a soporte o activación. Actualización productiva pendiente de respaldo recuperable/ledger/ensayo soportados y autorización.

## Control QA preparado, sin activación · 2026-11-25

- Permiso administrativo WebAuthn temporal ligado a Site, origen, instalación, propietario, release y catálogo. Ceremonia humana separada que solo devuelve el artefacto; no instala permisos ni abre negocio. Cierres públicos false/null preservados, vencimiento SQL y huella de autorización auditados atómicamente.
- 43 operaciones y 55 ejecuciones por motor SQLite/D1 con datos y firmas sintéticos, comprobación del delta completo, lectura posterior e idempotencia. Corregida entityId de task.duplicate para referencias a su copia. Regresión de límite de 2 MiB sin truncar datos.
- 182 pruebas locales aprobadas; sin nuevas migraciones ni despliegue. Análisis de riesgos, matriz por operación y continuidad actualizados. Activación, firma humana propia y ejecución alojada siguen bloqueadas por revisión/autorización independientes.

## Diagnóstico tipado de referencias · 2026-11-25

- Los servicios de dominio identifican referencias ausentes/no disponibles mediante DomainReferenceError, conservando mensajes UI. Propuestas devuelven reference_not_found/404 uniforme sin revelar existencia ajena. No se reclasifican errores de infraestructura por texto.
- Tres regresiones nuevas: revisión tras aprobación criptográfica conservando head/huella/evidencia/autorización, referencias entre módulos y errores desconocidos.169 pruebas locales; Worker exige el error tipado y conserva APPROVED.
- Sin SQL nuevo, cambios contables, habilitación ni despliegue. Seguimiento de entregas y bloqueos: docs/DELIVERY_READINESS.md.

## Issue #15: QA nueva privada hasta 0012 · 2026-11-25

- Validado main d193562/CI y clon nuevo:166 pruebas/suite completa aprobadas. Proyección freshInstallationOnly auditada,13 SQL/48 tablas/54 triggers/índice0012, sin copiar datos ni configuración de otras instalaciones.
- Propietario autorizó crear/publicar/configurar únicamente QA nueva. Versión1/entorno 1 owner-only, plugin nuevo/44 herramientas/31 lecturas, health y preparación/revisión/cancelación/idempotencia aprobados alojados. Cero negocio/staging/ejecuciones; commit writes_disabled. Sin credencial WebAuthn transferida ni firma nueva.
- Worker local ampliado con regresiones de revisión fallida/conservación de aprobación, cancelación obsoleta, reload HTTP e idempotencia original. Guías/aceptación/continuidad corregidas, sin cambios funcionales de aplicación ni SQL; aclarada etiqueta horaria documental del informe anterior sin cambiar registros.
- Pendientes: recarga/reconexión visual, cuotas/carga, diagnóstico de referencia inexistente genérico y canal humano propio antes de activación futura. Issue #13 sigue abierta; no se modificaron instalaciones existentes ni se habilitó negocio MCP. Ver docs/ISSUE15_QA_ACCEPTANCE_REPORT.md.

## Issue #13: recuperación y ensayo aislado de0012 · 2026-11-24

- Main767f71f contiene #4–#12 con aprobación/CI.31 lecturas del desarrollo verificadas otra vez, identidad exclusiva y ejecución MCP denegada; no se modificó ningún Site ni la instalación personal.
- Copia lógica propia de48 tablas/18filas cifrada fuera de Git, dos pasadas iguales/descifrado verificado. Restauración local con54 triggers, identidad/evidencia/firma archivada conservadas;0012 crea índice sin cambiar filas. No sustituye snapshot nativo/ledger/copia separada ni prueba cuotas del host.
- Arnés solo SQLite en memoria, cuatro regresiones ficticias y test:recovery obligatorio en CI/AGENTS.166 pruebas, suite completa aprobada; documentación de aceptación, continuidad y rollback actualizada.
- Actualización de desarrollo bloqueada por respaldo nativo/ledger y pendiente de autorización administrativa. Negocio MCP cerrado y exposición histórica sin resolver. Detalles y resultados: docs/ISSUE13_ACCEPTANCE_REPORT.md.

## Auditoría PR #12: revisión atómica y crecimiento de auditoría · 2026-11-24

- revise prepara sin revocar la vigente; publica nueva revisión, invalidación, autorización/desafíos, auditoría y head en un batch CAS. Fallos de preparación/publicación conservan la anterior; carreras no sobrescriben commit/cancel/approve/otra revisión. Evidencia histórica preservada; limpieza fallida conserva lease sin ocultar éxito/error.
- audit_log histórico deja de contarse/copiarse al snapshot. Solo un marcador de contexto por owner, con índice cubriente nuevo 0012; eventos nuevos siguen firmados/append-only. No se borra historial ni se recorta estado financiero. Las otras 17 tablas mantienen límite fuente 2.000; escalabilidad completa sigue pendiente.
- 16 regresiones nuevas y D1/workerd ampliado; 162 pruebas locales aprobadas. ORM/snapshot/journal actualizados sin editar SQL 0000–0011. Health aclara el alcance del presupuesto; lecturas MCP originales y ejecución deshabilitada se conservan.
- Corrección propuesta en la misma rama/PR, sin despliegue ni merge. Conformidad de auditoría pendiente. Ver PR12_AUDIT_FOLLOWUP para migración, rollback, pruebas y límites; no se declara paridad lista para producción.

## Firma humana real verificada · 2026-11-24

- El propietario firmó personalmente una propuesta ficticia vigente mediante su autenticador. MCP mostró APPROVED para la misma revisión/huella; D1 conserva aprobación/evidencia WebAuthn ligadas a owner, clave fijada, origen y desafío. Nonce consumido y firma dentro del TTL.
- Commit de la propuesta aprobada devolvió writes_disabled. Verificación posterior: cero tarea/workspace/ejecuciones, revisión de negocio 0 y referencias vacías. La primera propuesta había expirado sin firma; no se extendió ni reutilizó su TTL.
- UAT de aprobación y compuerta actualizados como aprobados. Solo documentación/trazabilidad; no se modifica código, SQL, política global ni habilita negocio. Evidencia/identificadores permanecen privados. Revisión/integración, habilitación posterior y aceptación de ejecución futura siguen pendientes; fase 7 no se declara completa.

## Registro humano y conexión del MCP de desarrollo · 2026-11-24

- El propietario completó el registro del autenticador tras la corrección 5359d43. Se comprobó nonce consumido/propietario y metadata_version=1. Solo su clave pública se fijó en una variable secreta del Site de desarrollo; redespliegue satisfactorio de la misma versión 2 con entorno 2, sin código/SQL nuevos.
- Plugin autenticado conectado:44 herramientas; perfil coincide con el registro, salud confirma esquema/metadatos y 54 triggers. Las 31 lecturas retornan22 respuestas válidas y 9 not_found esperados, sin fallos ni entidades creadas. Reporte vacío consistente, texto no confiable sin aprobación/efectos y preparación idempotente verificados.
- La primera propuesta ficticia caducó sin firma; requiere un enlace vigente y firma personal. Registrar una credencial no aprueba propuestas. Negocio MCP permanece deshabilitado; no se cambian instalaciones personales ni se publica la credencial/ownerId. Ver DEVELOPMENT_PROGRESS y USER_ACCEPTANCE_TESTS.

## Registro inicial del autenticador · 2026-11-24

- El candidato de esquema del PR #12 se publicó en un Site privado nuevo: deployment satisfactorio, MCP provisionado y 48 tablas observadas. No se modificó una instalación personal.
- El propietario reportó «Falta migrar la base MCP» al registrar su autenticador antes de preparar una propuesta. Se reprodujo el 503 sobre la proyección nueva y se añadió una regresión HTTP antes de corregirlo.
- El POST de registro autenticado/CSRF válido usa ahora la misma comprobación de esquema y bootstrap atómico que prepare. GET, solicitudes denegadas y lecturas no inicializan. Esquema incompleto, versión futura y fallo de batch se deniegan sin efectos. El candidato no fija confianza ni habilita negocio.
- Ambas integraciones Worker prueban el orden real de instalación: registrar primero, preparar después. Código 5359d43: 146 aprobadas, TypeScript/lint/schema/build, auditorías sin hallazgos, D1 independiente y ambos Workers con 27 QA cada uno; CI y clon GitHub aprobados. Publicado en versión 2 del mismo Site privado, sin cambios de SQL. Reintento humano pendiente; no se deduce aceptación del deployment.

## Compatibilidad Sites: proyección y bootstrap · 2026-11-24

- Se conserva el SQL original 0000–0010 y se añade 0011, una columna de versión de metadatos. La exportación de un commit limpio genera un candidato Sites de solo esquema con hashes y sin Git/identidad ajenos; 0000–0007 permanecen idénticos.
- La primera preparación autenticada inicializa metadatos en batch atómico, conserva negocio/revisión/recibos y registra una única transición. Lecturas/salud no inicializan; payloads anteriores y metadatos futuros fallan cerrados.
- Las guardas de aprobación/commit verifican la versión. No se habilita negocio ni existe bootstrap SQL elegible por el modelo.
- 143 pruebas, schema/build/D1 y dos integraciones Worker (cadena completa y proyección Sites) aprobados en a05433d; 27 comprobaciones API/UI en cada modo. Ese candidato se publicó después; la aceptación humana continúa pendiente y reveló la regresión de registro descrita arriba.

## Corrección de dependencias y gate de publicación · 2026-11-24

- Se resuelven 33 entradas de auditoría (dos críticas) del lockfile basal: React/RSC, Next, Vinext/Vite, Cloudflare y transitivas compatibles. Auditoría actual: cero vulnerabilidades, sin force ni degradación de Drizzle. Ver DEPENDENCY_SECURITY.md.
- Migración real a Zod 4 con records explícitos y dispatcher tipado; conformance compara códigos/campos de validación. CI incorpora audit:dependencies.
- verify:hosting identifica 21 instrucciones de metadatos fuera del flujo de migración de esquema documentado de Sites y bloquea publicación. Se conserva SQL/triggers y se prepara consulta administrativa; no se afirma un rechazo del backend no observado.
- 138 pruebas locales aprobadas, instalación/build/ORM/D1/Worker y 27 comprobaciones API/UI aprobados. No se modifica ninguna instalación personal ni se habilita ejecución de negocio.

## Fase 7: integración reproducible y cierre técnico · 2026-11-24

- Verificación del Worker compilado por HTTPS loopback con D1 nueva, las 31 lecturas, WebAuthn sintético, CSRF, anti-framing, inscripción sin confianza y ejecución cerrada; 27 comprobaciones de la interfaz.
- Pruebas de D1/workerd con rollback forzado, equivalencia ORM/SQL/defaults y upgrade 0009→0010. verify:schema exige que Drizzle no genere cambios.
- Se corrigen recálculo de padres al mover subtareas, rechazo de ciclos anteriores y fechas de completado cerca de medianoche, con regresiones. Las denegaciones consumen cuerpos pequeños de forma acotada para conservar conexiones del Worker.
- Corrección de codificación en snapshots nuevos 0008–0010, sin cambiar/aplicar SQL destructivo. QA rechaza destinos remotos y redirects.
- Guías de actualización/rollback, aceptación y continuidad. No se habilitan escrituras, fusionan PR ni modifican instalaciones personales; aceptación humana real y exposición histórica siguen pendientes.

## Fase 6: límites, evidencia y recuperación · 2026-11-24

- JSON acotado por stream, UTF-8, profundidad, nodos y claves; fechas reales y búsquedas literales de 200 caracteres sin LIKE largo.
- Contexto de adjuntos texto/CSV/JSON sin fetch/OCR/ejecución y reporte interno de integridad sin conciliación bancaria externa.
- Evidencia WebAuthn durable, revocación antes del commit, idempotencia de preparación, expected_revision, leases y métricas sin contenido. Migración 0010 invalida planes antiguos y elimina solo staging previo.
- Efectos por acción e impacto financiero antes/después en la huella y revisión humana, con alertas de negativos/duplicados/futuros. Parches conservan campos omitidos.
- Catálogo predeterminado 31; opt-in completo 44. Escrituras reales siguen deshabilitadas.

## Fase 3B: transporte opcional y canal humano · 2026-11-24

- Diez herramientas de propuestas opt-in; el catálogo predeterminado sigue en 31 lecturas.
- Página de diff y aprobación owner-only con origen exacto, CSRF, versión mostrada y firma WebAuthn. El registro solo produce candidatos; no fija confianza automáticamente.
- Migración aditiva 0009 para desafíos de registro. Guía de configuración privada y aceptación humana.
- Fábrica y transporte mantienen ejecución MCP deshabilitada. Firmas sintéticas no equivalen a una prueba humana real.

## Fase 5: adaptadores financieros aislados · 2026-11-24

- 24 operaciones R2 con servicios existentes, centavos enteros, reservas, pagos, aportes y anulaciones, sin escritura real habilitada.
- Pruebas de concurrencia, idempotencia, redondeo, integridad contable y rollback completo ante fallas.
- Se corrige get_finance_report: netCashImpactMinor descuenta la comisión de transferencias propias, sin contar el principal como ingreso/gasto.
- Sin migración nueva, despliegue ni datos reales.

## Fase 4: adaptadores no financieros · 2026-11-24

- Catálogo cerrado de 19 acciones que usa los servicios compartidos y referencias locales entre operaciones.
- Validación de dependencias y devolución inequívoca de IDs, con pruebas de regresión.
- Reversión no financiera derivada de un recibo, con propuesta/aprobación nueva y sin cambios posteriores. Se conserva la auditoría.
- Sin migraciones nuevas, despliegues ni cambios de las 31 herramientas públicas.

## Fase 3: fundamento aislado · 2026-11-24

- Motor de propuestas inmutables con diff, SHA-256, caducidad, aislamiento, guardas de concurrencia, aprobación criptográfica y recibos idempotentes.
- Servicios existentes extraídos a contexto por request; preparación sobre staging particionado y commit atómico D1, sin duplicar cálculos financieros.
- Migración aditiva 0008 y registro Drizzle completado para 0006–0008. No se modifica ninguna instalación.
- Se inicia seguimiento continuo y guía de aceptación. El historial expuesto permanece como riesgo conocido; se suspende su sustitución.
- WebAuthn se comprueba con firmas sintéticas reales; falta prueba humana en plataforma. El catálogo público conserva sus 31 lecturas y la compuerta de negocio sigue cerrada.

## Auditoría histórica y preparación de fase 3 · 2026-11-24

- PR #3 integrado con revisión y CI satisfactorios; se distingue la fuente actual del historial todavía expuesto.
- Se retiran valores particulares del verificador y se añade auditoría genérica de fuente/objetos históricos, con regresiones y CI que no imprime valores sensibles.
- Se prepara un generador local de distribución sin antecesores, sin remotos y con comparación de árbol y hashes. No ejecuta reemplazos, publicaciones ni borrados remotos.
- Se documentan alcance, fork, diffs, cachés y procedimiento de Support, junto con el plan técnico de fase 3. No se implementan propuestas, aprobaciones, escrituras MCP ni migraciones nuevas.

## Instalación independiente: bootstrap vacío y validación integral · 2026-11-24

- Se retiran fixtures personales incrustados en tareas y la clasificación automática ligada a registros de origen. No se borran datos existentes ni se reescribe historia compartida.
- Se ejecutan las 31 herramientas MCP contra SQLite migrado, con datos ficticios y en vacío; se comprueban aislamiento, paginación, autorización y ausencia de escrituras.
- La auditoría de portabilidad rechaza el bootstrap heredado. QA V2 usa fechas relativas y comprueba que la primera escritura no carga tareas o proyectos ajenos.
- Sin migraciones nuevas ni cambios en los contratos MCP. Las fases 3 y posteriores permanecen pendientes.

Este es el changelog canónico del repositorio. `docs/CHANGELOG.md` se conserva como enlace documental para compatibilidad con la estructura transferida.

## Infraestructura de colaboración · 2026-11-24

- Se añadió la verificación reproducible de instalación independiente con D1 local temporal y migraciones `0000`–`0007`.
- Se documentó la separación entre repositorio público, Sites personales, datos, secretos, audiencia y despliegues.
- Se añadió la guía para un nuevo usuario de Codex y el procedimiento Sites↔GitHub.
- Se actualizó el flujo de ramas, pull requests, CI y revisión de la protección de `main`.
- No se cambió el Site personal, su audiencia, sus variables, su D1 ni su despliegue.

## Transferencia pública · 2026-11-24

- Se saneó el snapshot del Site de origen y se preparó para instalaciones independientes.
- Se añadió `AGENTS.md`, roadmap de siete fases, documentación de instalación, seguridad, despliegue, portabilidad y colaboración.
- Se añadió CI con pruebas MCP/financieras, TypeScript, lint, build y búsqueda de patrones de credenciales.
- No se incluyeron datos productivos, respaldos, secretos, identificadores privados ni historial Git interno.

## MCP Fase 2

- Catálogo de 31 herramientas de lectura con relaciones, filtros, reportes, auditoría, configuración y validación.
- Paginación acotada mediante cursores opacos y schemas cerrados.
- Escrituras MCP permanecen deshabilitadas.

## Nota de alcance

La mejora de infraestructura y portabilidad no completa ni adelanta la fase 3 del MCP.
# Publicación v116 — integridad presupuestaria y paridad MCP #68/#73 · 2026-12-23

- v116 quedó publicada; v115 se conserva para reversión. D1/manifiesto permanece en v32 sin DDL, migraciones ni cambios de registros productivos.
- UI y MCP comparten el resumen de cobertura de tareas. El gasto por encima del estimado no implica por sí solo insuficiencia; las asignaciones base solo se atribuyen mediante un vínculo explícito.
- La conciliación de cobertura existente conserva el total presupuestado y las porciones de otras tareas. Los errores de referencia se validan antes de escribir y las operaciones combinadas conservan atomicidad, idempotencia, auditoría y el flujo de propuestas/aprobaciones.
- Las consultas de ejecución agrupan por tarea y mes en SQL y mantienen acotados los bindings D1. Los contratos MCP identifican executionCoverageByMonth y allocationType; los filtros financieros validan el propietario y el alcance solicitado.
- El artefacto fue construido con es-toolkit 1.54.0 y Recharts 3.8.0; no hubo otras actualizaciones de dependencias. La suite de candidata incluyó 289/289 MCP y regresiones focales; la sincronización pública queda sujeta a la CI de PR.
- Un diagnóstico productivo de solo lectura detectó casos que necesitan revisión humana. No se cambiaron asignaciones ni otros registros financieros. #68/#73 permanecen abiertos para aceptación y conciliación selectiva.

# Cierre técnico de v115 y sincronización de #83 · 2026-12-22
