# Regresión de límites de parámetros D1 en MCP y tareas

## Estado de esta corrección

La revisión se hizo sobre la fuente privada actual posterior a v110. Esta candidata no cambia reglas financieras, datos ni esquema: D1 permanece en v32 y las escrituras productivas no se usaron durante las pruebas. El caso de factura productiva con siete distribuciones sigue sin causa productiva confirmada; la forma sintética equivalente sí prepara una única cabecera y sus siete líneas.

## Hallazgos y cambios

- **#68, origen relacionado con #56:** `taskBudgetSnapshot` expandía cada gasto confirmado a un parámetro de una consulta `IN`. El propietario más los 100 IDs alcanzaba 101 binds. Se sustituyó por una unión SQL con `finance_transactions`, limitada por propietario y por gasto confirmado. La consulta no depende del número de movimientos.
- **#68/#56, servicio de dominio usado por la UI:** `taskBudgetSpendByMonth` también expandía todos los movimientos relacionados con una tarea. Ahora consulta las líneas de distribución asociadas a esa tarea y todas las líneas de movimientos cuya cabecera pertenece a la tarea, manteniendo la distinción entre principal distribuido, gasto simple e impuesto.
- **#73, lectura MCP:** la búsqueda de tareas ya pasa el conjunto acotado de IDs de tarea como JSON a `json_each`. Sin embargo, al adjuntar distribuciones a los movimientos históricos resultantes volvía a expandir un parámetro por movimiento. Ese segundo crecimiento se corrigió con `json_each`, de modo que el historial de movimientos no depende de la cantidad de binds.
- **#56, edición de distribuciones:** las dos rutas de dominio que eliminan líneas retiradas ahora pasan la lista de IDs mediante JSON. Se conserva la revisión optimista del movimiento, la propiedad, la atomicidad y el modelo de una sola cabecera bancaria.
- **Árboles de tareas:** la eliminación de una jerarquía sustituye los IDs de descendientes repetidos por un único parámetro JSON. Se mantienen las comprobaciones que bloquean borrar tareas con movimientos o asignaciones presupuestarias.
- Los errores esperados de ajuste presupuestario y de validación de distribuciones permanecen tipados y accionables. No se amplió el permiso de propuesta, aprobación o ejecución.

## Consultas revisadas

Las demás consultas localizadas con `IN` dinámico están ligadas a resultados de páginas MCP con máximo 50 filas, a candidatos de búsqueda acotados o al máximo declarado de 50 líneas de distribución. Su expansión permanece por debajo de 100 binds, contando sus parámetros fijos.

Se encontró un caso aparte en `shopping.list.delete_empty_batch`: admite hasta 40 IDs y repite el conjunto en varias subconsultas; su consulta final puede requerir hasta `4n + 3` binds, por encima de D1 a partir de 25 listas. La transformación de staging reconoce hoy el patrón de placeholders repetidos. No se cambió en esta corrección porque requiere coordinar el SQL de dominio, el transformador de staging y los criterios de aceptación de #66; queda documentado para una corrección focalizada propia de ese flujo.

## Validación sintética

Las pruebas cubren ajustes con 99, 100, 101 y 350 gastos confirmados; una transacción con siete distribuciones y cinco tareas; 120 movimientos distribuidos en el resumen financiero de tareas; páginas de tareas con distribuciones activas; más de 100 líneas antiguas al redistribuir; y una jerarquía de 121 tareas. También comprueban exclusión de propietarios ajenos, gastos anulados/no elegibles, la suma de las líneas frente a una sola cabecera, la conservación del presupuesto y del saldo, y la ausencia de filas de negocio mientras una propuesta solo está en staging.

Las pruebas no usan datos productivos. Los logs sanitizados disponibles no contienen la excepción del intento real de siete distribuciones; por ello no se declara resuelto ese fallo concreto hasta una nueva comprobación funcional real mediante MCP.
