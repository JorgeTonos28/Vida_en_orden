# Roadmap de Vida en Orden

## Estado confirmado · 30 de noviembre de 2026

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
| 7 | Integración y aceptación | Código integrado y ejecutándose en el Site v63; 42 herramientas observadas, health listo y referencias válidas. CI local/candidato se completará en el PR de este sprint. | UAT individual de las 45 acciones, R3 productivo, dispositivos/modos de voz y límites del host no se infieren de CI. |

## Veredicto de cierre

La implementación actual puede declararse **lista con limitaciones aceptadas** cuando el PR de cierre tenga CI satisfactorio y revisión humana. La cobertura sintética de las 45 operaciones no sustituye pruebas productivas individuales; R3 no se prueba en datos reales sin una instrucción específica. La conciliación bancaria externa, OCR/binarios, rendimiento/cuotas no expuestos por Sites y compatibilidad de Voice quedan fuera de la aceptación automatizable actual.

## Referencias

- [Informe de aceptación MCP](MCP_FINAL_ACCEPTANCE_2026-11-30.md)
- [Estado reproducible](CURRENT_STATE.md)
- [Matriz de paridad](MCP_PARITY_MATRIX.md)
- [Matriz de aceptación por operación](OPERATION_ACCEPTANCE_MATRIX.md)
- [Pendientes](PENDIENTES.md)
- [Registro de reconciliación Sites/GitHub](SITES_FIRST_RECONCILIATION.md)
