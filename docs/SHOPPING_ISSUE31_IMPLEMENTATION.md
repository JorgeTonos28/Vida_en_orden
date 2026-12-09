# Implementación del issue #31 — Compras

## Estado vigente · versión productiva v84

Compras permanece desplegado sobre D1 v19. El issue #31 está cerrado. La interfaz de catálogo por categorías del #58 y el refinamiento móvil del #60 también están publicados; el propietario confirmó 128 productos en 22 categorías y validó personalmente el comportamiento táctil desde su teléfono. No se exportan productos, listas, sesiones ni facturas reales.

Las referencias de esta página a v82, sus pruebas originales y la importación sintética son históricas. Las correcciones del respaldo lógico se incorporaron en v83. La v84 añadió el refinamiento móvil y de estados de Compras. La sincronización de este código con GitHub se tramita con el issue #61 y no altera la versión activa ni D1.



## Estado

La implementación inicial de las tres fases de Compras se publicó en v82 sobre D1 v19, confirmada previamente por el propietario. La versión actual es v84. Los hashes de despliegue y estado privado se conservan fuera de esta documentación pública.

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
- Enlace R3 a movimientos de gasto existentes, con múltiples pagos posibles y prevención de segunda transacción. La factura y marcar una compra no producen movimientos financieros.
- Procedimiento completo para ChatGPT en `SHOPPING_INVOICE_CHATGPT_MCP.md`. El Site no implementa OCR ni recibe/guarda fotos.

La ubicación de los controles reales de catálogo y la diferencia entre administración visual y MCP está en [`SHOPPING_USER_GUIDE.md`](SHOPPING_USER_GUIDE.md).

## Importación inicial preparada

Las pruebas de vista previa/importación idempotente se ejecutaron en SQLite sintética. La documentación pública conserva únicamente resultados técnicos generales; no publica nombres, contenido, conteos ni filas de una lista real. No se importaron listas ni facturas a D1 durante esta sincronización.

## Persistencia y seguridad

La migración `0019_bizarre_sister_grimm.sql` añade 21 tablas de Compras, 21 tablas de staging MCP y 63 triggers de revisión. Es aditiva. Según la confirmación del propietario, se instaló en D1 v19 después de la publicación v82. Las correcciones del respaldo lógico se incorporaron en v83 y el refinamiento móvil de Compras en v84; ambos forman parte de la fuente productiva que se sincroniza aquí.

### QA de cierre

- Suite MCP completa: **249/249**; incluye propuestas aprobadas con WebAuthn sintético, persistencia y lectura posterior en D1/workerd local, reintentos idempotentes, auditoría y regresión de los 39 contratos de lectura.
- Suite focalizada de catálogo/Compras y MCP Shopping: **9/9**.
- Finanzas: **14/14**; recuperación: **4/4**; auditoría: **4/4**.
- Actualización sintética: 23 migraciones; las tablas nuevas de Compras quedan vacías, con 21 tablas de Compras, 21 de staging y 63 triggers. Las filas heredadas de Finanzas usadas para regresión eran sintéticas. Rollback y reaplicación verificados.
- Manifiesto MCP: v19, digest `0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94`, 381 pasos SQL y 347 objetos. `verify:schema` no generó cambios y no aplicó migraciones.
- TypeScript y build: aprobados. `verify:worker` pasó con la cadena completa sintética; `verify:sites` pasó con proyección Sites, instalación idempotente del manifiesto y verificación posterior de las siete lecturas de Compras.
- ESLint: 0 errores; conserva cuatro advertencias de componentes sin uso en `components/v2-modules.tsx`.
- El preview de esa auditoría se revisó en escritorio y no emuló un teléfono. Después de la publicación v84, el propietario validó personalmente el comportamiento táctil real de #60; la validación móvil ya no está pendiente.

La implementación original de Compras se amplió con las correcciones del respaldo lógico publicadas en v83 y el refinamiento móvil de #60 publicado en v84.

La revisión del esquema también encontró que `finance_task_budget_allocations.amount_minor` declaraba un valor predeterminado en Drizzle aunque su migración histórica no lo crea. Se alineó únicamente la declaración ORM y sus snapshots con el DDL existente; la nueva migración no altera esa tabla, y las escrituras del dominio ya requieren el importe explícito.

## Datos de catálogo y sincronización

- El propietario confirmó 128 productos clasificados en 22 categorías. Este dato agregado no incluye productos, listas ni transacciones.
- La importación o conciliación real de una factura requiere vista previa y aprobación autenticada independiente; no forma parte de una instalación de esquema.
- Las tasas, precios, sucursales, direcciones y horarios solo se incorporan cuando se verifican explícitamente.
- Los issues #31, #58 y #60 están cerrados. El código vigente y su documentación se sincronizan con GitHub mediante el PR asociado a #61; no se cambia D1 ni la versión activa de Sites.
