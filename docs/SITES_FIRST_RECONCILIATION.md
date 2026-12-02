# Reconciliación GitHub, Sites y producción

## Corte verificado · 2 de diciembre de 2026

- GitHub `main` está en `24d878751dd411be820f3d50f4d1f05b72027cd0`; PR #49 se fusionó y el CI posterior al merge (run `46761053000`) pasó completo, sin pasos omitidos.
- La comparación parte de la última base anterior reconciliada `a9876ae26cc045da1be91b03116533633882a027`, la fuente interna de Sites abierta oficialmente y el `main` vigente. Los cambios descritos aquí siguen en el checkout local porque el helper no confirmó un nuevo guardado remoto.
- De los 38 archivos incluidos en PR #49, 32 ya coincidían. Los seis ajustes restantes se incorporaron a la fuente interna: navegación de autorización mediante `next/link` en dos archivos, conversión del booleano nullable a entero antes del binding D1, actualización de `ws` a `8.23.1`, actualización de `terser` a `5.51.4` y limpieza de una línea final adicional en `lib/finance-projection.ts`.
- Se revisaron las seis divergencias documentales anteriores (`DEVELOPMENT_PROGRESS`, `MCP_CURRENT_STATE`, `MCP_FINAL_ACCEPTANCE_2026-11-30`, `PENDIENTES`, `ROADMAP` y este archivo). Sus bitácoras y cortes históricos se preservaron; el checkout de trabajo actualiza encabezados y enlaces para que no presenten v68/v15 ni los estados de noviembre como vigentes.

## Producción y esquema

La versión activa continúa en v71, con deployment exitoso. La UI productiva mostró el indicador «Después de ingresos», el escenario completo y el conservador en Resumen e Informes. Al desactivar «Incluir ingresos inciertos», cambió el escenario y se excluyó el ingreso incierto pendiente; al restaurarlo volvió «Proyección completa». Los gastos por categoría y el resto de indicadores no cambiaron al alternar escenarios. Se verificaron también calendario, tareas y navegación.

El diagnóstico autenticado de `/admin/mcp-schema` reportó manifiesto 16, esquema compatible y listo, ningún objeto faltante ni conflicto. La inspección cubre la estructura del manifiesto, incluidas ambas columnas `income_reliable` con tipo y nulabilidad compatibles. Las ocho clasificaciones productivas se conservaron: cuatro confiables y cuatro inciertas. No se ejecutó la migración canónica 0016, DDL, ni otra escritura o alteración de datos de negocio. El instalador no consulta ni cambia `d1_migrations`; por eso el estado del historial nativo de migraciones se deja como no verificado, aunque la estructura y el marcador del manifiesto estén listos.

La salud MCP confirmó esquema y metadatos listos, release coincidente, ejecución preparada, R1/R2 activa y cero problemas de referencias. La audiencia sigue owner-only y el binding sigue siendo `DB`; no se tocó configuración productiva ni autorización.

## Diferencias intencionales y límites

- Los ajustes de compatibilidad quedaron en el checkout local de Sites y aún no están confirmados en la fuente remota ni en el artefacto v71. La proyección completa/conservadora y la clasificación de ingresos ya estaban operativas y fueron comprobadas en v71; esos ajustes no se consideraron necesarios para el funcionamiento. No se guardó ni desplegó otra versión.
- Los valores de configuración, SHA/artefacto internos, datos financieros y el registro `.openai/sites-sync-state.json` permanecen privados. El repositorio compartido conserva solo evidencia saneada.
- La actualización de documentación compartida se prepara en un único PR contra el `main` vigente. Este PR no cambia ni despliega el Site. El guardado de la fuente interna y del registro privado permanece pendiente porque el empaquetado oficial requiere una salida `dist` y no se generó una reconstrucción en este cierre.

## Trazabilidad previa

El corte previo documentó PR #33/#34 y la versión v63. Ese relato conserva la secuencia histórica del cierre de noviembre; no describe el estado actual. La ficha privada registra la comparación por archivo, la fuente remota, el deployment y los estados separados de sincronización y publicación.
