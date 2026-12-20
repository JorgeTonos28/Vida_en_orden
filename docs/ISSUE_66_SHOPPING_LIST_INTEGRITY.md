# Issue #66 — integridad de listas de Compras

## Diagnóstico y cambios

El alta rápida separaba la creación de la lista de la inserción del primer artículo. Con latencia o reintentos podía dejar listas vacías y perder la referencia activa. El catálogo tampoco mostraba con precisión la pertenencia por producto, variante y presentación.

- La UI y MCP usan `shopping.list.quick_add`, que crea o recupera una lista mediante claves idempotentes y confirma el primer renglón en la misma operación. La interfaz conserva la lista activa tras la respuesta confirmada y no muestra éxito ante fallos.
- El catálogo diferencia pertenencia de compra y deriva su estado según la lista y la variante/presentación activa.
- `shopping.list.delete_empty` y `shopping.list.delete_empty_batch` pasan por propuestas R3. Titularidad, plantilla, renglones y sesiones se validan; lotes inelegibles fallan completos. Se conservan sesiones, precios históricos, facturas y relaciones financieras.
- Se conserva la actualización mínima de semver del PR #72 en la línea de dependencias de la publicación v108.

## Validación

La candidata v108 pasó MCP 282/282 (incluye roundtrip D1/Workerd: 102 operaciones y 135 ejecuciones), Compras 12/12, dominio no financiero 14/14, UI responsive 8/8, finanzas 19/19, auditoría 4/4 y recuperación 14/14. TypeScript, build, validación local del esquema v31, Worker/Sites y actualización sintética pasaron. ESLint tuvo cero errores y cuatro advertencias preexistentes; la auditoría de dependencias no reportó vulnerabilidades. Las pruebas usaron solo datos sintéticos.

## Producción y saneamiento

v108 quedó desplegada con pin alineado y D1 v31; no hubo DDL ni migración. La revalidación owner-only se realizó justo antes del lote R3. La propuesta WebAuthn quedó verificada y comprometida con 42 filas auditadas: 21 auditorías y 21 eliminaciones de listas vacías. La lectura posterior confirmó cuatro listas históricas restantes, 108 artículos y cuatro sesiones completadas; esas listas no se modificaron. Ninguna tabla financiera participó en la propuesta.

La identidad de Site, los IDs de listas, el propietario, secretos y datos privados se excluyen de esta documentación pública.

## Pendiente

Queda únicamente la aceptación funcional del propietario en el uso cotidiano, tanto en móvil como en escritorio.
