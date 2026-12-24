# Proyección financiera diaria

## Métricas y horizonte

`calculateFinanceAvailabilityAtDate` es el servicio compartido por Finanzas, Planificación y `get_financial_day_projection`.

| Métrica | Significado | Horizonte |
| --- | --- | --- |
| Saldo líquido confirmado | Saldo de cuentas líquidas al corte, calculado con movimientos confirmados y fechas aplicables. | Fecha consultada; los cortes históricos fallan cerrados si falta evidencia suficiente. |
| Disponible sin comprometer | Saldo líquido menos compromisos presupuestarios, reservas y colchón que siguen protegidos. | Mes completo de la fecha seleccionada. |
| Después de ingresos | Disponible sin comprometer más cobros pendientes elegibles hasta la fecha seleccionada. | Atrasos elegibles y vencimientos hasta ese día; escenario completo o conservador. |
| Flujo de caja proyectado | Saldo líquido actual más entradas y salidas previstas en orden cronológico. | Desde hoy hasta la fecha seleccionada; en una fecha pasada, solo saldo histórico confirmado reconstruible. |

La disponibilidad utiliza `calculateCommitments`, igual que el estado de la interfaz y el MCP. Las asignaciones y obligaciones se agrupan por categoría, espacio y concepto. Una asignación concreta solo cubre una obligación con el mismo vínculo explícito; una asignación sin concepto es un fondo general limitado a la misma categoría y espacio y se consume en orden determinista. La cobertura descontada no puede superar ni la obligación elegible ni el remanente asignado disponible. El gasto real ya reduce el saldo líquido y consume el sobre una sola vez; el pago de una obligación no genera una segunda deducción. Las contribuciones cubiertas por presupuesto, las reservas de metas, los compromisos fuera del sobre y el colchón siguen las reglas compartidas existentes.

Los estimados de tareas no participan en el saldo ni en compromisos. Solo una obligación, reserva o asignación financiera vigente representa un compromiso.

## Ocurrencias de ingreso

- `pending`: se incluye por su saldo esperado cuando vence hasta la fecha seleccionada.
- `partial`: se incluye únicamente por `max(0, esperado - cobrado)`.
- `paid` o `cancelled`: se cierra. Un pago menor que el esperado queda como diferencia histórica y no se vuelve a proyectar.
- El escenario completo incluye ingresos inciertos pendientes. El conservador excluye los no confiables; conserva los confiables y mantiene todos los gastos.
- El ingreso cobrado está en el saldo confirmado y no se suma otra vez.

La disponibilidad hipotética `Después de ingresos` no representa efectivo al cierre del día. El flujo de caja sí refleja el orden temporal de ingresos y salidas y puede mostrar una trayectoria de efectivo distinta.

## MCP

`get_financial_day_projection` es una herramienta MCP de solo lectura incluida en el candidato de fuente privada:

```json
{
  "date": "2027-01-05",
  "scenario": "conservative",
  "detail_limit": 25
}
```

`date` es obligatorio y debe ser una fecha real `YYYY-MM-DD`. `scenario` admite `complete` (predeterminado) o `conservative`. `detail_limit` admite 1–50 y limita cada lista explicativa; la salida informa conteos y truncamiento. El horizonte de compromiso se fija al mes completo de la fecha; no existe un parámetro redundante de horizonte.

La respuesta declara `scope: owner_private`, método `financial-day-v1`, zona operativa `America/Santo_Domingo`, moneda, corte, mes/horizonte presupuestario y escenario. Incluye importes enteros en unidad monetaria menor para saldo, compromisos, disponibilidad, ingresos, cobertura, reservas y flujo de caja. Las listas identifican vencimientos considerados, excluidos o cerrados, obligaciones de gasto, categorías y eventos de caja. Las fechas históricas con información insuficiente devuelven importes nulos y una razón; los límites de lectura excedidos devuelven error tipado sin aproximar el cálculo.

El servicio consulta exclusivamente filas privadas del propietario autenticado. No escribe datos y no requiere cambios de esquema. La herramienta está implementada y probada localmente; se activará en el catálogo del Site productivo después de una publicación autorizada.

## QA sintético

La matriz de regresión usa únicamente importes ficticios en unidades menores:

| Corte / escenario | Saldo confirmado | Compromiso mensual | Disponible | Ingreso pendiente hasta fecha | Después de ingresos | Caja proyectada |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 3 dic, completo | 95,000 | 15,000 | 80,000 | 0 | 80,000 | 95,000 |
| 4 dic, completo | 95,000 | 15,000 | 80,000 | 0 | 80,000 | 95,000 |
| 5 dic, completo | 95,000 | 15,000 | 80,000 | 15,000 | 95,000 | 95,000 |
| 5 dic, conservador | 95,000 | 15,000 | 80,000 | 10,000 | 90,000 | 90,000 |

La cartera sintética contiene una obligación parcialmente pagada con vencimiento el día 5, un ingreso confiable y uno incierto en esa fecha. La provisión completa permanece comprometida el día 3 y 4; el flujo fechado no incorpora cobros o pagos del día 5 antes de ese día. El escenario conservador excluye únicamente el ingreso incierto.
