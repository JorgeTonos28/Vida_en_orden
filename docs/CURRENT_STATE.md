### Issue #66 — listas rápidas y saneamiento de duplicados, v108

- v108 está publicada; la D1 continúa en esquema v31. El flujo rápido guarda lista y primer artículo de forma idempotente, el catálogo identifica producto/variante/presentación y MCP protege la eliminación de listas no elegibles mediante R3. La sincronización conserva además el ajuste de semver ya integrado por el PR #72.
- Tras revalidar las relaciones y obtener aprobación WebAuthn para el lote, se retiraron 21 listas vacías sin artículos, plantilla ni sesión. La lectura posterior encontró cuatro listas históricas con artículos, 108 renglones en total y cuatro sesiones completadas; permanecen intactas.
- No se ejecutaron migraciones ni se modificaron datos financieros. La única aceptación pendiente es la comprobación funcional cotidiana del propietario en móvil y escritorio.

 Estado actual del código compartible

## Correcciones financieras incluidas en el código v107 — 18 de diciembre de 2026

- **#68 — Presupuesto de tareas:** la cobertura se calcula por período, espacio, vínculo y gasto efectivo. Reprogramar dentro del mismo mes no invalida asignaciones todavía válidas. La desviación del estimado se mantiene separada de la insuficiencia presupuestaria. Los ajustes concilian asignaciones existentes mediante el servicio de dominio compartido por UI y MCP.
- **#69 — Obligaciones de pago único:** los pagos confirmados permanecen cubiertos en el mes histórico sin reactivar la obligación, crear reservas futuras ni generar movimientos adicionales. La cobertura y el estado de la obligación son conceptos separados.
- **#70 — Comisiones ACH:** la resolución considera origen, destino, excepción y tarifa predeterminada, conserva los ceros explícitos y guarda la instantánea aplicable a cada operación. Editar un importe no recalcula comisiones históricas.

## Invariantes

- Los gastos previstos de tareas que no se incorporan al presupuesto no reducen por sí solos el disponible.
- Las comisiones y movimientos confirmados conservan su historial; los cambios de código no recalculan movimientos productivos.
- UI y MCP usan los mismos servicios de dominio. Las propuestas financieras siguen requiriendo las aprobaciones WebAuthn correspondientes.
- Las correcciones de #68–#70 no requieren cambios del esquema de datos.

Las verificaciones de esta versión se realizaron con pruebas sintéticas y bases locales aisladas. Los datos, identificadores, secretos, respaldos, configuración y estado operativo de cada instalación se mantienen fuera de este repositorio.
