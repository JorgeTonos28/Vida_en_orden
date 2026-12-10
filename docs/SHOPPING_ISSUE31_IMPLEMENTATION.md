# Implementación del issue #31 — Compras

## Estado

El desarrollo de las tres fases quedó implementado y verificado con datos sintéticos; el propietario confirmó su publicación en Site v82 y la instalación de D1 v19 el 5 de diciembre de 2026. El SHA funcional de la implementación auditada fue `964a6c0dd14cc715f665154a25d738f0072e0724` y la corrección de transición v18→v19 forma parte de la fuente publicada. El digest esperado de v19 es `0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94`. Los resultados y autorizaciones de las etapas anteriores quedan como historial; no significan que el estado productivo se haya vuelto a consultar en cada tarea posterior.

## Fase 1 — Catálogo y compras

- Catálogo con productos genéricos, marcas reutilizables, variantes comerciales y preferencia personal, presentaciones y unidades por empaque independientes.
- Categorías genéricas de Compras, etiquetas/alias reutilizables asociables a nivel exacto, búsqueda con acentos y candidatos fuzzy.
- Nacional/Bravo con identidad estable, tipos de establecimiento ampliables, sucursales no confirmadas sin datos inventados, horarios configurables, pasillos y recorridos.
- Listas, plantillas, carrito espontáneo, artículo no catalogado, duplicado idempotente, revisión, cambio de sucursal, edición, sustitución, cantidades previstas/reales y reversión.
- Precios de góndola, descuentos, impuesto configurable/evidenciado, total incompleto explícito e historial no destructivo.
- MCP de lectura para catálogo, historial, comparación, listas/carritos, vista previa de importación, candidatos de factura y conciliación. Escrituras pasan por propuestas, autorización y ejecución oficial.

## Fase 2 — Optimización

- Historial de observaciones por presentación, establecimiento y sucursal.
- Comparación de presentación entre cadenas, comparación unitaria compatible y comparación de lista. El cálculo de paquete requiere evidencia comparable exacta y declara su base pretributaria e histórica.
- Plantillas copiables y sugerencias revisables basadas en frecuencia, sin agregar automáticamente ni modelar inventario.
- Administración por sucursal de zonas/pasillos, orden y ubicación; los artículos sin ubicación se mantienen pendientes de ubicar.

## Fase 3 — Facturas y Finanzas

- Preparación de factura, conservación de texto original, candidatos fuzzy, resolución humana de ambigüedades, validación aritmética, conciliación y consulta posterior.
- Enlace R3 a movimientos de gasto existentes, con múltiples pagos posibles y prevención de segunda transacción. El vínculo financiero se puede revisar de forma independiente de la conciliación por línea; fecha, cuenta/moneda y duplicados se vuelven a validar en servidor. La factura y marcar una compra no producen movimientos financieros.
- Procedimiento completo para ChatGPT en `SHOPPING_INVOICE_CHATGPT_MCP.md`. El Site no implementa OCR ni recibe/guarda fotos.

### Auditoría funcional y UX — 2026-12-10

- “Productos y opciones” antes mostraba solo los artículos sin categoría; ahora administra el catálogo completo por categoría y presenta marcas/variantes, presentaciones y observaciones de precio en su jerarquía correspondiente.
- La UI expone observaciones históricas y manuales, estima listas por presentación y establecimiento, y diferencia precio vigente de referencia histórica. Tamaños y unidades ausentes se muestran como límites; no se comparan unidades incompatibles ni se tratan productos sin precio como gratuitos.
- La factura existente se consulta íntegra desde Historial; cantidades y precios desconocidos mantienen pendiente la conciliación de importes. La selección de un gasto existente permanece manual y no crea un nuevo movimiento.
- Sin cambios DDL ni escrituras financieras productivas. Las validaciones y las pruebas sintéticas cubren la edición del catálogo, historial, cálculos, deduplicación de observaciones y conciliación financiera independiente.

La ubicación de los controles reales de catálogo y la diferencia entre administración visual y MCP está en [`SHOPPING_USER_GUIDE.md`](SHOPPING_USER_GUIDE.md).

## Importación inicial preparada

La vista previa/importación idempotente se ejercitó desde el texto fuente del issue en SQLite sintética, sin copiar la lista al repositorio. Resultado agregado de la prueba: 125 líneas fuente, 126 candidatos revisables después de expandir un grupo, tres posibles duplicados y 13 lotes de hasta diez entradas. La simulación ejecutó y reintentó los lotes; conservó cero marcas y cero presentaciones cuando la fuente no las confirmaba, además de las notas de empaque como texto sin inventar contenido. La importación real no se ejecutó.

## Persistencia y seguridad

La migración `0019_bizarre_sister_grimm.sql` añade 21 tablas de Compras, 21 tablas de staging MCP y 63 triggers de revisión. Es aditiva. Según la confirmación del propietario, se instaló en D1 v19 después de la publicación v82. La fuente privada local de este cambio documental contiene además correcciones candidatas al respaldo lógico; estas aún no se consideran publicadas.

### QA de cierre

- Suite MCP completa: **249/249**; incluye propuestas aprobadas con WebAuthn sintético, persistencia y lectura posterior en D1/workerd local, reintentos idempotentes, auditoría y regresión de los 39 contratos de lectura.
- Suite focalizada de catálogo/Compras y MCP Shopping: **9/9**.
- Finanzas: **14/14**; recuperación: **4/4**; auditoría: **4/4**.
- Actualización sintética: 23 migraciones; las tablas nuevas de Compras quedan vacías, con 21 tablas de Compras, 21 de staging y 63 triggers. Las filas heredadas de Finanzas usadas para regresión eran sintéticas. Rollback y reaplicación verificados.
- Manifiesto MCP: v19, digest `0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94`, 381 pasos SQL y 347 objetos. `verify:schema` no generó cambios y no aplicó migraciones.
- TypeScript y build: aprobados. `verify:worker` pasó con la cadena completa sintética; `verify:sites` pasó con proyección Sites, instalación idempotente del manifiesto y verificación posterior de las siete lecturas de Compras.
- ESLint: 0 errores; conserva cuatro advertencias de componentes sin uso en `components/v2-modules.tsx`.
- QA visual: el módulo cargó en preview local sin datos de negocio y se revisó en escritorio. La vista no se emuló en un ancho móvil real; el entorno CUA disponible no expuso control del viewport.
- La prueba de importación de la lista usó el texto original del issue en SQLite sintética: 125 líneas, 126 candidatos revisables, 3 posibles duplicados y 13 propuestas idempotentes por lotes. No se copió la lista al repositorio ni se importó a D1 productiva.

La punta funcional comprobada de Compras es `964a6c0dd14cc715f665154a25d738f0072e0724`. Las correcciones del respaldo lógico añadidas después son un cambio distinto, pendiente de persistencia remota/publicación y no alteran el SHA funcional instalado.

La revisión del esquema también encontró que `finance_task_budget_allocations.amount_minor` declaraba un valor predeterminado en Drizzle aunque su migración histórica no lo crea. Se alineó únicamente la declaración ORM y sus snapshots con el DDL existente; la nueva migración no altera esa tabla, y las escrituras del dominio ya requieren el importe explícito.

## Operaciones posteriores independientes

- La importación de la lista preliminar real requiere su propia vista previa y aprobación autenticada; no forma parte de la instalación de esquema.
- Confirmar tasas/fuentes, precios, sucursales, direcciones y horarios antes de incorporarlos.
- Los cambios locales posteriores al despliegue no se consideran persistidos en la fuente privada remota ni publicados hasta verificar cada estado por separado.

La sincronización GitHub, la apertura de PR y el cierre o modificación del issue #31 son operaciones independientes.

## Auditoría de interfaz y costos — 10 de diciembre de 2026

La revisión de v85 distinguió capacidades existentes del MCP y controles que no estaban expuestos en la UI:

- “Productos y opciones” estaba conectado únicamente al revisor de artículos sin clasificar; por eso el catálogo categorizado no aparecía para administración. Se añade un gestor completo, agrupado por categoría, con búsqueda, alta/edición, estado, notas y navegación producto → variante/marca → presentación → precios. Los atributos que pueden desconocerse siguen siendo opcionales.
- El historial de precios MCP admitía más filas que la UI, que recortaba la lista a 12. La nueva vista elimina el recorte, filtra por producto/establecimiento/estado/origen, registra observaciones manuales y compara solo presentaciones idénticas. La comparación por kg/L/unidad requiere cantidades y unidades compatibles.
- El catálogo operativo ahora muestra precios por presentación con comercio, sucursal y fecha y ofrece acceso directo a detalles. Cuando hay varias presentaciones no asigna un precio ambiguo al producto general.
- Las listas permiten fijar presentación y establecimiento/sucursal y muestran precios por línea, subtotal, ITBIS y total conocidos. Los faltantes, descuentos e impuestos desconocidos y precios históricos se conservan como parcialidad. Estos cálculos no crean ni consumen movimientos financieros.
- La compra activa muestra importes reales capturados por línea, subtotal, ITBIS/descuentos y total. La diferencia requiere cantidades adquiridas, precio confirmado vigente y total real completo. El esquema no guarda un campo separado para congelar la estimación inicial; la etiqueta distingue la referencia vigente y no la presenta como snapshot histórico.
- El historial de facturas expone cada renglón y mantiene separadas conciliaciones de producto, aritmética y Finanzas. La búsqueda de movimiento es exacta por fecha, importe y moneda, muestra cuenta y descripción y exige selección/confirmación manual. No existe creación automática de gastos.
- La conciliación de factura omite una observación confirmada idéntica por presentación, comercio, sucursal, fecha, moneda e importes. La ruta se validó también a través del staging de propuestas MCP; no se tocó D1 productiva.

La UI sintética reproduce 27 observaciones y 38 líneas de una factura, además de cálculos exactos por presentación/sucursal y ausencia de valores cero cuando faltan datos. El conector MCP disponible no ofrece una operación para listar recibos persistidos; por ello, el acceso al recibo real de Nacional se confirmará desde la pantalla de facturas después de publicar. No se declara QA táctil móvil completo. El issue #31 continúa abierto; este cambio se registra en él en vez de duplicar el backlog.
