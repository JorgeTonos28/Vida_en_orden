# Estado actual del MCP

## Estado vigente · 9 de diciembre de 2026

El Site original está en producción v84 y D1 v19 fue instalada previamente. Esta sincronización alinea el código y la documentación con GitHub; no ejecuta DDL, modifica D1 ni toca datos del propietario.

La fuente vigente reúne los contratos MCP de finanzas, respaldo lógico y Compras. Las capacidades de autorización owner-only, WebAuthn R1/R2 y R3, validación del release y auditoría se conservan. El estado de cualquier grant activo se consulta solo mediante el procedimiento privado del Site para el release vigente; este documento no publica ese estado ni pines, credenciales o identificadores de instalación.

Los issues #31, #58 y #60 están cerrados. La clasificación confirmada de Compras es un resultado agregado (128 productos en 22 categorías); no se incluyen productos, listas, compras ni filas de D1. La validación táctil de #60 fue completada por el propietario desde su teléfono. Los issues #51 y #54 siguen abiertos y no forman parte de este cierre.

## Capacidades sincronizadas

- #39/#44: conceptos financieros, detalle libre y asignaciones previstas de tareas.
- #41: recargas con impuestos configurables.
- #45/#46/#47: disponibilidad diaria, selección jerárquica de tareas, costos y escenario «Después de ingresos».
- #52: reclasificación financiera mediante propuestas MCP y su flujo R2 existente.
- Compras #31/#58/#60: catálogo, listas, navegación por categorías, conciliación, clasificación revisable y refinamiento móvil.
- Respaldo lógico: correcciones de exportación y recuperación publicadas en v83.

Las pruebas históricas, versiones previas, métricas de suites y estados operativos observados en fechas anteriores se omiten aquí como indicadores del runtime actual. Sus documentos técnicos conservan criterios de prueba sintéticos cuando son útiles. El registro privado Sites-first con trazabilidad completa permanece exclusivamente en `.openai/sites-sync-state.json` dentro de Sites.
