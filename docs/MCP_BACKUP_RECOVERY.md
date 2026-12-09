# Vida en Orden — respaldo lógico y recuperación

Este runbook es la primera referencia para cualquier respaldo, upgrade o recuperación. Los respaldos reales contienen datos privados: deben permanecer cifrados y fuera del repositorio, los artefactos de publicación y los informes públicos.

## Estado de las correcciones

Las correcciones del respaldo lógico y la recuperación se publicaron en la versión v83 y forman parte de la fuente vigente de v84. Mejoran la cobertura de la exportación restringida al propietario, conservan relaciones y campos soportados durante una restauración y validan referencias antes de escribir. La sincronización GitHub contiene solo código y documentación; no incluye un archivo de respaldo, sus hashes ni filas reales. No se ejecuta DDL ni se restauran datos como parte de esta sincronización.

## Alternativa lógica aceptada

Cuando Sites no permita obtener una exportación nativa de D1, el propietario acepta el JSON lógico como alternativa operativa para una intervención aditiva y de bajo riesgo, si el archivo es reciente, íntegro, de alcance suficiente y se restaura con éxito en una base aislada compatible. La aceptación reconoce su riesgo residual: no es una imagen de D1, no asegura recuperación integral y no autoriza restauraciones destructivas, reemplazos de datos ni operaciones no relacionadas.

No exijas exclusivamente Cloudflare Time Travel si no está disponible y el cambio es aditivo. Aplica este procedimiento y documenta sus límites. La aceptación del JSON no omite verificaciones de integridad, recuperación sintética o autorización productiva.

## Cobertura y límites

- La ruta dedicada de respaldo responde con Cache-Control: private, no-store, versión, fecha de exportación y declaración de cobertura.
- La exportación completa de auditoría se limita al propietario autenticado; la interfaz ordinaria conserva sus propios límites de lectura.
- Las relaciones y los campos financieros admitidos se revalidan antes de restaurar. No se infiere una relación por parecido de texto.
- Las entradas de auditoría son evidencia; no se reejecutan. La restauración conserva la bitácora existente y registra el evento de restauración mediante el flujo de dominio.
- Las colecciones de Compras pueden ser limitadas y declararse potencialmente truncadas. El restaurador no restaura listas, sesiones, catálogo ni movimientos de Compras; si un archivo contiene esas filas, se detiene antes de reemplazar otras tablas.
- La restauración puede tener lotes de hogar y finanzas separados; no existe atomicidad global entre ambos. Una copia lógica tampoco contiene el esquema físico, el ledger nativo, la configuración de identidad ni el estado completo de autenticación.

## Verificaciones antes de una intervención

1. Determina si el cambio es de código, aditivo, de esquema o destructivo, y selecciona una copia acorde al alcance.
2. Genera un JSON nuevo en una sesión autenticada. Registra la versión, cobertura y SHA-256 únicamente en un registro privado; no incluyas valores financieros ni hashes de respaldos en reportes públicos.
3. Comprueba parseo, versión, cobertura, límites y alcance por propietario. No combines filas de otras personas.
4. Ensaya restauración, integridad y referencias en SQLite/D1 local aislada con datos sintéticos; nunca copies datos productivos a fixtures.
5. Revisa el DDL y confirma que el upgrade no elimina ni reescribe filas existentes. Conserva el respaldo fuera del repo/TAR y protégelo de acuerdo con la política del propietario.
6. Si faltan datos esperados o una colección llega a su límite, no describas la copia como completa para esa operación.

No restaures en producción como parte de una prueba. Una restauración productiva exige autorización específica, alcance, ventana, control de escrituras y plan de reconciliación. Autorizar una migración aditiva no autoriza restaurar ni destruir datos.

## Recuperación ante incidente

1. Suspende la ruta de escritura afectada sin borrar ni sobrescribir la base.
2. Identifica una copia privada que pasó las verificaciones anteriores y delimita las operaciones posteriores.
3. Restaura primero en una base aislada con esquema compatible y comprueba integridad, relaciones e invariantes con datos sintéticos.
4. Antes de una restauración productiva, presenta las entidades reemplazadas, los límites de recuperación, la atomicidad y el plan de reconciliación; solicita autorización específica.
5. Tras una restauración autorizada, compara indicadores y concilia con la auditoría existente y fuentes externas; no reproduzcas acciones financieras a ciegas.

Las pruebas de tests/logical-backup.test.ts y tests/recovery-rehearsal.test.mjs usan datos locales sintéticos. Ninguna accede a producción.
