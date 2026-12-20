# Actualización y reversión

## Estado de referencia

### Verificación vigente para #48/#59 — 11 de diciembre de 2026

El Site original continúa publicado en v87, owner-only, con D1 en el manifiesto v21. Los snapshots v89 (#48) y v91 (#59) se conservan sin deployment como versiones históricas, supersedidas por el ajuste actual en preparación. #56 sigue publicado y sincronizado mediante PR #63, abierto y pendiente de aceptación del propietario. La fuente vigente siempre se abre con el helper oficial de Sites.

Al 5 de diciembre de 2026, el propietario confirmó que Compras ya está publicado en Site v82 y que D1 v19 quedó instalado con el digest `0764be33a00a52dfd3d8c130639d11d54c8a34986c24c798a7fb847ea805ab94`. Las instrucciones posteriores a continuación son reglas generales; los párrafos históricos de v17/v18 y el candidato v19 describen estados previos y no deben leerse como estado vigente. Antes de otra operación productiva, verifica en vivo la versión, binding, esquema y release.

Para cambios de esquema o recuperación, lee primero `docs/MCP_BACKUP_RECOVERY.md`. El respaldo lógico JSON está aceptado como alternativa comprobada para cambios aditivos si no está disponible una exportación nativa; no es recuperación integral ni autorización para un restore destructivo.

## Regla por tipo de instalación

| Instalación | Procedimiento |
|---|---|
| Nueva | Mantén las migraciones canónicas completas de `drizzle/` y sigue la guía de instalación/bootstrap. |
| Site existente, cambio solo de código | Conserva el ledger nativo y usa `existing-site-code-only` más `scripts/package-existing-site-update.mjs`. El TAR no debe contener `drizzle/` ni SQL. No se ejecuta DDL ni migración. |
| Site existente, esquema MCP compatible que falta | Inspecciona el estado mediante `/admin/mcp-schema` con identidad/CSRF/origen correctos y autorización explícita del propietario. El instalador solo aplica DDL fijo faltante de su manifiesto. Código y esquema son acciones distintas. |
| Esquema personalizado, conflicto o migración de dominio necesaria | Detén el flujo Sites-first ordinario. Diseña y prueba un upgrade específico en bases aisladas, documenta compatibilidad y rollback, y solicita aprobación separada antes de modificar D1. |

## Control prepublicación para un Site existente

`verify:hosting` permanece intacto y estricto para instalaciones nuevas. Cuando una fuente privada de un Site existente arrastra instrucciones DML legítimas en migraciones ya instaladas, conserva 0008/0010 y aplica el gate separado `verify:hosting:existing-site-code-only` descrito en `docs/EXISTING_SITE_CODE_ONLY_GATE.md`. Este control exige evidencia oficial reciente del owner-only, deployment anterior, binding, marcador y compatibilidad; valida manifiesto, migraciones pendientes aditivas, SHA completo y correspondencia byte por byte del TAR. Las rutas Worker obtienen la identidad desde `MCP_SITE_PROJECT_ID` privada en runtime para evitar compilar `.openai/hosting.json`. El gate solo aprueba la igualdad si recibe evidencia booleana verificable; la presencia/redacción actual del secreto no satisface esa condición. Nunca instala D1 ni convierte un resultado fallido del gate nuevo o del estricto en éxito.

El control compara el marcador instalado contra el manifiesto del commit que produjo el deployment actual, conserva exactamente el prefijo histórico y acepta solo una cadena contigua de DDL aditivo reconocida y coincidente con el manifiesto generado. No tiene una lista de versiones permitidas ni un bypass por versión. Para el estado vigente de #48, se preparó v21→v25 con `0022`–`0025` y 18 instrucciones aditivas; el gate y el instalador se probaron sobre D1 sintética. El esquema productivo continúa en v21. Las migraciones `0008`/`0010` siguen intactas y la auditoría estricta para instalaciones nuevas permanece sin excepciones.

Antes de empacar, confirma que `MCP_SITE_PROJECT_ID` existe como secreto en Sites, sin leer ni copiar su valor. La igualdad con la identidad oficial del Site requiere un comparador oficial same-Site o atestación verificable del operador autorizado ligada a revisión y fecha; el endpoint actual `/api/admin/mcp-schema` no la comprueba. El antecedente #56 registra un gate aprobado, pero no conserva procedencia verificable de esa comparación y no sustituye evidencia actual. Para una futura transición de esquema: obtener respaldo reciente dentro del alcance, aprobar el gate contra el TAR exacto, solicitar autorización separada para DDL, publicar primero código owner-only sin migraciones si ése es el procedimiento autorizado, inspeccionar e instalar el manifiesto fijo desde `/admin/mcp-schema`, verificar `ready=true` y luego fijar el SHA exacto y renovar WebAuthn R1/R2. Si falla después de DDL, retrocede solo el código y conserva los objetos aditivos. No restaures ni elimines estructuras como rollback. Esta preparación no autoriza publicación, DDL, cambio de pin ni renovación de autenticadores.

El instalador MCP portable no es un migrador general. No uses `migrate:fresh`, no modifiques manualmente `d1_migrations` ni el ledger de Sites y no apliques migraciones canónicas nuevas sobre el Site existente por defecto.

## Actualización Sites-first de código

Clasifica primero el cambio por su alcance real. Edición/guardado interno, vista previa, publicación y sincronización GitHub son etapas separadas. Para nivel A/B, no ejecutes verificaciones MCP/financieras completas si no hay relación con el diff; revisa la tabla de `docs/SITES_GITHUB_SYNC.md`. Una actualización de esquema/seguridad/finanzas permanece siempre en nivel C.

1. Abre la fuente de Sites más reciente con el helper oficial y conserva cambios internos pendientes. Comprueba el estado del repositorio y del registro privado; no reconstruyas desde GitHub.
2. Antes de publicar, confirma versión anterior y rollback, owner-only, binding `DB` y `existing-site-code-only`; no cambies permisos ni configuración incidentalmente.
3. Para un release de código, fija el SHA final antes del build, corre un solo build y usa `scripts/package-existing-site-update.mjs` sobre ese `dist`. Comprueba el mismo SHA dentro del Worker y la ausencia de `drizzle/` y SQL en el TAR. El empaquetador no compila; reutiliza la salida mientras sus entradas no cambien.
4. Verifica pin privado/release antes del despliegue. Si no puede demostrarse que coincide con el SHA exacto, detente; no uses un release ID anterior para código nuevo ni cambies los gates para superar el bloqueo.
5. Un release nuevo no hereda WebAuthn anterior. Tras el deployment, R1/R2 requiere la firma personal del propietario por cinco días y R3 exige aprobación individual por propuesta durante 60 segundos. Hasta completar esa firma, confirma que las escrituras permanecen cerradas; no simules autorización.
6. Nivel A/B: confirma éxito terminal, versión/SHA/artefacto, interfaz afectada y salud de release/autorización en modo de solo lectura. Añade catálogo, esquema, referencias, saldos o conteos solo cuando el diff toque esa superficie. Nivel C: realiza el conjunto de pruebas y comprobaciones amplias aisladas de seguridad, compatibilidad, integridad y rollback.
7. Mantén la versión previa disponible y registra fuente, validaciones, paquete, deployment, hash y estados. No ejecutes migraciones ni escribas en la D1 productiva durante una actualización de código.

## Lectura correcta del estado de autorización

Un grant R1/R2 solo se considera activo cuando coinciden el propietario, la instalación, el origen, el SHA del build actual, el catálogo y el alcance, la prueba WebAuthn sigue verificándose con la credencial fijada y no ha vencido ni sido revocado. Por tanto, un grant de la versión previa debe mostrarse como inactivo para el nuevo build. `businessWritesEnabled` debe ser falso si falla cualquier gate global o el grant actual.

La página y los endpoints distinguen gates globales, pin/build, grant actual, necesidad de renovar WebAuthn y disponibilidad de la propuesta consultada. Una operación R3 solo está lista si su aprobación WebAuthn individual está vigente; el grant R1/R2 nunca la sustituye. `phase: 3`, `extendedReadsEnabled` y `platformHumanApprovalVerified` describen capacidades distintas y no deben utilizarse como sustitutos del estado de ejecución.

## Historia de migraciones

Las migraciones publicadas no se renumeran ni editan retroactivamente. En instalaciones nuevas se ejecuta la cadena oficial completa. En un Site existente se conserva el historial nativo; el instalador `/admin/mcp-schema` usa el manifiesto MCP versionado y aplica únicamente objetos/columnas faltantes que haya validado. No consulta ni modifica `d1_migrations`. La migración canónica `0016_income_reliability.sql` agrega `income_reliable` nullable a obligaciones y staging. El diagnóstico productivo del 2 de diciembre de 2026 confirmó el manifiesto v16 listo y compatible en ese momento; es un antecedente histórico, luego reemplazado por la instalación autorizada del manifiesto v17. El ledger nativo no se inspeccionó ni se alteró.

La validación del instalador compara definiciones en `sqlite_master` y columnas de `PRAGMA table_info`, incluidos tipo, nulabilidad, valor predeterminado y clave primaria; solo acepta variantes históricas declaradas y se detiene ante conflictos. La colisión histórica entre el `0010` de Sites y el `0010_mcp_hardening.sql` de GitHub no se resuelve renumerando migraciones ni editando el ledger. `scripts/sites-upgrade-migration-plan.mjs` es una herramienta local de proyección/ensayo, no un migrador remoto ni requisito del instalador portable.

La migración aditiva `0017_issue41_recharge_accounting.sql` añade las columnas `recharge_tax_rate_bps` (predeterminado 20 bps) a `finance_settings` y `mcp_stage_finance_settings`, y `recharge_tax_minor` (predeterminado 0) a `finance_transactions` y `mcp_stage_finance_transactions`. La migración se instaló antes de este trabajo con autorización específica del propietario y diagnóstico sin conflictos en `/admin/mcp-schema`; no se ejecutó desde el empaquetado del Worker. El ensayo v16→v17 usa una D1 sintética y comprueba que el movimiento histórico se conserva. El rollback es de código y deja estas columnas/datos aditivos intactos; no se eliminan columnas ni se manipula `d1_migrations`. Ver `ISSUE41_RECHARGES.md`.

### Manifiesto v18 candidato — Issues #39 y #44

> Registro histórico previo a la transición posterior a v18. Su mención a v76/D1 v17 fue correcta en esa etapa, pero quedó supersedida por el despliegue de Compras en v82/D1 v19 confirmado el 5 de diciembre de 2026.

La fuente candidata agrega `drizzle/0018_issue39_44_concepts_and_task_forecasts.sql` y un manifiesto MCP v18 de 167 pasos/133 objetos. Añade el catálogo N:M por IDs, campos de detalle/revisión legada, planificación financiera en tareas y porciones que vinculan tarea con asignación concreta. Es aditivo: los conceptos existentes mantienen sus IDs y nombres; las referencias que no pueden demostrarse quedan pendientes de revisión. La migración y el rollback parcial se ensayan en D1 sintética.

El Worker de código v76 ya está publicado; el D1 productivo sigue en v17 y `get_change_plan_health` responde `migration_required`. El release pin ya coincide con el SHA de v76, pero R1/R2 requiere una nueva firma WebAuthn personal y las escrituras de negocio permanecen cerradas. El propietario debe revisar y confirmar el plan exacto autenticado en `/admin/mcp-schema` antes de aplicar DDL. No se ha ejecutado DDL ni reclasificación en la D1 productiva. El empaquetado `existing-site-code-only` excluye `drizzle/` y `.sql`; solo el instalador autorizado puede aplicar el manifiesto fijo. El código permanece fail-closed para estas escrituras hasta que v18 esté listo. El rollback de código conserva el esquema aditivo y los datos; no elimina columnas/tablas ni modifica el ledger.

El modo `existing-site-code-only` es obligatorio para publicar código sobre el Site existente sin cambios de esquema. El empaquetador genérico de Sites vuelve a copiar `drizzle/` desde la raíz y puede reproducir DDL ya instalado; por eso nunca uses ese paquete para una actualización de código de la instalación existente. Los archivos del instalador y las migraciones originales siguen disponibles para sitios nuevos.

Un cambio de esquema debe tener migración aditiva compatible, pruebas de upgrade y reversión en bases sintéticas, análisis de los objetos/productos afectados y revisión reforzada. La confianza se mantiene como `NULL` para filas antiguas hasta que el usuario clasifique expresamente cada obligación; rollback de código conserva la columna aditiva, que la versión anterior ignora. No conviertas una publicación rápida de UI en una actualización de esquema. Ver `ISSUE38_CONSERVATIVE_PROJECTIONS.md`.

Si falla el lote DDL transaccional del instalador, vuelve a inspeccionar y confirma el rollback antes de reintentar. Si el DDL confirmó pero no se pudo escribir la marca de instalación, el instalador idempotente puede reanudarse tras verificar el estado. La instalación de esquema MCP y la autorización para escrituras de negocio son acciones distintas.

## Reversión

- Conserva una versión anterior funcional de Sites antes de publicar.
- Si falla el código, usa el rollback oficial de Sites para volver a la versión anterior. Verifica Worker, UI, identidad, permisos, binding, MCP y lecturas.
- El rollback de código no revierte D1, migraciones, secretos ni revisión de entorno. No ejecutes `DROP`, restauraciones lógicas o cambios manuales del ledger como parte del rollback.
- Si el runtime no acepta el release, la autorización es inválida o los datos/saldos/referencias difieren, detén las ejecuciones y conserva el estado para diagnóstico. No escribas ni reconcilies registros a ciegas.
- Solo procede con recuperación de datos conforme a `MCP_BACKUP_RECOVERY.md`, con corte, alcance y consecuencias identificados y autorización específica. El riesgo residual del respaldo lógico disponible fue aceptado; no es un bloqueo para una actualización de código ni autorización para restaurar.

## Verificación local y límites

`verify:sites`, `verify:upgrade` y `test:mcp` usan bases locales sintéticas. Comprueban la ruta Worker/D1 y el manifiesto, pero no sustituyen la comprobación de un deployment administrado por Sites. No copies datos productivos ni uses la D1 remota para pruebas.
