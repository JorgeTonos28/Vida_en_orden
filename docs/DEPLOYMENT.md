# Desarrollo, publicación y despliegue en Sites

## Modos y autorizaciones

- Para el Site original, el flujo ordinario es Sites-first: abrir la última fuente interna, realizar el cambio, probarlo según su riesgo y mantenerlo allí. No crea automáticamente una rama, PR o commit de GitHub.
- Sincronizar con GitHub es una acción separada que requiere una orden expresa. Sigue `docs/SITES_GITHUB_SYNC.md` y conserva las reglas de PR, CI, revisión y merge de `main`.
- Vista previa, fuente guardada, versión guardada y deployment productivo son estados diferentes. Toda publicación usa el flujo oficial de Sites; no simules la publicación ni el consentimiento técnico de la plataforma.
- Una solicitud explícita de un cambio ordinario permite avanzar sin pedir otra confirmación conversacional redundante. Para cambios críticos en esquema, seguridad, MCP, acceso, permisos o datos de negocio se requiere revisión reforzada y la autorización específica del efecto.

## Desarrollo cotidiano Sites-first

Para una instalación ya operativa se parte de **la fuente interna más reciente de Sites**, no de `main` si existen cambios todavía no sincronizados. Cambios visuales o funcionales ordinarios se prueban allí con verificaciones proporcionales y no requieren GitHub, PR o merge por cada ajuste. Guardar el código, crear una versión y desplegar son pasos distintos; la documentación sola no requiere generar un artefacto funcional nuevo.

Cuando el propietario solicite sincronizar GitHub, exporta solo código saneado desde la fuente vigente, compáralo con la base reconciliada y el `main` actual, integra cambios de ambos lados, ejecuta la suite completa y prepara un PR. La fusión no publica automáticamente el Site ni justifica un deployment duplicado cuando el contenido funcional ya coincide.

Una actualización del Worker cambia la identidad del release. Verifica el SHA exacto de fuente, `MCP_BUILD_RELEASE_ID` y el artefacto contra el release privado. La autorización WebAuthn de un release previo no se reutiliza; la transición y autorización nuevas se realizan por mecanismos oficiales, conservando el cierre seguro si no coinciden. No cambies D1, audiencia, credenciales ni binding `DB` como efecto incidental de publicar código.

Los indicadores no son intercambiables: las compuertas globales, la coincidencia del release, el grant R1/R2 actual y la disponibilidad de una propuesta concreta deben verificarse por separado. Un grant solo es efectivo si corresponde al propietario, instalación, origen HTTPS, release del build, catálogo, alcance R1/R2 y vencimiento, con evidencia WebAuthn válida. Un grant anterior no es activo para un release nuevo aunque siga almacenado. La preparación de una operación R3 depende de la firma de esa propuesta y su ventana de 60 segundos.

`phase: 3` identifica la presencia del motor de propuestas; no significa que las escrituras estén autorizadas. `extendedReadsEnabled` es un opt-in separado. `platformHumanApprovalVerified: false` indica que la aplicación no afirma usar aprobación humana nativa del host; no describe la credencial WebAuthn propia.

## Preparar una actualización del Site existente

1. Lee `AGENTS.md`, `docs/CURRENT_STATE.md`, `.openai/sites-sync-state.json` y `docs/SITES_GITHUB_SYNC.md`.
2. Abre la fuente remota más reciente con el helper oficial de Sites. Preserva cambios locales no reconciliados. No vuelvas a integrar desde GitHub los mismos cambios funcionales ya ejecutándose.
3. Comprueba el Site destino, la versión funcional anterior y su rollback. Confirma que `.openai/hosting.json` mantiene el proyecto seleccionado y el binding `DB`, y que el acceso sigue owner-only.
4. Para cambios sin esquema, conserva `.openai/site-build.json` en `existing-site-code-only`, construye desde el commit interno exacto y utiliza `scripts/package-existing-site-update.mjs` junto con el helper oficial de Sites. Verifica que el TAR contiene el Worker y manifiesto correctos y que no contiene `drizzle/` ni archivos `.sql`. No uses el empaquetador genérico para publicar actualizaciones del Site existente.
5. Verifica el SHA del commit fuente, el SHA embebido `MCP_BUILD_RELEASE_ID` y el contenido/hash del artefacto. No reconstruyas un artefacto ya autorizado ni declares que el SHA de Sites equivale al de GitHub sin comparar contenido/procedencia.
6. Antes de guardar/desplegar, confirma por mecanismos oficiales la configuración privada, las compuertas efectivas y el estado del runtime. Los valores secretos pueden estar enmascarados por Sites; si la igualdad de release no puede verificarse, no asumas que es correcta. Una nueva versión de código debe usar el release SHA exacto. No cambies las compuertas, owner, audiencia, origen, binding, credenciales, catálogo ni políticas al publicar un cambio normal.
7. Evalúa la autorización MCP: es válida solo para sus datos ligados de propietario, instalación, origen, release, catálogo, alcance, evidencia WebAuthn y caducidad. Si cambió el release, solicita al propietario completar WebAuthn nuevamente después de confirmar el deployment y las condiciones de autorización; nunca reutilices ni simules una firma anterior. R1/R2 conservan cinco días y R3 la aprobación específica de 60 segundos.
8. Publica solo con el mecanismo oficial y guarda el identificador/hash de la nueva versión. Verifica deployment, interfaz, owner-only, binding, esquema v15, herramientas MCP, salud, release, autorización y lecturas relevantes. No crees pruebas ni registros ficticios en la D1 productiva.
9. Actualiza el manifiesto privado de sincronización con commit, artefacto, versión, pruebas, estado de publicación y rollback. Conserva la versión previa disponible.

### Cambios que requieren proceso reforzado

Detén el flujo ligero para DDL/migraciones, WebAuthn, autenticación, compuertas, contratos o catálogo MCP, permisos, auditoría/idempotencia, finanzas, transferencias, saldos/reservas, cambios destructivos o acceso. Prueba en bases sintéticas aisladas, revisa impactos/rollback y pide autorización explícita para el efecto crítico. No ejecutes migraciones, DDL o cambios financieros en producción solo porque el código compile.

## Instalación nueva

La instalación nueva conserva el flujo canónico completo de `drizzle/`, el bootstrap documentado en `SITES_METADATA_BOOTSTRAP.md` y la validación `verify:hosting`. Ejecuta `verify:hosting` en el checkout privado proyectado desde el commit público limpio; debe quedar sin instrucciones fuera de esquema. No retires triggers ni omitas ese gate. El bootstrap solo ocurre durante registro o preparación explícitos y autenticados; GET, lecturas y denegaciones no inicializan metadatos. Configura la identidad de propietario con `MCP_OWNER_EMAIL` y, cuando aplique, `MCP_OWNER_USER_ID` únicamente como secretos privados del runtime Sites. No elimines ni alteres migraciones canónicas para acomodar una instalación existente.

## Rollback

1. Identifica la versión de Sites anterior conocida como sana y confirma que está disponible.
2. Si es necesario, revierte únicamente el código mediante la función oficial de versión de Sites. Comprueba release, Worker, UI, owner-only, binding y lecturas.
3. Recuerda que el rollback de código no revierte D1 ni un deployment de configuración.
4. Si cambió la base, hay discrepancias de saldo/referencias o falló una comprobación de seguridad, detén nuevas escrituras. Inspecciona el estado y sigue el runbook de recuperación; no restaures ni corrijas datos automáticamente.
5. Registra el resultado en el manifiesto privado y conserva evidencia saneada.
