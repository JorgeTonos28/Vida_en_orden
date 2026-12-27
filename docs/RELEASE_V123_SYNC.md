# v123 · aceptación y sincronización

La versión v123 de la instalación del propietario funciona con D1 v34. El propietario aceptó las cinco comprobaciones funcionales antes de autorizar esta sincronización. El release privado, el artefacto y la autorización de ejecución se verificaron por separado en el registro privado.

- #95 incorpora fondos propios en tránsito y fondos de terceros con entregas parciales explícitas. La conciliación histórica queda pendiente como operación de datos separada y requiere aprobación R3. No se ejecutó durante este cierre.
- #96 corrige las causas del desbordamiento móvil en Finanzas y Tareas. La aceptación incluyó los anchos de 320, 360, 375, 390 y 430 px y escritorio.
- #97 separa las autorizaciones y propuestas del historial paginado y plegado del centro de aprobaciones.
- #98 corrige el límite de parámetros D1 en la eliminación por lotes de listas vacías, con pruebas sintéticas de 24, 25 y 40 listas, protección, reintentos y auditoría.
- La selección del espacio financiero persiste al revalidar, recargar y navegar. UI y MCP conservan el mismo alcance.

La migración 0034 se incluye como código revisable. La sincronización de GitHub no ejecuta migraciones, despliegues ni cambios de datos. Para recuperación se conserva el procedimiento compatible con v34 de ISSUE95_98_RECOVERY_BUILD.md.
