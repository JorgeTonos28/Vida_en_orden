# Procedimiento de facturas con ChatGPT y MCP

El Site no implementa OCR ni almacena imágenes. ChatGPT interpreta la imagen que el usuario comparte en la conversación y usa MCP para consultar el catálogo y preparar una propuesta revisable.

## Flujo operativo

1. El usuario comparte en ChatGPT una fotografía legible de la factura y pide conciliarla con Compras.
2. ChatGPT transcribe establecimiento/sucursal, fecha, moneda, identificador visible, subtotal, descuentos, impuestos, total y líneas visibles. Conserva cada texto abreviado literalmente y señala lo ilegible como desconocido.
3. Por cada línea, consulta `find_shopping_receipt_candidates` con el texto original, establecimiento y contexto conocido. Puede complementar con `search_shopping_catalog`, `get_shopping_price_history` y el historial de compras disponible en listas/sesiones.
4. MCP devuelve candidatos fuzzy, evidencia, presentación y confianza; no confirma una asociación ambigua. Si hay varios candidatos o faltan presentación/cantidad, ChatGPT los presenta con su motivo y solicita confirmación.
5. ChatGPT propone producto, variante, presentación, cantidad, precio, descuento e impuesto de cada línea. No deduce tasa legal, exención, precio vigente ni producto para completar huecos. El impuesto de encabezado no se distribuye entre líneas sin desglose confirmado.
6. Compara subtotales de líneas con subtotal/total de encabezado; informa diferencias, redondeo, líneas repetidas y discrepancias de cantidad. Una línea no identificada permanece pendiente.
7. Solo tras confirmación del usuario, prepara `shopping.receipt.prepare` y, según corresponda, `shopping.receipt.line.resolve`, corrección de precio, reconciliación y vínculo financiero. Los cambios se validan por el motor de propuestas.
8. La autorización de ejecución se hace con el mecanismo WebAuthn existente y el alcance/riesgo que aplique. Una confirmación escrita en el chat no es firma.
9. Tras aprobar, se ejecuta por la puerta MCP oficial con idempotencia. `get_shopping_reconciliation` permite verificar líneas, diferencias, pagos vinculados y estado.
10. Si hay una transacción de gasto ya registrada, se vincula solo esa transacción. Una factura o artículo marcado comprado no crea otro gasto; múltiples pagos pueden vincularse como movimientos existentes. No se cambia saldo, presupuesto, obligación o reserva por el hecho de conciliar.

## Resultado y controles

La factura retiene el texto original de cada línea para auditoría. Las coincidencias múltiples o de baja confianza requieren confirmación. Una factura duplicada se contrasta mediante huella/identificador y no se vuelve a ejecutar por reintento. Las diferencias de conciliación no se esconden ni se ajustan automáticamente. El resultado expone subtotal, descuento, impuesto real conocido, total facturado, total vinculado como pagado y diferencia.

La API MCP no espera una imagen ni sube archivos; `imageStored` es falso. El sitio no persiste la foto por defecto. Para publicar evidencia o introducir datos reales en producción se requiere el flujo de autorización correspondiente.
