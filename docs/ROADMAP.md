## Producción v111 y sincronización completada · 21 de diciembre de 2026

- v111 está activa desde la fuente privada `c33d89c7e052145b6bbff5349202f462a8e51872`; el artefacto y el deployment se verificaron sin cambios desde la candidata aprobada.
- D1 conserva v32. El pin se alineó mediante el deployment técnico autorizado y, tras renovar R1/R2 con WebAuthn, el health confirmó `releaseMatches=true`, `productionExecutionReady=true` y `businessWritesEnabled=true`. La autorización es temporal y se debe verificar antes de ejecutar futuras operaciones.
- La PR #78 está fusionada en `main` como `d7100069bd8852d1edc7ec9a6c67fdf9f0205746`; la CI posterior al merge #130 pasó 23/23 pasos, sin omisiones.
- Los servicios y pruebas de v111 comparan idénticos con la fuente privada; las notas operativas se actualizaron después para reflejar el estado vigente de las compuertas.
- No se aplicó DDL ni se modificaron datos financieros productivos. La factura real de siete distribuciones no se usó en pruebas y continúa pendiente de confirmación funcional del propietario.
- El respaldo lógico continúa limitado, la revocación SIWC previa no es verificable y el bloqueo preexistente de `verify:hosting` para instalaciones nuevas permanece documentado. El hallazgo separado de binds en eliminación por lotes de listas no se abordó en esta etapa.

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
