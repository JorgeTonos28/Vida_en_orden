# Reconciliación de este cierre con Sites-first

## Seguimiento posterior al merge

- PR #33 se fusionó en GitHub (`bd1c2a4be997303051e3455664ea9db051e08546`); el merge no se ha declarado publicación de Sites.
- Se documentó en GitHub la política Sites-first en `AGENTS.md`, `docs/SITES_GITHUB_SYNC.md`, `docs/DEPLOYMENT.md` y `docs/UPGRADE_AND_ROLLBACK.md`, y el estado de cierre en `CURRENT_STATE.md`/`ROADMAP.md`.
- Estos cambios públicos son una **alineación de políticas**, NO una copia literal ni una comparación de blobs de los cinco documentos editados anteriormente en la fuente interna de Sites. Esos archivos, así como el manifiesto privado `.openai/sites-sync-state.json`, deben leerse y compararse con su versión vigente desde la herramienta oficial de Sites antes de dar una sincronización total por terminada.
- En la próxima reconciliación real se debe aplicar la política de merge por archivo, preservando ediciones más recientes de ambos lados. Tras comparar, registrar hashes/estado en el manifiesto privado sin enviar configuraciones o identificadores a GitHub.
- Una documentación pública alineada no constituye nueva publicación funcional ni renovación de release WebAuthn. Ninguna variable productiva o fila de D1 se cambia por este seguimiento.

## Corte de comparación

Antes de abrir el sprint se leyó la fuente interna actual de Sites y se comparó su árbol con GitHub `main` `9250746205718dceea9cbb39a078838725e291e2`. El código compartido de aplicación coincidía por contenido. Las diferencias preexistentes eran cinco documentos Sites-first (`AGENTS.md`, `docs/SITES_GITHUB_SYNC.md`, `docs/CURRENT_STATE.md`, `docs/DEPLOYMENT.md`, `docs/UPGRADE_AND_ROLLBACK.md`) y configuración privada de build/manifiesto. Se preservaron; no se incorporan automáticamente a este PR.

La fuente activa de Sites era la versión 63. Su commit interno, artefacto, configuración, URL, variables, D1 y manifest completo permanecen privados y no se replican en GitHub. El archivo privado de sincronización de Sites sigue siendo el registro operativo del propietario.

## Cambios de este PR que requieren reconciliación

Este PR de seguridad/finanzas incorpora una validación tipada de categoría financiera y una verificación de recibos que diferencia la autorización temporal R1/R2 de la aprobación individual R3. Cuando se ordene una sincronización o una publicación futura:

1. Vuelve a leer la fuente interna actual de Sites; no uses el checkout de Sites de este sprint ni `main` como sustituto de la copia activa.
2. Compara las versiones y blobs de los archivos compartidos enumerados en el PR con Sites. Integra solo estos cambios revisados; conserva cualquier edición más reciente de Sites y resuelve diferencias mediante comparación de tres vías.
3. Conserva el manifiesto privado, el modo `existing-site-code-only`, el build stamp real y los archivos locales de configuración. No empaquetes `drizzle/` para un update que no requiera esquema.
4. No publiques ni cambies D1, variables, release, WebAuthn o compuertas por el hecho de que el PR se haya fusionado. Una nueva publicación requiere autorización del propietario y un artefacto/release verificados; revalida el efecto del release sobre la autorización WebAuthn antes de publicar.
5. Tras una reconciliación, actualiza el registro privado Sites-first con la base GitHub nueva, la fuente Sites usada, archivos integrados, diferencias remanentes y estado publicado/sincronizado. No copies identificadores privados ni datos de negocio al repositorio.

La documentación Sites-first preexistente sigue pendiente de sincronización explícita y se excluye de este PR. GitHub continúa siendo repositorio oficial de versiones estables; Sites conserva la fuente activa temporal durante iteraciones locales.
