# Issue #56 — Distribución de gastos en varios conceptos

## Estado de la candidata

Implementada y verificada en el checkout privado aislado, guardada por el helper oficial y reabierta para verificar el commit y sus archivos. Sites continúa en la versión 84 publicada; esta candidata no se ha publicado, migrado en D1 productiva ni sincronizado con GitHub. No se han modificado movimientos ni presupuestos reales.

El alcance de esta entrega cubre gastos confirmados. Los ingresos distribuidos quedan expresamente fuera hasta #53.

## Prepublicación — control para el Site existente

El control nuevo está separado de `verify:hosting`: la auditoría estricta de instalaciones nuevas no se relajó ni se editaron 0008/0010. Para Sites existentes, el gate `verify:hosting:existing-site-code-only` exige evidencia reciente de identidad/acceso owner-only, release anterior y deployment, binding y esquema D1, digest exacto del manifiesto instalado, manifiesto candidato, SHA fuente/Worker/TAR coincidentes, paquete saneado y contrato fijo del instalador. Solo permite el salto revisado v19→v21 de este issue o código sobre v21 ya instalado. Consulta `docs/EXISTING_SITE_CODE_ONLY_GATE.md`.

El 10 de diciembre, un escaneo del primer bundle encontró el ID privado del Site en un chunk generado por importaciones estáticas de `.openai/hosting.json`. La publicación se bloqueó antes de guardar versión. Las cuatro rutas Worker afectadas ahora resuelven `MCP_SITE_PROJECT_ID` desde el entorno privado de runtime, validan el formato y fallan cerrado si falta. La variable se configuró como secreta desde Sites. El registro privado de la publicación posterior de v87 consigna `finalArtifactGate: passed`, presencia y readback del secreto en revisión de entorno 30. El verificador ya exigía el campo booleano `siteProjectIdMatchesSite` en el commit `57ae99e` y está incluido en el SHA de fuente de v87 (`4b190658…`). Sin embargo, el registro conservado no identifica una herramienta/atestación que haya producido el valor verdadero; por tanto, la igualdad histórica no puede reconstruirse de forma independiente con la evidencia disponible hoy. La suite sintética prueba la lógica del gate, no la configuración productiva. No usar el antecedente como evidencia del gate actual.

El primer gate sobre el TAR definitivo encontró una diferencia solo en el formato de `dist/.openai/hosting.json`, porque el empaquetador oficial reserializa esa ficha mínima. El control se ajustó para comparar la identidad y los campos permitidos de ese objeto semánticamente, manteniendo igualdad byte a byte en los demás archivos. Una prueba positiva cubre la normalización y una negativa rechaza un `project_id` diferente; el gate/resolver pasa ahora 16/16. Se regenerará el artefacto desde el siguiente SHA privado antes de volver a ejecutar el gate.

El respaldo adjunto `vida-en-orden-respaldo-2026-12-09.json` (v2; exportado el 9 de diciembre a las 22:57:53 UTC; 1,051,820 bytes; SHA-256 `d9b6381e486457519bebde0a3b0791da4a171774b0d1b83421dcf6cb1b98ea58`) se parseó y verificó sin copiar sus registros al repositorio. La estructura completa, la cobertura, los conteos y las limitaciones constan en `docs/MCP_BACKUP_RECOVERY.md`: 40 colecciones, 2,049 IDs, 1,737 referencias y 1,158 importes menores seguros; sin truncamientos, duplicados ni referencias ausentes. La colección legacy `movements` está vacía y el respaldo no contiene colección `finance.distributions`, acorde con el esquema v19 previo a #56.

El archivo contiene filas de Compras y el restaurador oficial lo rechaza íntegramente antes de modificar datos porque no restaura Compras. Los ensayos de recuperación ejecutados usan SQLite y datos sintéticos; el respaldo no se describe como imagen ni recuperación integral de D1. Su cobertura es suficiente únicamente como respaldo lógico para 0020/0021, ya que esas migraciones agregan objetos/columnas y no alteran datos existentes; el rollback previsto es de código.

## Modelo y reglas financieras

- La cabecera de `finance_transactions` sigue siendo el movimiento bancario único, con su identidad, cuenta, fecha, método, importe principal, estado y vínculos existentes.
- `finance_transaction_distributions` contiene entre 2 y 50 líneas explícitas. Cada línea registra propietario, movimiento, partida/categoría, concepto existente, importe entero positivo en centavos, posición, detalle y vínculos opcionales a tarea/proyecto.
- Las líneas deben sumar exactamente `finance_transactions.amount_minor`, que es la base principal del gasto en el modelo actual. No se permite importe negativo, fracción de centavo, exceso, faltante ni una pareja partida–concepto no habilitada.
- En recargas, `recharge_tax_minor` queda fuera de la base distribuible y conserva la clasificación histórica de la cabecera. `fee_minor` tampoco se reparte como principal: se imputa a `fee_category_id` cuando existe y, en su ausencia, a la partida de la cabecera. El débito bancario continúa conciliando como principal + impuesto + comisión.
- Transferencias, ajustes, ingresos, gastos anulados, pagos ligados a ocurrencias de obligaciones y movimientos que consumen reservas de metas no admiten líneas distribuidas en esta fase. Los reembolsos/ajustes mantienen sus semánticas actuales; no se introducen líneas negativas para representarlos.
- Los movimientos históricos no se convierten ni reclasifican durante las migraciones. Sin líneas explícitas, la clasificación simple de cabecera sigue siendo la imputación efectiva.
- La cabecera mantiene su clasificación previa como contexto y trazabilidad. Para el principal de un gasto distribuido, solo las líneas son la fuente efectiva de presupuesto y reportes. Los impuestos conservan la imputación de cabecera; las comisiones conservan su partida explícita.
- Cada línea puede tener tarea/proyecto cuando la relación es válida. El gasto completo no se atribuye a cada vínculo. Obligaciones y metas permanecen bloqueadas hasta que exista un modelo capaz de conservar pagos parciales, reservas y trazabilidad sin duplicar importes.

## Esquema preparado

| Migración | Cambio aditivo |
|---|---|
| `0020_warm_praxagora.sql` | Crea las tablas de negocio y staging para líneas, índices y triggers de revisión de negocio. No inserta ni reclasifica datos históricos. |
| `0021_brave_iron_patriot.sql` | Añade `distribution_revision` a movimientos y staging para comparar versiones durante redistribuciones concurrentes. |

El manifiesto MCP se deriva de Drizzle y ahora tiene versión 21. Estas migraciones se aplicaron solo en pruebas locales aisladas; la D1 productiva no se modificó.

## Atomicidad, auditoría y consultas

- El servidor normaliza y valida todas las líneas, referencias y la suma antes de preparar una propuesta.
- La creación distribuida persiste una cabecera y sus líneas en una ejecución de propuesta. La redistribución compara `updated_at` y `distribution_revision`, actualiza el token y reemplaza líneas junto con el evento de auditoría en el mismo lote atómico.
- Un reintento con la misma clave de ejecución devuelve el recibo existente. Un conflicto de versión obliga a releer el movimiento y volver a revisar el reparto.
- Redistribuir no altera importe principal, saldo bancario, cuenta, fecha, impuesto, comisión ni identidad del movimiento. Anular conserva las líneas como historial y las excluye de los cálculos vigentes una sola vez.
- Los filtros por partida, concepto, tarea y proyecto consultan las líneas con `EXISTS`, por lo que la cabecera aparece una vez. El total bancario se separa del subtotal que coincide con un filtro.
- Presupuesto, disponibilidad, tareas/proyectos, informes y CSV usan la misma regla de imputación efectiva. La prueba de recarga confirma que el principal sigue líneas y el impuesto conserva la partida de cabecera.
- El respaldo lógico exporta y restaura líneas y revisión; valida referencias y aborta el lote financiero ante datos inválidos.

## Interfaz y Compras

- El formulario habitual sigue siendo el modo inicial. El reparto se activa con «Distribuir entre varios conceptos».
- Las líneas usan partidas y conceptos del catálogo real; al cambiar partida se filtran conceptos. En móvil se muestran en tarjetas verticales, con campos secundarios plegables, acción para asignar el restante a una línea elegida y estado matemático visible.
- Cambiar el importe no redistribuye importes automáticamente. Volver al modo simple pide confirmar el descarte y utiliza una línea seleccionada para conservar clasificación; no se eliminan borradores en silencio.
- Editar un reparto muestra el antes/después y el efecto por partidas. La vista de movimientos conserva una sola fila y permite desplegar las líneas.
- Compras puede preparar una propuesta editable solo cuando hay un pago de gasto conciliado inequívoco y los totales confirmados de factura concilian con la base. No infiere partidas a partir de categorías de productos, no altera impuestos/descuentos y no crea un segundo débito. Si no se cumplen esas condiciones, la factura queda para revisión manual.

## MCP y seguridad

- La lectura devuelve movimientos con líneas y acepta filtros por partidas/conceptos/tareas sin multiplicar cabeceras.
- `finance.transaction.create` recibe líneas para crear un gasto distribuido; `finance.transaction.redistribute` reemplaza atómicamente líneas de un gasto existente. Las propuestas muestran el efecto financiero y preservan el mecanismo existente de autorización R1/R2/R3, WebAuthn, catálogo, propietario, release y ejecución idempotente.
- No se añadió un endpoint alternativo de escritura. Las operaciones de negocio siguen pasando por el motor de propuestas aprobado.
- La migración productiva requiere respaldo revisado y autorización específica. El Site publicado continúa owner-only.

## Verificación sintética — 9 de diciembre de 2026

**Pruebas aisladas de esta fase:** MCP 267/267 (incluye 82 operaciones, 103 ejecuciones, WebAuthn sintético, D1/workerd local, distribuciones y denegaciones), finanzas 14/14, recuperación 10/10, gate de prepublicación 16/16, upgrade sintético 25 migraciones con preservación de 2,100 movimientos y 5,000 auditorías, rollback ante migración fallida, repetición idempotente y sin seeds de negocio; TypeScript, lint dirigido y `verify:schema` pasaron. El ensayo de upgrade reporta `d1IntegrityPragmaAvailable:false` en su backend exportado, y verifica integridad SQLite exportada, rollback y referencias por sus controles disponibles. Falta guardar la corrección final, compilar, empaquetar y pasar el gate con el SHA exacto.

`npm run lint` terminó sin errores y con cuatro advertencias `no-unused-vars` preexistentes en componentes ajenos a este cambio (`TransactionForm`, `BudgetForm`, `Goals` y `GoalForm`). La matriz sintética ejercita una sola cabecera para gastos simples/distribuidos, varias líneas por partida y concepto, centavos, suma exacta, referencias incompatibles, tareas/proyectos, impuestos y comisiones separados, filtros sin duplicar, concurrencia, idempotencia, auditoría, anulación, respaldo/restauración, propuesta MCP y conciliación inequívoca de facturas.

**Límites observados:** `npm run verify:hosting` detiene el análisis por instrucciones DML históricas en `0008_mcp_proposal_engine.sql` y `0010_mcp_hardening.sql`; no las introducen las migraciones de #56, que son aditivas y solo de esquema. El artefacto final debe volver a pasar el escaneo completo tras eliminar la importación estática que causó la exposición del ID. La auditoría pública ejecutada directamente en el checkout Sites falla de forma esperada al inspeccionar metadatos privados `.openai`; en una proyección pública sin ese estado pasó. La vista previa local de escritorio cargó con D1 sintética, pero el Worker del preview mostró un error de compatibilidad entre solicitudes y el botón de captura quedó deshabilitado, así que no se pudo completar interacción visual del formulario. El navegador gestionado no permitió cambiar a un viewport móvil; la verificación móvil visual sigue pendiente. No se cambió producción para sortear estas limitaciones.

## Riesgos, recuperación y publicación

- Riesgo principal: el código anterior no interpreta las nuevas líneas. Una reversión de código es sencilla solo antes de crear movimientos distribuidos. Después de crear líneas, se debe conservar un lector compatible con ellas o preparar una recuperación/transformación autorizada; no se debe volver a un lector que impute el principal solo a la cabecera.
- Antes de la migración productiva: verificar fecha, SHA-256, alcance, conteos, relaciones y truncamiento conforme a `docs/MCP_BACKUP_RECOVERY.md`; los ensayos de restauración automatizados usan datos sintéticos. Un JSON que incluya Compras se rechaza íntegro y no es recuperación completa ni respaldo de las colecciones Shopping.
- Orden de transición: guardar la candidata privada y aprobar el gate; publicar el Worker owner-only sin migraciones, conservando el pin anterior para que las escrituras MCP queden cerradas por mismatch; instalar el manifiesto aditivo desde `/admin/mcp-schema` con la autorización owner-only de la aplicación; verificar `ready=true`; cambiar el pin privado al SHA exacto; renovar WebAuthn para ese release; ejecutar health y comprobaciones de solo lectura. La validación visual/táctil de escritorio y móvil la completa el propietario tras la publicación. No crear movimientos reales de prueba.
- Rollback previo a líneas: revertir el Site al release anterior por el mecanismo oficial y dejar las columnas/tablas aditivas intactas. No borrar tablas, líneas, triggers ni columnas en el rollback.
- Rollback después de líneas: detener nuevas redistribuciones, conservar el release lector de líneas y reconciliar efectos por línea antes de cualquier cambio de código. No hacer DDL destructivo ni restaurar datos financieros a ciegas.
- Después de publicar: verificar que cada movimiento distribuido aparece una vez; conciliar saldo y total bancario; comparar totales filtrados y generales; confirmar una sola auditoría por operación; validar owner-only, estado MCP y nueva autorización ligada al release. La publicación, DDL y sincronización con GitHub son compuertas separadas.
