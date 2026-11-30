# Vida en Orden · pendientes acordados

Este archivo es el registro persistente de decisiones y mejoras pospuestas. No implica que estén implementadas. Debe revisarse antes de iniciar una nueva fase para evitar perder acuerdos si el historial del chat no está disponible.

## Pendientes del cierre MCP · 30 de noviembre de 2026

- El PR #33 ya se fusionó en GitHub. Sus correcciones de código **no se declaran publicadas en Sites**. La política Sites-first se está armonizando en la documentación pública; la comparación literal de los cinco documentos de la fuente interna y la actualización de su registro privado se harán exclusivamente con la herramienta oficial de Sites al solicitar la reconciliación. No sobrescribir ediciones posteriores ni copiar manifiesto privado.
- Reconciliar, bajo orden explícita de sincronización Sites/GitHub, los cambios del PR de cierre con la fuente de Sites más reciente. Mantener su configuración privada, manifiesto de sincronización y modo `existing-site-code-only`; no publicar solo porque el PR se fusione.
- Completar aceptación humana solo cuando aplique: validación visual del Site y uso móvil/voz según disponibilidad de la plataforma; pruebas de host/cuotas si Sites expone métricas. No marcar resultados sin evidencia.
- Reservar cualquier prueba R3 productiva para una operación real que el propietario indique y apruebe mediante WebAuthn; no crear datos sintéticos en la D1 real.
- La limitación del respaldo lógico no integral permanece aceptada por el propietario y no bloquea por sí sola el cierre. No abrir otra investigación de exportación integral.

## Issues GitHub futuros no implementados

- [#29 — Evaluación de OpenAI Decisions API](https://github.com/JorgeTonos28/Vida_en_orden/issues/29): evaluar solo si existe beneficio medible en velocidad, precisión y costo; nunca sustituir reglas financieras deterministas ni aprobación humana.
- [#30 — Sincronización Google Calendar y recordatorios](https://github.com/JorgeTonos28/Vida_en_orden/issues/30): requiere diseño posterior de OAuth, sincronización, recordatorios y deduplicación.
- [#31 — Listas de supermercado](https://github.com/JorgeTonos28/Vida_en_orden/issues/31): alcance funcional pendiente de definición del propietario.

Las issues #13 y #15 siguen abiertas. #15 tiene evidencia de QA nueva en un comentario de cierre, pero no se cerró; #13 corresponde a un ensayo de Site de desarrollo y migración anterior, no a una aprobación automática de la producción actual. PR #24 sigue abierto, no mergeable y basado en un SHA anterior; su contenido es documental y no se incluye ni se fusiona en este sprint.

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
