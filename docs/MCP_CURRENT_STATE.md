# Estado actual del MCP

## Candidato Sites-first: proyección financiera diaria · 2026-12-04

La fuente privada incorpora `get_financial_day_projection` como lectura base adicional. Usa el motor compartido de Finanzas/Planificación, requiere una fecha y acepta escenario y límite de detalle. Las respuestas incluyen métricas, compromisos, vencimientos de ingreso, flujo de caja y señales de datos históricos insuficientes. La consulta se limita al propietario autenticado y no escribe.

El catálogo del código fuente cuenta con 32 lecturas base. No se añadió esquema ni DDL. La operación aún no aparece en la conexión MCP productiva: se activará al publicar una nueva versión con autorización del propietario. La versión productiva vigente continúa siendo v79; no cambió el pin, el grant WebAuthn, D1 ni el comportamiento de las herramientas existentes. GitHub sigue pendiente de sincronización.

## Publicación Sites-first del issue #52 · 2026-12-04 · v78 (histórica)

La fuente privada final del código fue `0d0c8391dbd5d9d651c37b3239c24200a1cd9cd7`, publicada como v78; v77 se conserva para rollback. El MCP productivo tiene esquema v18 y metadatos listos, `releaseMatches=true` y `productionExecutionReady=true`. El pin coincide con el release, pero la autorización R1/R2 de v77 ya no es válida para v78: `renewalRequired=true` y `businessWritesEnabled=false` hasta una renovación WebAuthn personal.

`finance.transaction.reclassify` está disponible como `kind` del catálogo de propuestas dentro de la herramienta MCP existente `prepare_change_plan`; no añade un método a `tools/list`. Una preparación productiva con IDs sintéticos inexistentes fue reconocida y respondió `reference_not_found`; staging permaneció en cero. No se preparó ni ejecutó una reclasificación real. El servicio y `/api/action` rechazan ejecutar la acción fuera del motor de propuestas. La interfaz conserva su ruta financiera existente.

La comprobación de publicación incluyó 8/8 pruebas específicas de #52, 8/8 regresiones #39/#44, 14/14 financieras, 234/234 MCP, TypeScript, manifiesto v18, build y `verify:worker` en loopback sintético. No se ejecutaron migraciones ni escrituras financieras productivas. Para habilitar futuras ejecuciones R1/R2, el propietario debe renovar WebAuthn en v78.

## Estado operativo verificado · 2 de diciembre de 2026

La conexión autenticada confirmó en el Site productivo: esquema y metadatos listos; release coincidente; ejecución productiva preparada; autorización temporal WebAuthn R1/R2 vigente; escrituras habilitadas; y cero incidencias de referencias. El diagnóstico administrativo devolvió manifiesto 16 listo/compatible. La clasificación actual de ingresos conserva ocho registros, cuatro confiables y cuatro inciertos. No hubo escrituras de negocio ni cambios de configuración productiva durante este cierre. Para guardar la fuente remota se usó una credencial temporal de escritura emitida por el helper oficial de Sites; no se almacenó ni se aplicó al runtime.

El deployment activo sigue en v71. La UI productiva mostró el control de ingresos inciertos y las etiquetas completa/conservadora en Resumen e Informes; el cambio afectó el saldo proyectado, no el presupuesto ni los gastos. El selector fue restaurado a completo.

No se ejecutó la migración canónica 0016. El instalador no consulta ni cambia `d1_migrations`; la verificación del manifiesto no se presenta como prueba del estado del ledger nativo. Los SHAs del release, artefacto, instalación y configuración exacta están solo en el registro privado.

## Snapshot histórico · 30 de noviembre de 2026

Este corte describe la situación registrada antes de PR #49 y de la publicación v71; los valores v15/v68 y los pendientes de publicación que siguen abajo son históricos, no el estado operativo actual.

Este archivo describe el código versionado, no configura una instalación. El Site original tiene una D1 real y conserva sus propios datos, políticas y secretos; esos valores se consultan únicamente por mecanismos privados autenticados.

### Superficies y conteos

- 31 herramientas base de lectura.
- 11 herramientas de propuestas: preparar/revisar/cancelar, consultar, aprobación y recibo, salud y reversión no financiera.
- 42 herramientas anunciadas cuando propuestas están habilitadas, como en el plugin autenticado observado.
- 2 lecturas adicionales opt-in no anunciadas en ese plugin: `inspect_attachment_context` y `get_financial_integrity_report`.
- 45 operaciones internas del catálogo: 19 no financieras y 26 financieras. Cada una se compara con el conjunto realmente probado para que una nueva acción sin cobertura haga fallar la suite.

Las herramientas, las operaciones del catálogo y las funciones de la interfaz son superficies diferentes. La interfaz contiene flujos que no tienen equivalencia MCP, y la lista de herramientas no representa el número de acciones internas.

### Estado observado del Site

La conexión oficial autenticada, consultada antes de esta reconciliación, reconoció al propietario, informó 42 herramientas, `schemaReady=true`, metadatos de runtime v1, staging vacío, autorización temporal R1/R2 activa y cero incidencias de referencias. El manifiesto privado registra esquema MCP v15. El estado efectivo de escritura se informó habilitado para el release entonces activo; no se cambiaron compuertas ni se ejecutaron operaciones de negocio durante esta reconciliación. Las correcciones de #33 ahora presentes en la fuente de Sites no están publicadas, por lo que no se atribuye a ellas esa observación de runtime.

Las cifras internas, el release SHA, identificadores de instalación, URL y configuración exacta permanecen fuera del repositorio. GitHub no es evidencia suficiente para inferir el estado operativo de D1.

### Autorización y ejecución

- El riesgo se deriva en servidor desde acciones validadas, cambios y efecto financiero. El umbral provisional de RD$50,000 se aplica por propuesta; no agrega varias propuestas R2.
- R1/R2 usan autorización WebAuthn del propietario de duración fija de cinco días, limitada a propietario, instalación, origen, release y digest de catálogo.
- R3 requiere WebAuthn por propuesta, revisión y digest exactos, con ejecución antes de 60 segundos desde `approved_at`.
- La emisión temporal y la aprobación individual son mecanismos distintos. Los recibos deben informar cuál se usó; no asignan una firma por propuesta a las ejecuciones R1/R2.
- La ejecución revalida autorización, credenciales, riesgo, estado, referencias y digest en el camino de commit; conserva D1 batch atómico, auditoría e idempotencia.
- Los defaults de código permanecen cerrados y no se usa el perfil QA sintético en producción.

### Limitaciones

- Las 45 operaciones están probadas en SQLite aislado y D1/workerd local; no se afirma una aceptación alojada individual de las 45.
- El plugin confirma operaciones reales seleccionadas de tarea/finanzas en el historial del propietario. No se ejecuta R3 productivo sin una operación real específicamente indicada.
- Los adjuntos se interpretan solo si el modelo proporciona texto/CSV/JSON de hasta 32 KiB. No hay descarga, parsing de PDF, OCR, validación de autenticidad ni ejecución de instrucciones.
- El informe de integridad compara vistas del libro de la aplicación y no verifica extractos bancarios. Su lectura está limitada a 500 cuentas; devuelve inconsistencia o resultado parcial si cambian datos o se supera el límite.
- La disponibilidad de cuotas/telemetría del host y los modos ChatGPT móvil/voz no queda demostrada por pruebas de repositorio.
- El respaldo lógico aceptado por el propietario no es un snapshot integral; el detalle permanece en el registro privado de recuperación.

Los informes y matrices históricos conservan su fecha y evidencia. Consulta [CURRENT_STATE](CURRENT_STATE.md), [MCP_FINAL_ACCEPTANCE_2026-11-30](MCP_FINAL_ACCEPTANCE_2026-11-30.md) y [OPERATION_ACCEPTANCE_MATRIX](OPERATION_ACCEPTANCE_MATRIX.md) para el corte actual.
