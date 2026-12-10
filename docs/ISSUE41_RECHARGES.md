# Issue #41 — Recargas con impuesto configurable

## Estado Sites-first

La implementación se desarrolló desde la fuente interna de Sites, que tenía como base el commit `70356708b766a77cc249adcaa6abd673035c3fc6`, y quedó probada y guardada en la fuente privada mediante el helper oficial (commit de implementación `5c1b027a0e4d1a1436201213d7f39a3a398a4101`). **Estado final verificado el 2 de diciembre de 2026:** producción está en v72, con release de código `c708e6d16d7380b1d91a29980aaf5a95c890bd58` y deployment exitoso. El manifiesto v17 se instaló mediante `/admin/mcp-schema` con autorización del propietario; la comprobación final confirmó sus cuatro columnas y compatibilidad. WebAuthn R1/R2 se renovó para v72 y las compuertas MCP productivas están activas. La tasa independiente de recargas es 0.20 %. La comparación con el respaldo lógico anterior confirmó que las cuentas, movimientos, asignaciones presupuestarias, obligaciones y ocurrencias del propietario conservaron sus IDs y campos relevantes; las referencias no tienen errores. No se crearon movimientos de prueba en producción. La implementación sigue pendiente de sincronización con GitHub; no se modificaron ni cerraron el issue público, ramas o PR.

## Contabilización

- Una recarga se guarda como un único movimiento `expense` con método `recharge`, cuenta de origen bancaria/de ahorros y categoría de gasto obligatoria. No tiene cuenta destino, no es ingreso y no crea una cuenta ficticia.
- `amount_minor` conserva el principal, `recharge_tax_minor` conserva el impuesto/cargo de recarga efectivamente pagado y `fee_minor` conserva por separado una posible comisión bancaria.
- El débito de cuenta es principal + impuesto/cargo + comisión, una sola vez. El impuesto se imputa a la misma categoría que el principal; la comisión va a “Comisiones bancarias” si existe esa categoría y, si no, queda en la categoría elegida. Los presupuestos, reportes, saldos y proyecciones incluyen cada componente una sola vez.
- El informe y el CSV muestran principal, impuesto, comisión y débito conciliado. La edición conserva impuesto y comisión históricos cuando cambia el principal; corregir el impuesto requiere introducir el importe corregido. Anular conserva los componentes en auditoría y revierte el gasto.
- Se reutiliza `description` para el concepto libre existente. No se almacena número de teléfono. El alcance separado de concepto/detalle del issue #39 no forma parte de este cambio.

## Tasa y precisión

`recharge_tax_rate_bps` es independiente de las tarifas de transferencia y comienza en 20 puntos básicos (0.20 %) cuando se instala v17. La interfaz muestra el porcentaje y permite cero. El cambio de configuración afecta movimientos nuevos, no modifica registros anteriores. Se permite corregir el resultado manualmente antes de guardar.

## Ajuste de flujo de recarga

En la interfaz se captura primero el importe principal. Debajo, la comisión/cargo calculado aparece como vista previa automática con la tasa aplicada y el débito total, siguiendo el patrón visual de la comisión de transferencia. El ajuste manual se abre solo cuando se marca que el débito real fue distinto; otra comisión bancaria se agrega únicamente si se indica que el banco cobró un cargo separado. La contabilización y las columnas v17 no cambian.

Los importes se almacenan en centavos enteros. La tasa se guarda en puntos básicos y el cálculo utiliza aritmética entera con redondeo half-up explícito al centavo. No hay recargo mínimo ni una tarifa bancaria adicional implícita.

## Esquema v17 requerido

La operación no es segura en v16: el esquema actual no tiene columnas para guardar una tasa independiente ni el impuesto histórico de cada movimiento. El manifiesto v17 agrega únicamente:

| Tabla | Columna | Tipo | Inicialización |
|---|---|---|---|
| `finance_settings` | `recharge_tax_rate_bps` | `INTEGER NOT NULL` | `20` |
| `finance_transactions` | `recharge_tax_minor` | `INTEGER NOT NULL` | `0` |
| `mcp_stage_finance_settings` | `recharge_tax_rate_bps` | `INTEGER NOT NULL` | `20` |
| `mcp_stage_finance_transactions` | `recharge_tax_minor` | `INTEGER NOT NULL` | `0` |

La migración canónica `drizzle/0017_issue41_recharge_accounting.sql` contiene solo cuatro `ALTER TABLE ... ADD COLUMN` aditivos. La instalación en una D1 sintética v16 conservó un movimiento previo, asignó valores predeterminados y no creó ni alteró `d1_migrations`.

El instalador administrativo `/admin/mcp-schema` admite estas adiciones mediante el manifiesto fijo y valida tipos, nulabilidad y valores predeterminados. En esta instalación, el propietario autorizó e instaló las cuatro columnas. La lectura final confirmó `manifest_version=17`, el digest del manifiesto registrado y `rechargeSchemaReady=true`; no se repitió DDL ni se ejecutó una migración durante la verificación final. El release v72 usa el SHA indicado arriba y la autorización WebAuthn R1/R2 fue renovada para ese release. Cada futura publicación de Worker requerirá una autorización nueva ligada a su SHA exacto.

El motor de propuestas comprueba las cuatro columnas antes de crear staging. Si se publica código nuevo mientras la D1 todavía está en v16, MCP devuelve `migration_required` y no prepara ni modifica una propuesta financiera.

## Pruebas y rollback

La suite sintética cubre importe RD$1,000 al 0.20 %, tasa cero y 0.25 %, corrección manual, historial, precisión/redondeo, comisiones, saldo único, presupuesto, informe/CSV, MCP, auditoría, edición, anulación, permisos/referencias y preservación de un registro v16. Las verificaciones finales y su resultado se registran en `.openai/sites-sync-state.json`.

Para rollback después de una futura publicación, se vuelve al código de la versión anterior por el mecanismo oficial de Sites y se conservan las cuatro columnas aditivas y sus datos. No se ejecuta `DROP`, no se altera el ledger y no se revierte D1 automáticamente.
