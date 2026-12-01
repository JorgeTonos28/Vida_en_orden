# Issue #38 · Proyecciones conservadoras de ingresos

## Alcance implementado

- Cada obligación de ingreso admite una clasificación: confiable, incierta o por clasificar. La clasificación es independiente de la modalidad fija/variable.
- Las obligaciones de ingreso existentes permanecen por clasificar (`income_reliable = NULL`). No se infiere su confianza a partir de importes, pagos, frecuencia o categoría.
- El resumen financiero y los informes comparten `calculateProjectionScenario`, con el selector «Incluir ingresos inciertos».
- La opción está activada por defecto para conservar la proyección previa. Desactivarla excluye del flujo futuro únicamente el saldo pendiente de ingresos inciertos y no clasificados. Los ingresos confiables, cobros ya registrados, gastos, reservas y presupuesto no cambian.
- La interfaz muestra el escenario activo, la suma excluida y el saldo proyectado resultante. Las obligaciones no clasificadas con vencimientos abiertos ofrecen acceso a su edición.

## Reglas de cálculo

- Se proyecta `max(0, importe esperado − importe cobrado/pagado)` para cada vencimiento pendiente o parcial.
- Los pagos y cobros confirmados registrados hasta hoy ya forman parte del saldo líquido y no se vuelven a agregar. Un movimiento confirmado con fecha futura continúa en ambas proyecciones.
- Las obligaciones inactivas o detenidas respetan `stopped_from_month`; los vencimientos pagados o cancelados no se proyectan. Los vencimientos atrasados elegibles se muestran con fecha de hoy, siguiendo la regla previa del Site.
- Los gastos no cambian entre escenarios. El indicador «Después de ingresos» suma al disponible sin comprometer solo los ingresos pendientes del mes que permita el escenario; el ingreso ya recibido sigue reflejado en el saldo líquido.
- Las cantidades permanecen en centavos enteros (DOP). El cálculo es de solo lectura y no escribe ni altera movimientos, presupuestos, obligaciones, saldos o reservas.
- El horizonte coincide con las ocurrencias y los movimientos futuros ya entregados a la interfaz; no se aplica un límite adicional ni se recortan fechas lejanas.

## Recurrencia y preferencia

La clasificación se guarda en la obligación. Al editarla, se aplica a los vencimientos abiertos asociados y a los vencimientos recurrentes que se creen después. Cambiarla requiere una acción expresa en el formulario; los cobros registrados y su historial permanecen intactos. Los registros previos siguen por clasificar hasta que el usuario los revise.

La elección del selector se comparte entre Resumen e Informes dentro del módulo de Finanzas y se conserva en `localStorage` del navegador. No se guarda en D1 ni se sincroniza entre dispositivos o perfiles de navegador. Si el almacenamiento local no está disponible, el cambio solo se conserva durante la visita y el inicio vuelve a la proyección completa.

## Esquema y autorización

La migración canónica `drizzle/0016_income_reliability.sql` agrega una columna entera nullable `income_reliable` a `finance_obligations` y `mcp_stage_finance_obligations`. La cadena de una instalación nueva incluye la migración. Para un Site existente, el paquete ordinario `existing-site-code-only` no ejecuta SQL; `/admin/mcp-schema` reconoce la adición declarada en el manifiesto versión 16.

Instalar la columna en la D1 existente es una modificación de esquema productivo y requiere autorización explícita del propietario para ejecutar el POST owner-only en `/admin/mcp-schema`. La autorización para publicar el código y la autorización para aplicar DDL son acciones separadas. Esta implementación solo actualiza la fuente interna: no se publicó, no se instaló el esquema productivo y no se modificaron los datos reales.

## Reversión

El rollback del código puede mantener las columnas añadidas: la versión previa las ignora y `NULL` no cambia el comportamiento de los registros. No borrar columnas ni modificar el ledger para revertir el código. La actualización no cambia datos de negocio. Si una instalación de esquema falla, el lote D1 revierte atómicamente; si el lote de marcador falla luego del DDL, el instalador puede reintentarse tras inspeccionar el estado. Seguir también `UPGRADE_AND_ROLLBACK.md` y `SITES_MCP_SCHEMA_INSTALL.md`.

## Pruebas añadidas

- Proyección completa/conservadora, confianza fija y variable, registros sin clasificar, parcialidades, recibos confirmados, gastos, centavos DOP y falta de doble conteo.
- Vencimientos atrasados, pagos, cancelaciones, detenciones y fecha futura fuera del mes actual.
- Cálculo puro que no muta el estado financiero.
- Persistencia de la clasificación vía acciones financieras MCP, auditoría del cambio, nulabilidad y exclusión del campo en obligaciones de gasto.
- Instalador de esquema: columnas aditivas de obligación/staging, compatibilidad de Site fase 2 y preservación de datos.
