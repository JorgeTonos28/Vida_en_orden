# Estado actual reproducible

Actualizado el 9 de diciembre de 2026. Esta nota resume el estado público del código y la entrega. Los SHA privados completos, la configuración de runtime, el registro Sites, los artefactos y los datos de la instalación permanecen fuera de GitHub.

## Producción y fuente Sites

- La versión productiva del Site original es v84, basada en el código funcional verificado en el registro privado Sites-first. La v83 queda disponible como rollback.
- La v84 incluye el refinamiento móvil de Compras del issue #60. El propietario confirmó personalmente la prueba táctil desde su teléfono.
- La D1 productiva está en v19, instalada antes de esta sincronización. Este trabajo de GitHub no ejecuta DDL, migraciones ni escrituras en D1.
- El issue #58 quedó validado con 128 productos distribuidos en 22 categorías, según confirmación del propietario. Los registros reales permanecen en D1 y no se exportan.
- Las correcciones del respaldo lógico y su documentación se incorporaron en v83. El código de respaldo no contiene un respaldo real ni datos del propietario.

## Funcionalidades incluidas

El código vigente conserva las mejoras de conceptos y previsiones de los issues #39 y #44; recargas e impuestos configurables de #41; disponibilidad diaria y árbol de tareas/costos de #45 y #46; disponibilidad «Después de ingresos» de #47; reclasificación financiera por propuesta MCP de #52; y Compras de #31, #58 y #60.

La interfaz de Compras abre en «Armar lista», mantiene navegación por categorías y secciones, permite expandir y contraer listas, organiza la configuración por subsecciones, admite desplazamiento táctil en «En compra», agrupa estados, cuenta los filtros y ordena por pasillo conocido sin inventar ubicaciones desconocidas.

## Sincronización Sites-first

La sincronización del issue #61 compara la fuente privada vigente con main y preserva los cambios de ambas fuentes en un PR. El merge y sus checks se verifican en GitHub. La sincronización no publica una versión nueva del Site ni altera D1.

Los archivos .openai/ —incluido el registro privado de sincronización y los identificadores de instalación— se conservan solo en la fuente privada. El estado exacto de GitHub, los hashes y los artefactos quedan en ese registro; no se copian aquí.

## Issues y seguridad

- Los issues #31, #58 y #60 están cerrados.
- Los issues #51 y #54 siguen abiertos; esta sincronización no los resuelve ni cambia su estado.
- El issue #61 se cierra únicamente después de verificar merge, CI, persistencia del registro privado y contenido final.
- La sincronización no cambia la política owner-only, WebAuthn, permisos MCP ni datos de negocio. La autorización activa de un release se verifica por separado y no se infiere del estado de GitHub.

Las pruebas del repositorio usan datos sintéticos y entornos locales; no se conectan a la D1 productiva.
