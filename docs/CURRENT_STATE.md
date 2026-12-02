# Estado actual reproducible

Actualizado el 2 de diciembre de 2026. Esta guía describe el estado público comprobable. La fuente de Sites, su configuración, hashes de artefactos y datos reales se mantienen en la ficha privada `.openai/sites-sync-state.json`.

## GitHub y fuente de Sites

- GitHub `main` está en `24d878751dd411be820f3d50f4d1f05b72027cd0`. PR #49 está fusionado y su CI de `main` terminó correctamente en el run `46761053000`, con todos los pasos aprobados y ninguno omitido.
- La fuente remota interna y el registro privado se guardaron con el helper oficial de Sites y se verificaron al reabrir la fuente. El código y los documentos quedaron guardados sin guardar otra versión ni desplegar.
- Los seis ajustes de compatibilidad de PR #49 están en GitHub `main` y en la fuente interna: navegación con `next/link`, binding booleano nullable como entero, actualizaciones de `ws`/`terser` y ajustes del lockfile; la diferencia en `lib/finance-projection.ts` era solo un salto de línea.
- Las seis divergencias documentales anteriores se conservaron como historial y se armonizaron con el estado operativo, sin copiar encima del contenido histórico más completo de Sites.

## Site productivo y esquema

- La versión productiva vigente sigue siendo v71 y su deployment figura como exitoso. Se conservan la audiencia owner-only y el binding privado `DB`; en este cierre no se guardó otra versión ni se desplegó.
- El diagnóstico autenticado de `/admin/mcp-schema` informa manifiesto 16, `ready=true`, `compatible=true`, sin objetos faltantes ni conflictos. Eso confirma la estructura requerida por el manifiesto, incluidas las columnas nullable `income_reliable` en `finance_obligations` y `mcp_stage_finance_obligations`.
- La migración canónica `0016_income_reliability.sql` permanece versionada para instalaciones nuevas. Este cierre no la ejecutó ni modificó `d1_migrations`; el estado de ese historial nativo no se infiere del marcador del instalador.
- Las ocho obligaciones de ingreso conservan sus clasificaciones: cuatro confiables y cuatro inciertas; ninguna está sin clasificar. No se alteraron obligaciones, movimientos, presupuestos, saldos ni otra fila de negocio.

## MCP y verificación funcional

- La salud MCP confirmó coincidencia de release, esquema y metadatos listos, ejecución productiva preparada, autorización WebAuthn R1/R2 vigente y escrituras habilitadas. No se modificaron compuertas, credenciales productivas, permisos ni configuración. Para guardar la fuente se utilizó una credencial temporal de escritura del repositorio emitida por Sites; no se almacenó ni se aplicó al runtime.
- La validación de referencias devolvió cero incidencias. La lectura productiva de Resumen y Reportes mostró ambos escenarios; el escenario conservador excluyó solo ingresos inciertos pendientes y mantuvo cobros confirmados, gastos y reservas. Se restauró el selector a «Incluir ingresos inciertos» activado.
- La UI de planificación, calendario, tareas y navegación cargó correctamente. La prueba fue de lectura; no se crearon datos sintéticos ni se realizaron escrituras productivas.
- Las correcciones de compatibilidad de PR #49 están en GitHub `main` y en el checkout local de reconciliación, pero no forman parte del artefacto v71. La funcionalidad de proyecciones ya estaba operativa en v71; no se generó un release nuevo por ajustes de navegación, empaquetado o dependencias. Una publicación posterior requeriría la autorización WebAuthn correspondiente.

## Issues y cambios públicos pendientes

- Issue #38 está cerrada como completada después de publicar la evidencia de aceptación en GitHub. La comprobación de interfaz se hizo en escritorio; la compatibilidad móvil se revisó en las reglas responsive, sin sesión en dispositivo móvil.
- La actualización de documentación compartida se encuentra en el PR #50, con CI aprobado y pendiente de revisión/merge humano. No modifica el deployment de Sites.
- Las decisiones de merge y cambios futuros de producción siguen los controles descritos en `AGENTS.md`, `DEPLOYMENT.md` y `SITES_GITHUB_SYNC.md`.
