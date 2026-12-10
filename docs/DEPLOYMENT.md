# Desarrollo, publicación y despliegue en Sites

## Modos y autorizaciones

- Para el Site original, el flujo ordinario es Sites-first: abrir la última fuente interna, realizar el cambio, probarlo según su riesgo y mantenerlo allí. No crea automáticamente una rama, PR o commit de GitHub.
- Sincronizar con GitHub es una acción separada que requiere una orden expresa. Sigue `docs/SITES_GITHUB_SYNC.md` y conserva las reglas de PR, CI, revisión y merge de `main`.
- Vista previa, fuente guardada, versión guardada y deployment productivo son estados diferentes. Toda publicación usa el flujo oficial de Sites; no simules la publicación ni el consentimiento técnico de la plataforma.
- Una solicitud explícita de un cambio ordinario permite avanzar sin pedir otra confirmación conversacional redundante. Para cambios críticos en esquema, seguridad, MCP, acceso, permisos o datos de negocio se requiere revisión reforzada y la autorización específica del efecto.

## Desarrollo cotidiano Sites-first

Para una instalación ya operativa se parte de **la fuente interna más reciente de Sites**, no de `main` si existen cambios todavía no sincronizados. Cambios visuales o funcionales ordinarios se prueban allí con verificaciones proporcionales y no requieren GitHub, PR o merge por cada ajuste. Guardar el código, crear una versión y desplegar son pasos distintos; la documentación sola no requiere generar un artefacto funcional nuevo.

Cuando el propietario solicite sincronizar GitHub, exporta solo código saneado desde la fuente vigente, compáralo con la base reconciliada y el `main` actual, integra cambios de ambos lados, ejecuta la suite completa y prepara un PR. La fusión no publica automáticamente el Site ni justifica un deployment duplicado cuando el contenido funcional ya coincide.

### Ruta rápida por nivel

- **A — Ligero:** revisa el diff y la vista previa. Usa `git diff --check` y una comprobación dirigida al archivo; no corras suite MCP/finanzas, migraciones, recovery, upgrade ni consultas de datos si no están en el camino del diff.
- **B — Funcional:** prueba el módulo y las regresiones relacionadas. Ejecuta TypeScript/build una vez si el código compilado o la publicación lo necesitan. No repitas una validación con entradas idénticas.
- **C — Crítico:** sigue la revisión reforzada de este documento, el runbook específico y las pruebas aisladas de seguridad/dominio. Solicita autorización para el efecto crítico concreto.

Editar y guardar fuente interna, previsualizar, publicar y sincronizar GitHub son operaciones independientes. Guardar documentación o registrar un cambio no requiere build, paquete, Site version, deployment ni WebAuthn. Una modificación de interfaz solo se publica cuando se ordena/autoriza esa etapa; varios cambios A/B pueden viajar en un único release.

Una actualización del Worker cambia la identidad del release. Verifica el SHA exacto de fuente, `MCP_BUILD_RELEASE_ID` y el artefacto contra el release privado. La autorización WebAuthn de un release previo no se reutiliza; la transición y autorización nuevas se realizan por mecanismos oficiales, conservando el cierre seguro si no coinciden. No cambies D1, audiencia, credenciales ni binding `DB` como efecto incidental de publicar código.

Los indicadores no son intercambiables: las compuertas globales, la coincidencia del release, el grant R1/R2 actual y la disponibilidad de una propuesta concreta deben verificarse por separado. Un grant solo es efectivo si corresponde al propietario, instalación, origen HTTPS, release del build, catálogo, alcance R1/R2 y vencimiento, con evidencia WebAuthn válida. Un grant anterior no es activo para un release nuevo aunque siga almacenado. La preparación de una operación R3 depende de la firma de esa propuesta y su ventana de 60 segundos.

`phase: 3` identifica la presencia del motor de propuestas; no significa que las escrituras estén autorizadas. `extendedReadsEnabled` es un opt-in separado. `platformHumanApprovalVerified: false` indica que la aplicación no afirma usar aprobación humana nativa del host; no describe la credencial WebAuthn propia.

## Publicar código en el Site existente

1. Parte de la fuente de Sites vigente, verifica el diff y conserva la versión anterior para rollback. No integres `main` sobre trabajo interno pendiente.
2. Para una actualización de código existente, conserva `.openai/site-build.json` en `existing-site-code-only`. Obtén el SHA final y construye una sola vez desde ese commit, con `MCP_BUILD_RELEASE_ID` igual a ese SHA.
3. Reutiliza el `dist` validado para `scripts/package-existing-site-update.mjs`. Comprueba una vez que el paquete contiene el Worker y manifiesto de `DB` esperados y que no incluye `drizzle/` ni SQL. Ese script empaqueta; no compila. No reconstruyas ni reempaquetes sin cambio de entradas.
4. Guarda/despliega únicamente mediante Sites. Confirma que la fuente remota, Worker embebido y artefacto se refieren al mismo candidato; registra el hash que Sites informa aunque no permita descargar su TAR para rehash byte por byte. Nunca publiques el TAR genérico que reincorpora `drizzle/`.
5. Antes de publicar un Worker nuevo, comprueba por vías oficiales el proyecto/owner-only, binding `DB`, modo de migración y pin actual. Si el esquema requerido ya está instalado, exige que pin/build coincidan antes de publicar. Si el release necesita un esquema aditivo pendiente, conserva el pin anterior durante la publicación y demuestra que el nuevo build queda fail-closed por `release mismatch`; solo cambia el pin al SHA nuevo después de instalar y verificar el esquema. No cambies gates, permisos, catálogo, secretos ni credenciales como efecto incidental.
6. Una nueva identidad de Worker invalida el grant WebAuthn anterior, incluso si el diff solo cambia UI. R1/R2 queda bloqueado hasta la firma personal nueva del propietario (cinco días); R3 sigue por propuesta (60 segundos). Informa esa consecuencia antes del paso de publicación cuando afecte el uso productivo. No simules la renovación.
7. Tras el deployment, la verificación mínima A/B es: estado terminal exitoso; versión y SHA esperados; artefacto registrado; interfaz/flujo afectado; y una lectura de salud que confirme release/pin y cierre seguro mientras falte WebAuthn. No enumeres las 42 herramientas ni consultes saldos/referencias para una edición visual. Amplía la verificación solo si el diff lo exige.
8. Para C, además, ejecuta la comprobación MCP/esquema/seguridad/finanzas/auditoría correspondiente y verifica referencias/consistencia dentro del alcance en entornos aislados o con lecturas autorizadas. Nunca crees datos de prueba en la D1 productiva.
9. Actualiza el registro privado con commit, pruebas, artifact hash, versión, rollback y estados separados. Una publicación de código no sincroniza GitHub.

### Costos propios del helper de Sites

El `site-workflow.mjs` instalado ejecuta sus comandos antes de crear un commit de cambios pendientes y, en modo publicación, empaqueta con el helper genérico que copia la carpeta raíz `drizzle/`. Para un Site existente, finaliza primero el commit privado, compila desde ese `HEAD`, y comprueba que el helper empuja exactamente el mismo SHA; si crea otro commit, descarta el build y repítelo desde el SHA final. El TAR genérico no es seguro para esta D1: publícalo únicamente mediante `package-existing-site-update.mjs`. Esto puede añadir una pasada de empaquetado, pero no requiere compilar dos veces. El helper no expone una operación source-only; no sustituyas esto por Git/credenciales personalizados. Separar el guardado de fuente del empaquetado genérico es una mejora que depende del helper oficial de Sites.

Para un manifiesto pendiente, `verify:hosting` sigue siendo obligatorio y estricto para instalaciones nuevas. Usa además `verify:hosting:existing-site-code-only` según `docs/EXISTING_SITE_CODE_ONLY_GATE.md`: v19→v21 solo permite las migraciones aditivas exactas 0020/0021 y un artefacto sin archivos SQL ni migraciones. Sites requiere `dist/.openai/hosting.json` como ficha mínima de despliegue; no incluyas otras configuraciones privadas.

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
