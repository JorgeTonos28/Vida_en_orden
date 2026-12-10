# Issue #38 · Proyecciones conservadoras de ingresos

## Aceptación productiva · 2 de diciembre de 2026

- PR #49 se fusionó en GitHub `main` como `24d878751dd411be820f3d50f4d1f05b72027cd0`; el CI posterior al merge (run `46761053000`) pasó completo.
- En el Site productivo v71 se comprobó el selector en Finanzas > Resumen y Finanzas > Reportes. Ambas pantallas muestran «Proyección completa» por defecto; al desactivarlo muestran «Escenario conservador» y el total excluido. En el escenario conservador se excluye solo el remanente pendiente incierto/no clasificado, mientras los cobros confirmados y los gastos se mantienen. El control se restauró al estado completo.
- El estado del selector se comparte entre Resumen e Informes mediante `localStorage` del navegador; no se guarda en D1 ni se sincroniza entre dispositivos o perfiles. Sin almacenamiento local vuelve al escenario completo al iniciar.
- La lectura de las obligaciones de ingreso devolvió ocho clasificaciones: cuatro confiables, cuatro inciertas y cero sin clasificar. No se reclasificó ni modificó ninguna obligación.
- `/admin/mcp-schema` confirmó el manifiesto v16 compatible y listo, sin objetos faltantes ni conflictos. Eso confirma ambas columnas nullable `income_reliable` conforme al manifiesto. La migración canónica 0016 no se ejecutó en este cierre; no se modificó el ledger nativo, cuyo historial exacto no fue inspeccionado por el instalador.
- La UI conservó los indicadores de presupuesto y reservas al cambiar de escenario; no se escribieron movimientos, presupuestos, obligaciones ni filas reales. El calendario, tareas y navegación cargaron correctamente.
- Issue #38 está cerrada como completada con evidencia de UI productiva, inspección administrativa y CI. La interfaz fue comprobada en escritorio; las reglas responsive se inspeccionaron en código, sin una prueba en dispositivo móvil.

## Alcance implementado

- Cada obligación de ingreso admite una clasificación: confiable, incierta o por clasificar. La clasificación es independiente de la modalidad fija/variable.
- En registros previos a la clasificación, `income_reliable = NULL` representa «por clasificar»; no se infiere la confianza a partir de importes, pagos, frecuencia o categoría. El propietario puede clasificar cada obligación de forma explícita.
- El resumen financiero y los informes comparten `calculateProjectionScenario`, con el selector «Incluir ingresos inciertos».
- La opción está activada por defecto para conservar la proyección previa. Desactivarla excluye del flujo futuro únicamente el saldo pendiente de ingresos inciertos y no clasificados. Los ingresos confiables, cobros ya registrados, gastos, reservas y presupuesto no cambian.
- La interfaz muestra el escenario activo, la suma excluida y el saldo proyectado resultante. Las obligaciones no clasificadas con vencimientos abiertos ofrecen acceso a su edición.

## Reglas de cálculo

- Se proyecta `max(0, importe esperado − importe cobrado/pagado)` para cada vencimiento pendiente o parcial.
- Los pagos y cobros confirmados registrados hasta hoy ya forman parte del saldo líquido y no se vuelven a agregar. Un movimiento confirmado con fecha futura continúa en ambas proyecciones.
- Las obligaciones inactivas o detenidas respetan `stopped_from_month`; los vencimientos pagados o cancelados no se proyectan. Los vencimientos atrasados elegibles se muestran con fecha de hoy, siguiendo la regla previa del Site.
- Los gastos no cambian entre escenarios. El indicador «Después de ingresos» suma al disponible sin comprometer los ingresos pendientes con vencimiento hasta el mes seleccionado, incluyendo saldos atrasados de meses anteriores, y siempre utiliza el escenario completo. El ingreso ya recibido sigue reflejado en el saldo líquido.
- Los vencimientos atrasados se asumen cobrables durante el mes consultado solo para calcular disponibilidad proyectada. Su fecha original, ocurrencia y estado histórico no se trasladan ni duplican. Los vencimientos futuros posteriores al mes seleccionado no se agregan a este indicador.
- Las cantidades permanecen en centavos enteros (DOP). El cálculo es de solo lectura y no escribe ni altera movimientos, presupuestos, obligaciones, saldos o reservas.
- El horizonte coincide con las ocurrencias y los movimientos futuros ya entregados a la interfaz; no se aplica un límite adicional ni se recortan fechas lejanas.

## Recurrencia y preferencia

La clasificación se guarda en la obligación. Al editarla, se aplica a los vencimientos abiertos asociados y a los vencimientos recurrentes que se creen después. Cambiarla requiere una acción expresa en el formulario; los cobros registrados y su historial permanecen intactos. Los registros previos siguen por clasificar hasta que el usuario los revise.

La elección del selector se comparte entre Resumen, Finanzas e Informes mediante `localStorage` del navegador. No se guarda en D1 ni se sincroniza entre dispositivos o perfiles de navegador. Si el almacenamiento local no está disponible, el cambio solo se conserva durante la visita y el inicio vuelve a la proyección completa. El indicador global del encabezado «Después de ingresos» permanece siempre en el escenario completo, con independencia del selector.

## Corrección Sites-first del indicador de ingresos atrasados · 2 de diciembre de 2026

La fórmula anterior del indicador leía filas de `incomeBudgets` filtradas al mes exacto. Por eso ignoraba una ocurrencia pendiente cuyo vencimiento seguía en un mes anterior; cambiar su importe esperado no alteraba el indicador del mes actual. La corrección calcula el remanente desde las ocurrencias originales de ingreso con vencimiento hasta el mes consultado, aplicando confiabilidad, pagos parciales, estados pagado/cancelado y el mes efectivo de detención. Los importes permanecen en centavos y las fechas no cambian.

Resumen, el indicador compartido del encabezado, Finanzas, Reportes y sus comparaciones históricas usan esta regla común. Los lectores MCP existentes exponen las obligaciones y ocurrencias como datos de origen; no existe un indicador MCP «Después de ingresos» ni un contrato MCP separado que replicar. Las filas presupuestarias y agregados MCP siguen reflejando su mes de vencimiento original, sin convertirse en una cifra de disponibilidad con vencimientos trasladados.

Esta corrección se publicó en Sites v74 con el código `17cfb17b7d5383681bded648a14eadf4f7457e6b`. Pasaron las pruebas dirigidas de proyección/matemáticas financieras (18), dominio financiero MCP (19), lectura MCP (5), TypeScript y build. La verificación en producción confirmó que el indicador reacciona al escenario conservador y vuelve al completo al restaurar el selector. No se ejecutó DDL ni se alteraron datos de negocio. El release coincidió; la autorización WebAuthn R1/R2 de ese release no se reutiliza en releases posteriores.

## Indicador «Después de ingresos» fijo en escenario completo · Sites-first

El indicador debajo de «Disponible sin comprometer» en Resumen y Finanzas, incluido su valor comparativo histórico y el indicador compartido del encabezado, siempre suma todos los ingresos pendientes elegibles. No depende del selector «Incluir ingresos inciertos». El selector continúa cambiando únicamente las proyecciones de Finanzas y los informes, donde se presentan los escenarios completo y conservador. Así, el indicador conserva la lectura de disponibilidad completa y el selector sigue disponible para consultar el caso conservador en la proyección.

La regla se centraliza en `calculateAfterIncomeAvailabilityMinor`, que solicita explícitamente el escenario completo al cálculo de ingresos esperados; las mismas reglas de vencimientos atrasados, cobros parciales, cancelaciones y detenciones siguen aplicándose. La prueba dirigida comprueba que el indicador devuelve el importe completo aunque la proyección seleccionada sea conservadora. No requiere cambios de MCP, esquema ni D1.

La corrección se publicó en Sites v75 desde el commit `d5d35b99f3d89adf588926821057d0f73899d0d5`; v74 permanece disponible como rollback. En producción, al desactivar «Incluir ingresos inciertos», el rótulo y los valores de la proyección cambiaron a conservadores mientras «Después de ingresos» permaneció igual en el encabezado y en Finanzas. La preferencia se restauró al escenario completo. Pasaron las 18 pruebas financieras dirigidas, TypeScript y build; el paquete `existing-site-code-only` no contiene `drizzle/` ni SQL. No se modificaron D1 ni datos de negocio. El release coincide y el Worker está listo para MCP; las escrituras R1/R2 permanecen cerradas hasta renovar WebAuthn para v75.

## Esquema y autorización

La migración canónica `drizzle/0016_income_reliability.sql` agrega una columna entera nullable `income_reliable` a `finance_obligations` y `mcp_stage_finance_obligations`. La cadena de una instalación nueva incluye la migración. Para un Site existente, el paquete ordinario `existing-site-code-only` no ejecuta SQL; `/admin/mcp-schema` reconoce la adición declarada en el manifiesto versión 16.

Para instalaciones existentes, el instalador owner-only `/admin/mcp-schema` puede aplicar solo objetos fijos faltantes después de la inspección y la confirmación técnica requerida. En la producción de Vida en Orden, el diagnóstico actual ya informó el manifiesto 16 compatible y completo, por lo que no se envió POST ni se ejecutó DDL en este cierre. El instalador no consulta ni modifica `d1_migrations`: el estado listo del esquema no demuestra por sí solo que el archivo canónico 0016 se haya registrado en el historial nativo. No se modificaron datos reales.

## Reversión

El rollback del código puede mantener las columnas añadidas: la versión previa las ignora y `NULL` no cambia el comportamiento de los registros. No borrar columnas ni modificar el ledger para revertir el código. La actualización no cambia datos de negocio. Si una instalación de esquema falla, el lote D1 revierte atómicamente; si el lote de marcador falla luego del DDL, el instalador puede reintentarse tras inspeccionar el estado. Seguir también `UPGRADE_AND_ROLLBACK.md` y `SITES_MCP_SCHEMA_INSTALL.md`.

## Pruebas añadidas

- Proyección completa/conservadora, confianza fija y variable, registros sin clasificar, parcialidades, recibos confirmados, gastos, centavos DOP y falta de doble conteo.
- Remanentes atrasados de meses anteriores, cambios del importe esperado, cobros parciales/totales, cancelaciones, detenciones por mes y vencimientos futuros fuera del mes consultado.
- Cálculo puro que no muta el estado financiero.
- Persistencia de la clasificación vía acciones financieras MCP, auditoría del cambio, nulabilidad y exclusión del campo en obligaciones de gasto.
- Instalador de esquema: columnas aditivas de obligación/staging, compatibilidad de Site fase 2 y preservación de datos.
