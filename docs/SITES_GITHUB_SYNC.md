# Sincronización operativa entre Sites y GitHub

GitHub y ChatGPT Sites son sistemas relacionados pero distintos. GitHub contiene el código público aprobado; cada Site conserva su propio `project_id`, D1, secretos, audiencia, versión guardada y despliegue. Un commit de GitHub no prueba que un Site lo esté ejecutando, y una versión interna de Sites no es un commit integrado hasta que se compare explícitamente.

## Modalidad predeterminada: iteraciones Sites-first

El flujo cotidiano del Site existente es **Sites-first**. La copia interna más reciente de Sites es la base de trabajo para cambios de textos, estilos y ajustes funcionales ordinarios. El agente inspecciona esa copia, aplica el cambio mínimo, ejecuta verificaciones proporcionadas (diff y preview para estilos; pruebas dirigidas, regresiones y build para cambios funcionales) y, si hay autorización de publicación y el mecanismo oficial lo permite, publica y verifica el Site. **No crea automáticamente PR, rama remota ni sincronización de GitHub.**

GitHub continúa siendo la **versión estable compartida**, no un requisito por cada cambio menor. El registro de correspondencias en la fuente privada de Sites conserva la base de GitHub, la versión/código de Sites, las modificaciones pendientes y su estado (guardado, probado, publicado, sincronizado), sin exponer secretos o datos reales. No copies a GitHub `.openai/sites-sync-state.json` ni identificadores del Site. Una versión de trabajo guardada no equivale a una publicación; una publicación tampoco equivale a un merge.

**Cambios críticos** (D1/migraciones, seguridad, WebAuthn, identidad/release, contratos MCP, permisos, reglas contables/saldos) requieren revisión reforzada, pruebas amplias y cualquier aprobación adicional que exijan la plataforma y el dominio. No usar un atajo Sites-first para evitar controles.

**Nuevos releases y MCP:** cada versión de código tiene su propio SHA, y el build estampado debe concordar exactamente con el release privado esperado. Los permisos WebAuthn R1/R2 están ligados al release y no se reutilizan entre releases. Antes de publicar, evaluar si se interrumpirían las escrituras; tras el despliegue, actualizar por canal oficial el release privado y renovar WebAuthn con intervención del propietario. Si no puede verificarse la identidad del nuevo artefacto, detener la publicación. No desactivar permanentemente las comprobaciones criptográficas para ahorrar tiempo.

**Modo GitHub por lotes:** solo cuando el propietario lo pida expresamente. Comparar el `main` vigente, la base reconciliada anterior y el código más reciente de Sites. Conservar cambios de ambos lados y resolver divergencias por comparación de tres vías o equivalente con evidencia de archivos/hashes. Exportar únicamente fuente saneada. Abrir un único PR, ejecutar toda la suite obligatoria, esperar revisión/CI y fusionar solo con autorización. **No volver a publicar Sites solo por fusionar código equivalente al ya desplegado.** Documentar diferencias restantes y actualizar el registro privado de correspondencia.

**Compatibilidad de empaquetado:** si el Site existente no requiere DDL, usar `existing-site-code-only` y el paquete temporal sin `drizzle/`, respetando binding D1, propietario, configuración y registros. Las migraciones del dominio requieren un flujo separado, no el procedimiento rápido. Un rollback de código no deshace modificaciones de D1.

La sincronización documental tiene que preservar la fuente exacta de Sites: este repositorio puede describir la política sin certificar que los cinco documentos privados de Sites sean idénticos. Para declarar reconciliación completa hace falta comparar sus blobs reales desde Sites y registrar el resultado en el manifiesto privado. Ver [reconciliación de cambios de código](SITES_FIRST_RECONCILIATION.md).

## Regla de seguridad

No conectar el merge de `main` con el despliegue de un Site personal. No copiar a GitHub bases, respaldos, `.env`, logs, cookies, identificadores de Site ni datos reales. No usar un token de Sites como credencial permanente del repositorio.

Antes de publicar, además de audit:dependencies y la suite, seguir SITES_METADATA_BOOTSTRAP.md y ejecutar verify:hosting en el checkout privado proyectado. Debe aprobar sin instrucciones fuera de esquema; los SQL originales se conservan y los metadatos se inicializan una vez desde registro o preparación explícitos y autenticados. El PR #12 ya publicó ese flujo en una instancia nueva de desarrollo. No transferir el historial GitHub al repositorio privado de publicación: prepare:sites exporta el commit verificado mediante git archive, con hashes e identidad propia configurada después. Usar el helper oficial para publicar. Esa copia es un artefacto de despliegue, no otra fuente pública de desarrollo.

## Flujo cuando corresponda preparar GitHub

1. Leer `AGENTS.md`, `docs/CURRENT_STATE.md`, `docs/ROADMAP.md` y la documentación del cambio.
2. Actualizar `main` localmente:

   ```sh
   git fetch origin
   git switch main
   git pull --ff-only
   ```

3. Revisar PR abiertos y el commit que declara `CURRENT_STATE.md`.
4. Desde el propietario del Site, consultar la versión guardada de Sites y su `source.commit_sha`; no registrar en el repositorio ningún secreto, URL privada, audiencia ni dato de D1.
5. Si el Site y `main` no coinciden, decidir cuál es la fuente del cambio. No sobreescribir silenciosamente una versión más nueva.
6. Crear una rama `feature/`, `fix/`, `docs/` o `chore/` desde el `main` actualizado.

## Flujo de desarrollo y PR en GitHub

1. Implementar el alcance mínimo en la rama.
2. Si el cambio procede de Sites, exportar únicamente código y documentación saneados; revisar `git diff --stat`, `git diff`, `git ls-files` y el escaneo de secretos antes de crear blobs.
3. Ejecutar:

   ```sh
   npm ci
   npm run test:finance
   npm run test:mcp
   npx tsc --noEmit
   npm run lint
   npm run build
   npm run verify:independent
   ```

4. Actualizar `CURRENT_STATE.md`, `ROADMAP.md`, `CHANGELOG.md` y contratos afectados.
5. Publicar la rama y abrir el PR hacia `main`.
6. Esperar CI, revisión humana y resolución de comentarios.
7. Fusionar solo el PR autorizado. Registrar el commit integrado.

## Publicación opcional en Sites después del merge

La publicación es una operación separada del merge y solo procede si el Site aún no ejecuta ese código o hay diferencias verificadas; la autoriza el propietario de cada instalación:

1. confirmar el commit integrado en GitHub;
2. comparar ese commit con el checkout/repositorio interno de Sites;
3. resolver diferencias en una rama o revisión local antes de publicar;
4. verificar que el `project_id` local, el binding `DB`, la audiencia y los secretos sigan siendo propios;
5. preparar respaldo y rollback si el cambio afecta esquema o datos;
6. guardar una nueva versión de Sites basada exactamente en el commit aprobado;
7. desplegar solo esa versión, si el propietario lo autoriza;
8. verificar número de versión, `source.commit_sha`, deployment, salud de la interfaz y herramientas MCP;
9. registrar por separado el commit de GitHub, la versión de Sites y el deployment.

Si el Site no permite importar automáticamente un commit de GitHub, realizar el paso manual indicado por Sites. No simular un push ni afirmar que GitHub y Sites quedaron sincronizados solo porque ambos compilen.

## Evitar sobrescrituras y migraciones incompatibles

- Antes de traer cambios de otro colaborador, comparar commits, dependencias, migraciones y contratos MCP.
- Nunca hacer force-push sobre una rama compartida.
- Una migración nueva debe ser aditiva, aplicarse en orden y probarse en una D1 independiente.
- No ejecutar `migrate:fresh`, restauraciones ni SQL destructivo en producción.
- Un cambio que solo actualiza documentación no debe cambiar la versión funcional del MCP.
- Si un Site ejecuta una versión distinta de `main`, documentarlo como divergencia hasta verificar el deployment.

## Automatización disponible

El repositorio automatiza la parte segura y reproducible: CI ejecuta pruebas, build, escaneo de secretos y `verify:independent`. La conexión de una cuenta ChatGPT, la configuración de audiencia, la creación de D1, los secretos y el despliegue de cada Site permanecen deliberadamente bajo control manual del propietario. No hay un workflow que despliegue Sites al fusionar `main`.
