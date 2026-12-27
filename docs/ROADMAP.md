# Cierre v123

El propietario aceptó #95, #96, #97 y #98, además de la persistencia del espacio financiero. La conciliación histórica de fondos en tránsito permanece pendiente como operación de datos independiente. Véase [la evidencia de cierre](RELEASE_V123_SYNC.md).

# Roadmap de Vida en Orden

## v117 · aceptación de #68, #73 y #91

- Validar la cobertura por concepto y los indicadores compartidos entre UI y MCP. Revisar selectivamente las obligaciones históricas sin clasificación con autorización del propietario.
- Mantener la trazabilidad de pagos y las porciones reservadas para tareas. Cualquier reparación de datos requiere autorización independiente.

## v116 publicada: integridad presupuestaria y paridad MCP · 23 de diciembre de 2026

- #68/#73: el resumen de cobertura y ejecución usa reglas de dominio compartidas por UI y MCP; diferencias del estimado no se confunden con insuficiencia presupuestaria.
- Reprogramar conserva asignaciones e historial; conciliar cobertura existente no incrementa el presupuesto ni modifica porciones de otras tareas. El cierre de una tarea no libera fondos automáticamente.
- Las relaciones con tareas dependen de vínculos explícitos; filtros MCP validan propietario, espacio, cuenta y período. Los indicadores financieros mantienen sus definiciones y controles de privacidad.
- Las lecturas de historial agrupan en SQL y respetan los límites D1. D1 sigue en v32 sin migración.
- v116 está publicada con v115 disponible para reversión. El pin coincide; R1/R2 necesita renovación para este release. No se realizaron escrituras de prueba ni reparaciones históricas.
- PR #89 sincronizó la candidata; merge a234fdf1e5dced9445adc4c539b391ffa22d5eb2. CI #150 y CI posterior al merge #151 concluyeron satisfactoriamente, sin pasos omitidos. #68/#73 siguen abiertos para aceptación y revisión humana de casos históricos.

## Producción v115 y cierre de #83 · 22 de diciembre de 2026

- v115 permanece publicada con D1/manifiesto v32. La aceptación funcional del propietario y la renovación de R1/R2 están verificadas; MCP reportó release alineado y ejecución preparada.
- La corrección de avisos usa `json_each(?)` para limitar binds D1, procesa lecturas y persistencia presupuestaria en grupos acotados, y reporta fallos financieros parciales sin bloquear el historial ni los avisos ordinarios. #83 quedó cerrado después de la aceptación y las pruebas.
- La PR #87 corrigió el advisory GHSA-mc5p-3gj7-h877 en el lockfile de GitHub; `es-toolkit` quedó en 1.54.0 y Recharts continuó en 3.8.0. No se desplegó esa dependencia en Sites; v115 no cambió.
- Las PR #87 y #86 y sus CI posteriores al merge pasaron 20/20 comprobaciones sin omisiones. #82 permanece cerrado; #51, #54, #68 y #73 conservan sus pendientes separados.

## Producción v114 y sincronización Sites-first · 22 de diciembre de 2026

- La candidata quedó publicada como v114 con D1/manifiesto v32 sin cambios. No se ejecutaron migraciones ni se modificaron registros de negocio.
- PR #84 sincronizó únicamente siete archivos de código y pruebas desde Sites y se fusionó como `112af43b4f9394d6bb2abb6217dd56161fd0e13b`. Sus verificaciones y la ejecución posterior al merge (#138/#139) pasaron en su totalidad.
- La suite MCP pasó en CI; los resultados de rendimiento y de avisos están acotados en [CURRENT_STATE.md](CURRENT_STATE.md). La muestra remota de apertura no sustituye la medición de desbloqueo WebAuthn en el equipo del propietario.
- #82 y #83 siguen abiertos hasta comprobar en dispositivo identidad/desbloqueo y el historial/paginación reales. #51 y #54 conservan sus pendientes; #68 y #73 permanecen fuera del alcance de implementación de este ciclo.

## Historial: producción v113 y sincronización completada · 21 de diciembre de 2026

- v113 está activa con D1/manifiesto v32 y el pin MCP alineado. La sincronización no ejecutó DDL, no modificó datos financieros y no creó un deployment.
- La PR #80 está fusionada en `main` como `4cd9ed6cb07dc9bba50848f36cf82b27437b6bba`; las CI de la PR (#133) y de main (#134) aprobaron 23/23 pasos cada una.
- La validación de distribuciones permite atribuciones distintas con la misma partida/concepto y rechaza atribuciones semánticamente duplicadas. La factura de prueba es sintética.
- La aceptación funcional de la factura real sigue pendiente; #56 permanece abierto. #68 y #73 conservan requisitos más amplios; #54 sigue pendiente de contención de seguridad.
- La sincronización privada quedó registrada por el helper oficial y verificada por lectura remota. No se guardó una nueva versión de Sites; v113 continúa como la última publicada.

## Cierre técnico pendiente de esquema v32 — 20 de diciembre de 2026

- La v109 de #55/#71/#73 está publicada desde la fuente privada exacta. D1 continúa en v31 y el pin MCP sigue en v108; las escrituras de negocio permanecen cerradas.
- La inspección autenticada del esquema dio un plan compatible para crear únicamente `home_user_preferences`. El retraso de UI provenía de lecturas de columnas repetidas y seriales; el checkout de trabajo deduplica y limita su concurrencia, y la pantalla ofrece un error recuperable tras 30 segundos.
- La ruta de exportación v109 tenía dos escrituras incidentales (`ensureSeed` y marcas de sesión/dispositivo). Se prepara una corrección aislada de solo lectura. No se ha solicitado el respaldo productivo con la versión insegura ni se presenta como snapshot integral.
- La compuerta anterior no modelaba que v109 ya desplegó el manifiesto v32 mientras D1 sigue en v31 y el pin v108 mantiene las escrituras cerradas. Se añadió al verificador un caso estrecho que exige el baseline exacto, el plan pendiente completo y MCP cerrado; no autoriza DDL.
- Se requieren: publicar la corrección mínima para poder generar un respaldo lógico actual; validar su hash, cobertura, conteos, referencias y límites; presentar y recibir una autorización separada para el plan v32; aplicar solo la tabla autorizada; verificar el marcador/esquema; alinear el pin y renovar R1/R2. No se ejecutó DDL ni se alteraron datos reales.
- La lista de trabajos y decisiones por issue sigue en [ISSUES_55_71_73_ORGANIZATION_APPROVAL_FINANCIAL_MCP.md](ISSUES_55_71_73_ORGANIZATION_APPROVAL_FINANCIAL_MCP.md); el hallazgo del exportador se documenta en [ISSUE_76_BACKUP_EXPORT_READONLY.md](ISSUE_76_BACKUP_EXPORT_READONLY.md).

## Auditoría UX de Compras · 10 de diciembre de 2026

- Se continúa el issue abierto #31. La auditoría detectó que “Productos y opciones” filtraba solo productos sin categoría, el historial visual mostraba únicamente 12 observaciones y listas/carrito no exponían estimaciones por establecimiento y presentación.
- La candidata Sites-first añade gestor integral del catálogo, precios e historial manual, detalle de facturas, costos parciales de listas/carrito y selección manual de un gasto existente para conciliar una factura. La conciliación de productos, importes y Finanzas se mantiene separada.
- D1 productiva y sus datos financieros permanecieron intactos; el manifiesto instalado ya coincide con v21, por lo que la UI no necesita DDL. Publicación, autorización del nuevo release y sincronización con GitHub siguen como pasos separados.
- La validación sintética de interfaz cubre un historial de 27 precios y una factura de 38 líneas. La lectura MCP disponible no lista recibos persistidos, así que el caso real se verificará desde la UI tras publicar; no se declara UAT móvil completa.

## Estado verificado · 2 de diciembre de 2026

- PR #49 se fusionó en GitHub `main` como `24d878751dd411be820f3d50f4d1f05b72027cd0`; el CI de `main` pasó completo.
- El Site original continúa en v71. La funcionalidad de issue #38 está activa y fue comprobada en Resumen, Informes y el diagnóstico de esquema; no se publicó otra versión en este cierre.
- La fuente remota contiene los ajustes de compatibilidad de PR #49 y la documentación reconciliada. Las seis divergencias anteriores se revisaron sin descartar sus bitácoras. El corte vigente está en `CURRENT_STATE.md` y la reconciliación exacta en `SITES_FIRST_RECONCILIATION.md`.
- Los cambios documentales compartidos están en el PR #50, con CI aprobado y sin merge. La sincronización documental no despliega Sites; la ficha privada mantiene estados separados.

## Seguimiento histórico de cierre y procedimiento · 30 de noviembre de 2026

- PR #33 se fusionó como `bd1c2a4be997303051e3455664ea9db051e08546`; PR #34 avanzó `main` a `54a5989fadaf0ccfdee9fb732f95edb3e70fd373`. CI terminó correctamente en los HEAD revisados de ambos PR. La cobertura de 45 operaciones sigue siendo sintética donde no hubo aceptación alojada específica.
- La fuente interna vigente de Sites se reconcilió archivo por archivo: las correcciones compartidas y pruebas de #33/#34 están integradas; los cinco documentos Sites-first propios se preservaron y armonizaron con #34. La reconciliación no equivale a publicación.
- El Site permanece en la versión publicada anterior mientras se valida y guarda una candidata exacta. La nueva versión, SHA de build, artefacto, runtime y efecto sobre WebAuthn se registran de forma privada. No se ejecutan migraciones ni se modifican D1.
- Para publicar se requiere autorización independiente del propietario. Un release nuevo no hereda la autorización WebAuthn anterior; R1/R2 deben renovarse por el propietario después de comprobar el deployment, y R3 conserva su aprobación por propuesta. Nunca aplicar migraciones por tratarse de un update de código.

## Estado auditado antes de fusionar #33 · 30 de noviembre de 2026

El sprint de aceptación está en una rama final sobre GitHub `main` `9250746205718dceea9cbb39a078838725e291e2`. PR #32 está integrado; el Site original permanece en su versión publicada v63. No se publica ni se modifica producción desde esta rama. Las referencias operativas del Site permanecen en su manifiesto privado.

| Fase | Alcance | Estado actual | Pendiente verificable |
|---|---|---|---|
| 0 | Auditoría, amenazas, recuperación y límites | Implementada; respaldo lógico existente aceptado con exclusiones documentadas. | Conservar el respaldo privado y el riesgo residual; no equivale a snapshot integral de D1. |
| 1 | Identidad, acceso owner-only, servidor MCP y lecturas | Implementada y usada en el Site original; el propietario se reconoció y la herramienta de capacidades devolvió 42 herramientas. | Verificar de nuevo solo tras un cambio/publicación autorizados. |
| 1.1 | Transporte MCP moderno, límites y conformidad | Implementada y cubierta por regresiones de protocolo y Worker. | Mantener suite de conformidad en cada PR. |
| 2 | Lecturas, relaciones, finanzas, calendario, bitácora y paginación | Implementada; el conector autenticado validó referencias sin incidencias. | Las lecturas ampliadas siguen opt-in; no se anuncia conciliación bancaria externa. |
| 3 | Propuestas, autorización humana, expiración e idempotencia | Implementada. R1/R2 requieren WebAuthn temporal de cinco días; R3 exige aprobación exacta de 60 segundos. La observación del Site indicó autorización R1/R2 activa. | Conservar identidad, release, catálogo, digest, nonce y revocación. No usar texto como aprobación. |
| 4 | Acciones no financieras | 19 acciones cubiertas en la matriz sintética de SQLite y D1/workerd. Operaciones reales seleccionadas fueron confirmadas anteriormente por el propietario. | No afirmar aceptación productiva individual de todas las acciones. |
| 5 | Acciones financieras | 26 acciones cubiertas en la matriz sintética; cálculos en centavos, comisiones, reservas, obligaciones y auditoría se ejercitan en regresiones. | No probar acciones ficticias en D1 productiva; las acciones R3 requieren una operación real instruida por el propietario. |
| 6 | Lecturas ampliadas, adjuntos e integridad | Componentes implementados y probados. Solo acepta texto/CSV/JSON acotado; no descarga archivos ni hace OCR. Las dos herramientas ampliadas no están activas en el conector observado. | Medir cuotas/rendimiento del host si Sites expone métricas; el informe interno no concilia con bancos. |
| 7 | Integración y aceptación | Correcciones de cierre reconciliadas en la fuente actual de Sites; el Site publicado permanece en la versión previa. Las comprobaciones autenticadas previas observaron 42 herramientas, esquema listo y referencias válidas. CI de PR #33/#34 aprobado. | Despliegue y aceptación posterior a publicación pendientes de autorización; UAT individual de las 45 acciones, R3 productivo, dispositivos/modos de voz y límites del host no se infieren de CI. |

## Veredicto de cierre

El cierre de código puede declararse **listo con limitaciones aceptadas** tras PR #33/#34, CI satisfactorio, revisión y reconciliación en la fuente Sites. La operación del nuevo release requiere una publicación autorizada y la reautorización WebAuthn correspondiente; no se afirma que esa transición haya ocurrido hasta verificarla. La cobertura sintética de las 45 operaciones no sustituye pruebas productivas individuales; R3 no se prueba en datos reales sin una instrucción específica. La conciliación bancaria externa, OCR/binarios, rendimiento/cuotas no expuestos por Sites y compatibilidad de Voice quedan fuera de la aceptación automatizable actual.

## Referencias

- [Informe de aceptación MCP](MCP_FINAL_ACCEPTANCE_2026-11-30.md)
- [Estado reproducible](CURRENT_STATE.md)
- [Matriz de paridad](MCP_PARITY_MATRIX.md)
- [Matriz de aceptación por operación](OPERATION_ACCEPTANCE_MATRIX.md)
- [Pendientes](PENDIENTES.md)
- [Registro de reconciliación Sites/GitHub](SITES_FIRST_RECONCILIATION.md)
