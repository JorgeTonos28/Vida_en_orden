# Compras — arquitectura del issue #31

## Alcance y límites

Compras es un módulo privado del propietario. Comparte el Worker, D1, autenticación, motor de propuestas, WebAuthn y bitácora existentes. No crea otro sistema de identidad, aprobación, finanzas o auditoría. La migración `0019_bizarre_sister_grimm.sql` es una candidata aditiva y se ha validado únicamente en instalaciones sintéticas; no se aplicó a D1 productiva.

## Modelo

- **Producto** representa el concepto genérico y conserva categoría opcional. Se puede guardar sin marca ni presentación.
- **Marca** es reutilizable. **Variante** conecta producto, marca opcional, nombre/atributos comerciales y preferencia personal (por ejemplo, destinatario). La preferencia no se convierte en marca ni en otro producto.
- **Presentación** pertenece a una variante y conserva nombre, contenido, unidad, unidades por empaque y código de barras opcional. El empaque es su propia presentación y precio; no se deriva su precio multiplicando el unitario.
- **Términos** reutilizables enlazan alias, etiqueta o preferencia a producto, marca, variante o presentación exactos. La búsqueda agrega esos términos solo al nivel enlazado y sus ancestros naturales; no propaga etiquetas de variante a presentaciones hermanas.
- **Categorías de Compras** son un catálogo del módulo independiente de Finanzas. Incluye categorías genéricas y reservadas para artículos futuros. Un producto nuevo puede quedar sin clasificar. Las categorías elegidas se registran una sola vez al guardar el producto y la lectura devuelve también el nombre legible.
- **Establecimiento** tiene tipo y código normalizado; Nacional y Bravo usan códigos estables. **Sucursal** pertenece a un establecimiento y mantiene dirección, horarios regulares/especiales y estado de confirmación. La sucursal desconocida es `NULL`, no un comodín para sucursales identificadas. No se precargan datos físicos.
- **Pasillo/zona** pertenece a una sucursal y tiene orden propio. Las ubicaciones apuntan al nivel de catálogo adecuado.
- **Lista/artículo planificado** conserva la intención y cantidad prevista. **Sesión/artículo de carrito** guarda instantáneas comerciales, cantidades reales, estado, precio observado, etiqueta de pasillo y sustitución, sin reescribir el producto ni la solicitud originales.
- **Regla tributaria** se define en el nivel producto, variante o presentación, con vigencia, tratamiento, tasa, fuente y confirmación. La ausencia de evidencia produce `NULL`/desconocido, no exención ni tasa cero.
- **Observación de precio** es histórica y se asocia a presentación, establecimiento y sucursal exactos; conserva precio de góndola, impuesto, descuento, total, moneda, fecha, fuente, promoción, vigencia y confirmación. Corregir genera una observación nueva.
- **Compra/factura** y líneas conservan texto original, candidatos y estado de resolución. La vinculación financiera apunta a transacciones existentes; no las crea ni vuelve a descontar el saldo.
- **Lote de importación** conserva clave fuente, huella y contadores. Cada lote es idempotente; se conserva la propuesta revisable antes de ejecutar.

## Cálculos y comparaciones

Los importes se guardan en unidades menores de la moneda. El total estimado solo existe cuando los componentes requeridos se conocen. Impuesto desconocido y descuento desconocido permanecen diferenciados. Las comparaciones de paquete exigen misma variante, sucursal, moneda y día, contenido unitario compatible, unidad individual, descuentos conocidos y presentación de paquete con unidades explícitas; son antes de impuestos y se declaran históricas, no vigentes.

El comparador de listas puede comparar cadenas sin trasladar precios específicos de sucursal a otra tienda. Una combinación de tiendas solo se ofrece con precios cuya vigencia esté expresamente confirmada. Costos de desplazamiento no se inventan ni se descuenta conveniencia de una diferencia marginal si no hay datos.

## Integración y seguridad

Las escrituras de catálogo, listas, observaciones, importaciones, facturas y enlaces se expresan como acciones del motor de propuestas existente. Se mantienen validaciones de dominio, referencias, límites de tamaño, idempotencia, auditoría y niveles de riesgo/aprobación. La asociación a movimiento financiero existente es R3 y no genera una transacción. El servidor no recibe ni almacena imágenes.

La migración 0019 añade el esquema de Compras y staging MCP; no altera tablas financieras existentes. Se apoya en las migraciones previas y no se aplica automáticamente al Site. Para recuperarse de un fallo de despliegue, no se debe borrar tablas ni revertir datos: detener la publicación, conservar el respaldo y corregir con una migración aditiva posterior. Cualquier rollback productivo requiere un plan aprobado y no forma parte de esta implementación.

## Decisiones

1. Se modelan preferencia personal y marca como dimensiones distintas en una variante comercial; así «Desodorante Abel» y «Desodorante Anny» permanecen bajo el producto base.
2. Sucursal nula representa “sin identificar”; no se infiere una ubicación de cadena.
3. El historial es append-only a nivel de dominio; corregir no borra una observación previa.
4. La categoría inicial se permite nula y el catálogo se materializa al seleccionarla, evitando escrituras ocultas de inicialización.
5. Los nombres y notas de la lista privada original no se guardan en el código, documentación ni fixtures; solo se conserva el resumen agregado de la simulación sintética.
