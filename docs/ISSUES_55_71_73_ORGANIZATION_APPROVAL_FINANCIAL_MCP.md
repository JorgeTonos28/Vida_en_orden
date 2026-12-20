# Issues #55, #71 y #73 — organización, aprobaciones y lectura financiera MCP

## #73 — paridad financiera entre UI y MCP

`get_task` y `search_tasks` exponen el resumen financiero de la tarea a través del servicio de dominio compartido con la UI. Incluye período y clasificación, espacio, estimado, asignación vinculada elegible, cobertura efectiva, gasto ejecutado, remanentes, importe sin cobertura, desviación y estado/motivo de revisión. Los importes usan unidades menores de DOP; cero, desconocido y falta de autorización mantienen semánticas distintas. No se reconstruyen fórmulas en MCP.

## #55 — organización configurable

El módulo Tareas ofrece modos independientes de Prioridad estricta y Próximas acciones. Los perfiles conservan criterios activos, orden, dirección y tratamiento de valores desconocidos; el modo estricto usa precedencia lexicográfica y Próximas acciones usa reglas transparentes de viabilidad, sin puntuación opaca. El motor ordena cada grupo de hermanos y conserva el árbol. Considera dependencias, fechas, costo disponible bajo autorización y trabajo descendiente sin asumir que una tarea desconocida es fácil o ejecutable.

Los perfiles y favoritos de áreas/proyectos pertenecen al propietario autenticado. El orden se aplica antes de paginar y los favoritos siguen los filtros normales sin duplicar tareas. Las preferencias persistentes usan la tabla `home_user_preferences` introducida por la migración 0032.

## #71 — aprobaciones y propuestas

Configuración incluye «Aprobaciones y propuestas» con secciones separadas para R1/R2, propuestas R3 de negocio y estado/historial de instalación de esquema. Reutiliza el flujo WebAuthn y los motores oficiales; las revisiones históricas y caducadas son de solo lectura. El instalador de esquema existente no mantiene una cola persistente de propuestas: presenta un diagnóstico del manifiesto y registra instalaciones en la auditoría. El centro conserva esa limitación y enlaza al instalador oficial.

## Esquema y estado productivo

La migración 0032 crea únicamente `home_user_preferences(user_id, task_organization_json, updated_at)`. Es aditiva, sin backfill ni modificaciones a tareas, presupuestos, movimientos o asignaciones. Se validó con instalaciones y actualizaciones sintéticas.

La candidata Sites v109 está guardada y todavía no desplegada. Producción permanece en v108 con D1 v31; no se aplicó DDL ni se alteraron registros productivos. La instalación v32 requiere el flujo oficial de autorización del propietario. La aceptación funcional móvil y de escritorio queda pendiente del uso cotidiano.

## Validaciones locales de la candidata

MCP 286/286; recorrido D1/Workerd sintético con 102 operaciones y 135 ejecuciones; organización/preferencias y lecturas financieras dirigidas 19/19; finanzas 19/19; auditoría 4/4; recuperación 14/14; TypeScript, Worker/Sites y validación del esquema v32 aprobados. La prueba de upgrade/rollback/reintento se ejecutó únicamente sobre D1 sintética. ESLint terminó sin errores y mantuvo cuatro advertencias preexistentes.