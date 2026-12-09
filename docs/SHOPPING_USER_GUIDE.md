# Compras — guía de configuración y uso

## Estado del catálogo y validación móvil · v84

El propietario confirmó que los 128 productos están clasificados y revisados en 22 categorías, y completó personalmente la prueba táctil de #60 desde su teléfono. Esta nota informa un resultado agregado; no publica nombres ni filas de D1. Los issues #31, #58 y #60 están cerrados.



Al entrar a Compras se abre **Armar lista**. La sección muestra el catálogo completo, agrupado por categorías y ordenado alfabéticamente, para agregar productos sin buscarlos por texto. La navegación permite alternar entre **Armar lista**, **Mi lista**, **En compra**, **Historial / Comparar** y **Configuración**. Se muestra una sección a la vez; la lista y el carrito conservan su estado mientras la pantalla permanece abierta.

## En la interfaz

| Necesidad | Dónde está y qué permite |
|---|---|
| Armar una lista | En **Armar lista**, recorre las categorías y pulsa **Agregar** junto al producto. Puedes desplegar variantes y presentaciones para elegir una opción comercial concreta. La búsqueda de texto sigue disponible como complemento. La lista borrador se crea al agregar el primer artículo o al iniciar explícitamente una lista, no al entrar a la pantalla. |
| Empezar una compra o seguir una lista | **Mi lista** mantiene listas y plantillas. **En compra** ofrece el carrito y la compra espontánea, sin exigir una lista previa. Cada línea permite ajustar cantidades previstas o reales, estado, marca, variante, presentación, precio, descuento, impuesto y ubicación. |
| Producto, marca, variante y presentación | El formulario de producto y el editor progresivo permiten crear o editar productos y completar, cuando se conoce, la marca, variante o destinatario, contenido, unidad y unidades por empaque. Guardar un cambio en el catálogo reutilizable se distingue de editar solo la línea actual. No hay una pantalla separada para administrar marcas, variantes o presentaciones en lote. |
| Alias, etiquetas y preferencias | Los detalles de producto y línea permiten editarlos con las sugerencias existentes. Pueden asociarse al producto, marca, variante o presentación. La preferencia personal se mantiene separada de la marca y del nombre comercial. |
| Categorías de Compras | En **Configuración → Categorías de Compras** puedes crear, renombrar, archivar y reactivar categorías. Archivar conserva los productos y el historial relacionados. Estas categorías son independientes de las partidas financieras. |
| Revisar productos sin clasificar | En **Configuración**, el bloque **Revisar productos sin clasificar** conserva el nombre original de cada producto. Revisa cada fila, elige una categoría y pulsa **Confirmar categoría**. No se sugieren ni guardan asignaciones automáticas; puedes dejar pendiente cualquier artículo ambiguo. El catálogo existente no se reclasifica al entrar a la pantalla. |
| Establecimientos y sucursales | En **Configuración → Establecimientos, sucursales y pasillos** puedes agregar establecimientos y crear o editar sucursales con dirección opcional, horarios, horarios especiales, procedencia y notas. También puedes marcar información como verificada. “Sin identificar” es distinto de una sucursal concreta. |
| Pasillos y ubicaciones | La misma sección permite crear o editar zonas y pasillos por sucursal, indicar el orden del recorrido y agregar notas. La ubicación de un producto o presentación se puede cambiar desde la línea de compra; los artículos sin ubicación quedan pendientes. |
| Precios e impuestos | Al editar una línea se registran precio de góndola, descuento y datos tributarios, con total parcial cuando faltan datos. Al guardar un precio con presentación y establecimiento identificados se agrega una observación histórica. Si se confirma un tratamiento fiscal con su fuente, el flujo crea la regla correspondiente. **Historial / Comparar** permite consultar observaciones y recibos, pero no es un editor general de reglas tributarias. |

## Operaciones MCP

Las lecturas disponibles incluyen catálogo y categorías, historial de precios, comparación, listas y carritos, vista previa de importación, candidatos de líneas de factura y conciliación. El acceso depende de la identidad, la publicación y la autorización configurada para el Site.

Las escrituras siguen el motor oficial de propuestas; no son herramientas CRUD directas. El catálogo contempla productos y términos, categorías y clasificación explícita, listas, carritos, precios y reglas tributarias, establecimientos y sucursales, pasillos y ubicaciones, facturas, conciliación e importación. `shopping.category.save` administra categorías y `shopping.product.categorize` prepara la asignación explícita de una categoría a un producto. `shopping.tax_rule.save` y `shopping.price.observe` siguen disponibles por propuestas. No uses escrituras para completar precios, categorías o tratamientos fiscales que no estén verificados.

## Límites y criterios de revisión

- El catálogo no asigna categorías por inferencia. Cada clasificación requiere una elección explícita y confirmación; las categorías ambiguas pueden quedar pendientes.
- No hay una administración visual en lote para marcas, variantes o presentaciones; el alta y edición del catálogo son progresivas desde el producto o la línea.
- No hay un editor visual general de reglas fiscales por producto, variante o presentación. Confirmar una regla desde una línea requiere evidencia; una corrección explícita se prepara mediante MCP.
- Una observación de precio se crea automáticamente al editar una línea con presentación y establecimiento identificados. MCP permite registrar una observación explícita con fuente, estado y condiciones.
- Un precio histórico no demuestra que el precio siga vigente. No infieras una categoría definitiva ni una tasa tributaria sin evidencia.
