# Distribución de un movimiento: identidad de atribución

Esta corrección sincroniza la lógica de distribución publicada en v113 con las pruebas de regresión correspondientes.

## Regla de duplicidad

Una línea duplicada se identifica por la combinación semántica de partida/categoría, concepto, tarea, proyecto y detalle. La comparación del detalle normaliza espacios, Unicode NFC y diferencias de mayúsculas/minúsculas. El ID de línea y la posición dentro del arreglo no convierten una atribución repetida en una atribución distinta.

La misma partida y concepto se pueden repetir cuando la línea tiene otra tarea, proyecto o detalle. La regla es compartida entre validación de referencias y escritura, de modo que una propuesta aceptada no falle después por aplicar criterios diferentes.

## Edición y atomicidad

Las ediciones válidas conservan los identificadores y el orden de las líneas. Una edición que introduce duplicados se rechaza completa, antes de escribir filas de negocio. La distribución conserva una sola cabecera de movimiento y sus líneas de imputación.

## Cobertura de pruebas

Los fixtures son sintéticos. Incluyen una factura de siete líneas distribuida entre cinco tareas, con líneas adicionales sin tarea, identidad/orden estables, atribuciones distintas válidas, duplicados semánticos rechazados y atomicidad de la edición. La preparación de la propuesta no inserta la factura.

No se incluyen datos personales ni IDs de producción. La aceptación funcional de la factura real permanece pendiente y no forma parte de estas pruebas.

## Alcance de sincronización

El cambio corresponde al código y pruebas de v113. No añade migraciones, no modifica D1 ni realiza escrituras financieras productivas. La prueba de hosting/manifiesto mantiene el fixture sintético derivado del prefijo público de migraciones; no depende de un commit privado de Sites.
