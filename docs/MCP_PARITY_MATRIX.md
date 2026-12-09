# Matriz de paridad MCP

## Estado vigente · 9 de diciembre de 2026

El código MCP de la fuente productiva v84 se sincroniza con GitHub mediante el PR #61. La acción `finance.transaction.reclassify` forma parte del catálogo de propuestas y usa la autorización existente. La versión activa y el estado WebAuthn no se derivan de esta matriz. No se realizan escrituras financieras al sincronizar.

Los casos y estados operativos de las secciones fechadas más abajo son evidencia histórica de sus respectivos cortes; no describen el runtime actual. El estado de los issues #51 y #54 permanece abierto y separado de esta sincronización.


## Suplemento Sites-first · 2026-12-04

La matriz fechada más abajo describe el código público de GitHub y conserva su corte histórico. La matriz histórica describe la cobertura de contratos MCP en el corte fechado a continuación; no certifica la publicación actual ni grants activos.

Esta matriz describe el código vigente en GitHub y distingue la superficie MCP, las acciones internas y los flujos de la interfaz. La instalación privada del propietario mantiene su propio esquema y configuración; no se deben deducir desde este archivo.

## Herramientas expuestas

| Superficie | Cantidad | Estado/evidencia |
|---|---:|---|
| Herramientas base de lectura | 31 | Integradas. Consultas tipadas con identidad y scope, límites y paginación. Incluye tareas, relaciones, calendario, áreas, proyectos, cuentas, finanzas, obligaciones, metas, presupuesto, auditoría, configuración, referencias y búsqueda. |
| Herramientas de propuestas | 11 | Opt-in por configuración. Preparación en staging, revisión/cancelación, estado, aprobación, ejecución, recibo, salud y reversión no financiera. No existe herramienta de SQL ni bypass de WebAuthn. |
| Herramientas MCP anunciadas en el Site autenticado observado | 42 | 31 + 11. La respuesta de capacidades del plugin devolvió este conjunto. |
| Lecturas ampliadas opt-in | 2 | No se anunciaban en el plugin observado. Ver abajo. |
| Todas las herramientas si se habilitan ambas opciones | 44 | Conteo de código, no estado actual de producción. |

## Catálogo de acciones

El registro contiene exactamente 45 acciones internas: 19 de fases 4 y 26 de fase 5. El test `tests/mcp-business-roundtrip.test.ts` compara la cobertura contra las claves del registro y ejercita las 45 operaciones en 57 ejecuciones sintéticas entre SQLite y D1/workerd local.

### No financieras · 19

`task.create`, `task.update`, `task.duplicate`, `task.archive`, `task.complete`, `task.delete`, `task.reorder`, `task.context`, `journal.create`, `journal.update`, `journal.delete`, `workspace.update`, `area.create`, `area.update`, `project.create`, `project.update`, `event.create`, `event.update`, `event.cancel`.

La reversión no financiera se deriva de un recibo previo y prepara otra propuesta. No permite revertir finanzas ni acepta tablas/patches del llamador.

### Financieras · 26

`finance.account.create`, `finance.account.update`, `finance.account.archive`, `finance.category.create`, `finance.category.update`, `finance.category.delete`, `finance.transaction.create`, `finance.transaction.update_amount`, `finance.transaction.void`, `finance.budget.set`, `finance.budget.update`, `finance.budget.addition.create`, `finance.budget.delete`, `finance.obligation.create`, `finance.obligation.update`, `finance.obligation.stop`, `finance.obligation.reactivate`, `finance.obligation.pay`, `finance.goal.create`, `finance.goal.update`, `finance.goal.contribute`, `finance.goal.entry.update`, `finance.goal.entry.revert`, `finance.settings.update`, `task.movement.create`, `task.movement.delete`.

El motor mantiene centavos enteros, validación de referencias, comisiones/transferencias, reservas, auditoría e idempotencia. La matriz de aceptación detalla variantes y nivel de evidencia.

## Lecturas ampliadas

- `inspect_attachment_context`: acepta texto, CSV o JSON acotado; marca el contenido como no confiable, calcula una huella y no prepara ni aprueba operaciones. No recibe binarios, PDF, URLs, OCR ni verifica autenticidad del documento. Las alertas de instrucciones son auxiliares; la garantía principal es que esta herramienta no ejecuta acciones.
- `get_financial_integrity_report`: compara cuentas, presupuesto/compromisos y flujos del libro de la aplicación; limita la lectura a 500 cuentas y detecta cambios durante el informe. No consulta un banco externo ni repara datos.

Ambas herramientas se habilitan por una bandera privada de lectura ampliada. No están incluidas en el plugin observado y no se proponen para activación automática.

## Límites deliberados

- No existe CRUD MCP directo, importación/restauración ni SQL arbitrario.
- No se soportan conciliación bancaria externa, transacciones partidas, CRUD de conceptos, multimoneda, PDF/OCR o carga directa de archivos.
- La interfaz web incluye otras vistas y flujos; no se declara equivalencia total entre interfaz, herramientas y acciones del catálogo.
- Suite sintética aprobada no equivale a aceptación productiva individual. Históricamente se reportaron operaciones reales seleccionadas de tareas y finanzas; R3 permanece reservado a una operación real que el propietario indique.

Ver [matriz por operación](OPERATION_ACCEPTANCE_MATRIX.md), [estado actual](MCP_CURRENT_STATE.md) e [informe final](MCP_FINAL_ACCEPTANCE_2026-11-30.md).
