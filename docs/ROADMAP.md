# Roadmap de Vida en Orden

## Estado actual · 9 de diciembre de 2026

- Producción del Site original: v84; D1: v19.
- v83 incluye correcciones del respaldo lógico. v84 incluye el refinamiento de Compras de #60.
- #31, #58 y #60 están cerrados; el propietario confirmó el catálogo de 128 productos en 22 categorías y la prueba táctil real de #60.
- La sincronización Sites-first de código/documentación se prepara en el PR vinculado al issue #61. El merge no despliega el Site ni cambia D1.
- #51 y #54 siguen abiertos. La revisión del historial remoto de Git y la contención de seguridad son trabajos separados.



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
| 3 | Propuestas, autorización humana, expiración e idempotencia | Implementada. R1/R2 requieren WebAuthn temporal de cinco días; R3 exige aprobación exacta de 60 segundos. La matriz describe controles de código; no publica estados de grants activos. | Conservar identidad, release, catálogo, digest, nonce y revocación. No usar texto como aprobación. |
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
