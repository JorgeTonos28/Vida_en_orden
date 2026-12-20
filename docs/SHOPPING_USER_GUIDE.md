# Compras — guía de configuración y uso

Al entrar a Compras se abre **Armar lista**. La sección muestra el catálogo completo, agrupado por categorías y ordenado alfabéticamente, para agregar productos sin buscarlos por texto. La navegación permite alternar entre **Armar lista**, **Mi lista**, **En compra**, **Historial / Comparar** y **Configuración**. Se muestra una sección a la vez; la lista se conserva en el servidor y la interfaz restaura la selección de navegación al volver a abrir la pantalla.

## En la interfaz

| Necesidad | Dónde está y qué permite |
|---|---|
| Armar una lista | En **Armar lista**, recorre las categorías y pulsa **Agregar** junto al producto. Puedes desplegar variantes y presentaciones para elegir una opción comercial concreta. La búsqueda de texto sigue disponible como complemento. Si no elegiste una lista, el primer artículo y la lista se guardan juntos; los siguientes artículos usan esa misma lista. La operación resiste reintentos y no confirma el éxito en pantalla hasta recibir confirmación del servidor. No se crea una lista vacía al abrir la pantalla. |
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

La etiqueta **En esta lista** se calcula por producto, variante y presentación exactos. Puede mostrar **comprado**, **parcial**, **omitido** o **agotado** según el estado del renglón; estar en una lista no significa que el producto se haya comprado. Para eliminar por MCP solo se permiten listas vacías que no sean plantillas ni tengan artículos o sesiones. La operación requiere autorización R3 y genera auditoría. La eliminación en lote es toda o nada. Sesiones, facturas, precios históricos y vínculos financieros se conservan; una lista relacionada se rechaza para revisión.

## Límites y criterios de revisión

- El catálogo no asigna categorías por inferencia. Cada clasificación requiere una elección explícita y confirmación; las categorías ambiguas pueden quedar pendientes.
- No hay una administración visual en lote para marcas, variantes o presentaciones; el alta y edición del catálogo son progresivas desde el producto o la línea.
- No hay un editor visual general de reglas fiscales por producto, variante o presentación. Confirmar una regla desde una línea requiere evidencia; una corrección explícita se prepara mediante MCP.
- Una observación de precio se crea automáticamente al editar una línea con presentación y establecimiento identificados. MCP permite registrar una observación explícita con fuente, estado y condiciones.
- Un precio histórico no demuestra que el precio siga vigente. No infieras una categoría definitiva ni una tasa tributaria sin evidencia.
