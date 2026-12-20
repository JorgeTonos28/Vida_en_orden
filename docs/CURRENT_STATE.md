# Estado actual reproducible

## Cierre técnico del esquema v32 y respaldo lógico · 20 de diciembre de 2026

- v109 está desplegada. La D1 productiva permanece en v31 y el pin de release sigue en v108; las escrituras MCP continúan cerradas.
- El inspector oficial reportó un plan compatible con v32: crear únicamente `home_user_preferences`. No se ha ejecutado DDL.
- El inspector de v109 repite consultas de columnas por varias reglas del manifiesto; la pantalla no tenía timeout ni salida recuperable. El cambio propuesto reutiliza una lectura por tabla, limita concurrencia y ofrece reintentar.
- La exportación lógica publicada también tenía escrituras incidentales: inicializaba el workspace y tocaba marcas de actividad. No se ha llamado a esa ruta para este proceso ni se ha creado un respaldo con ella. El arreglo propuesto limita esas lecturas a solo consulta.
- El respaldo lógico futuro no equivale a snapshot de D1 ni cubre el ledger completo, todo el estado de autorización o la restauración completa de Compras.
- Los arreglos pendientes están documentados en el issue #76 y propuestos en la PR #75. Requieren guardado oficial de Sites y una publicación posterior antes de generar un respaldo actual. Después corresponderá aprobar por separado el DDL v32, verificarlo, alinear el pin y renovar R1/R2.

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

