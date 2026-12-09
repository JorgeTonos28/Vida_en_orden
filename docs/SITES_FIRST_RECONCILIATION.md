# Reconciliación GitHub, Sites y producción

## Reconciliación integral Sites-first · issue #61 · 9 de diciembre de 2026

El corte usa la fuente privada vigente de Sites, la última base reconciliada y el `main` actual de GitHub. Se revisaron los archivos divergentes y se preservaron los cambios compatibles de ambas fuentes; la sincronización refleja el código productivo v84 y la documentación vigente.

El árbol público excluye el registro privado de Sites, los manifiestos con identificadores de instalación, respaldos reales y datos del propietario. El árbol público excluye por completo `.openai/`, incluidos hosting, build y registro privado. CI genera un manifiesto Sites sintético desde `tests/fixtures/public-hosting.json`; el estado de sincronización permanece exclusivamente en Sites. La clasificación de Compras (128 productos en 22 categorías) y la validación táctil de #60 se registran solo como resultados agregados confirmados por el propietario.

La versión productiva v84 y D1 v19 permanecen sin cambios. Esta sincronización no publica otra versión, ejecuta DDL, altera D1 ni modifica datos de negocio. La versión de Sites, los SHA completos, el historial de comparación y el estado del despliegue se registran mediante el procedimiento privado oficial.

## Antecedentes

Las sincronizaciones #49/#50 reconciliaron previamente compatibilidad de código y documentación. Sus estados de CI, publicaciones, permisos y versiones son históricos y no describen el estado operativo actual. Los valores exactos de las fuentes privadas se conservan en el registro Sites-first privado.

La auditoría de la fuente actual no equivale a sanear objetos históricos del repositorio remoto. El issue #51 continúa abierto para ese riesgo. El issue #54 también permanece abierto; esta sincronización no lo resuelve, no modifica autorizaciones WebAuthn y no permite inferir el estado de seguridad productivo a partir de GitHub.
