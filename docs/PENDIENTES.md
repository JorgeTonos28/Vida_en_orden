# Vida en Orden · pendientes acordados

Este archivo es el registro persistente de decisiones y mejoras pospuestas. No implica que estén implementadas. Debe revisarse antes de iniciar una nueva fase para evitar perder acuerdos si el historial del chat no está disponible.

## Cierre de reconciliación y issue #38 · 2 de diciembre de 2026

- GitHub `main` está en `24d878751dd411be820f3d50f4d1f05b72027cd0`; PR #49 se fusionó y su CI posterior al merge pasó. El Site productivo permanece en v71; los ajustes de compatibilidad de #49 y el registro privado ya están guardados en la fuente remota.
- La proyección completa/conservadora fue verificada en Resumen e Informes, el manifiesto v16 está listo y compatible, y las ocho clasificaciones de ingresos se conservaron. No se ejecutó 0016 ni se modificaron datos reales, el ledger, D1, configuración o autorización.
- Issue #38 se cerró como completada después de añadir al issue la evidencia de CI, UI productiva y esquema compatible. No se probó en un dispositivo móvil durante este cierre.
- La documentación compartida de este corte está en el PR #50, con CI aprobado y pendiente de revisión/merge. Mantener `.openai/sites-sync-state.json`, `.openai/hosting.json`, los datos reales y la configuración privada fuera de GitHub. El registro remoto de Sites conserva hashes y artefactos internos.
- La validación visual de Resumen/Informes, calendario, tareas y navegación ya se realizó para este cierre. No afirmar pruebas productivas de escritura, R3, dispositivos/voz o cuotas del host que no se ejecutaron.
- La limitación del respaldo lógico no integral permanece aceptada por el propietario y no bloquea por sí sola el cierre. No abrir otra investigación de exportación integral.

## Issues GitHub futuros no implementados

- [#29 — Evaluación de OpenAI Decisions API](https://github.com/JorgeTonos28/Vida_en_orden/issues/29): evaluar solo si existe beneficio medible en velocidad, precisión y costo; nunca sustituir reglas financieras deterministas ni aprobación humana.
- [#30 — Sincronización Google Calendar y recordatorios](https://github.com/JorgeTonos28/Vida_en_orden/issues/30): requiere diseño posterior de OAuth, sincronización, recordatorios y deduplicación.
- [#31 — Listas de supermercado](https://github.com/JorgeTonos28/Vida_en_orden/issues/31): alcance funcional pendiente de definición del propietario.

Las issues y PR ajenos a este cierre no se modificaron. Los estados históricos de #13, #15 y #24 requieren consulta directa antes de tomar otra acción; no son un bloqueo de esta reconciliación.

## Metas de ahorro

- Calcular automáticamente el aporte sugerido según monto faltante y fecha objetivo.
- Permitir aportes automáticos mensuales con monto, día, inicio, pausa, “omitir este mes” y reversión auditada.
- Mantener por ahora la fecha del aporte manual como la fecha actual; posteriormente evaluar selección de fecha o mes.
- Evaluar transferencias reales entre cuentas para separar físicamente el ahorro, además de la reserva contable.
- Diseñar alertas de atraso y ritmo de ahorro respecto de la fecha objetivo.

## Espacios personales y compartidos

- Cada usuario podrá tener tareas, áreas y proyectos propios.
- Mantener espacios compartidos visibles para sus integrantes.
- Selector entre entorno personal, cada entorno compartido y una vista general.
- Resumen, tareas, planificación, proyectos, presupuesto y bitácora deben respetar el entorno seleccionado.
- La vista general combinará información sin ocultar su procedencia.
- Definir invitaciones, roles, permisos de edición y propiedad de listas.

## Planificación y automatización

- Evaluar notificaciones y recordatorios de tareas, eventos, obligaciones y metas.
- Mejorar la detección de solapamientos y la planificación de capacidad diaria.
- Evaluar recurrencias adicionales y excepciones individuales en eventos y tareas.

## Finanzas e inteligencia asistida

- Carga de facturas y recibos con extracción, categorización y propuesta de movimiento antes de confirmar.
- Reportería histórica por concepto, categoría, proyecto, tarea, obligación y meta.
- Reglas inteligentes de categorización reutilizando el catálogo de conceptos.
- Revisar escenarios multimoneda y conciliación bancaria cuando el alcance lo justifique.

## Principios que no deben romperse

- No duplicar compromisos entre presupuesto, obligaciones y metas.
- El gasto real sólo nace de una transacción confirmada.
- Toda reversión debe conservar trazabilidad.
- Los cálculos financieros deben permanecer en centavos enteros y derivarse de registros base.
- Las obligaciones recurrentes permanecen con el comportamiento actual: el siguiente vencimiento se crea al completar el anterior.
