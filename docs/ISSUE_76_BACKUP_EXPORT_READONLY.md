# Exportación lógica estrictamente de solo lectura — 20 de diciembre de 2026

## Hallazgo

La ruta autenticada `GET /api/backup` de la fuente v109 no era estrictamente de solo lectura. Antes de exportar llamaba a `ensureSeed`, que ejecuta `INSERT OR IGNORE` en `home_workspaces`. Además, `privacyAccess` actualizaba `privacy_devices.last_seen_at` y `privacy_sessions.last_activity_at` durante una lectura autenticada. Aunque esas escrituras podían dejar los mismos valores funcionales, no cumplían el requisito de que la exportación no provoque escrituras incidentales.

No se invocó `/api/backup` en producción y no se generó ni guardó un respaldo nuevo con esa ruta. La corrección se prepara desde la fuente privada, no modifica registros, y todavía requiere verificación/publicación antes de generar una copia actual.

## Corrección preparada

- Se retiró `ensureSeed` del exportador. La exportación lee el workspace existente y no intenta inicializarlo.
- `privacyAccess` admite una opción explícita `readOnly`, usada únicamente por el exportador, para validar el estado del dispositivo y las sesiones sin tocar sus marcas de actividad. Las rutas normales conservan su actualización de actividad.
- La inspección del esquema carga las columnas de tablas existentes una sola vez y en grupos de 24; evita consultas `PRAGMA table_info` seriales repetidas para varias reglas del manifiesto.
- La interfaz del instalador aborta una inspección a los 30 segundos y ofrece reintentar; no envía POST ni cambia el comportamiento de autorización.

## Evidencia aislada

- En D1 sintética v31, el inspector devuelve `compatible=true`, `ready=false`, sin conflictos y una única adición: crear `home_user_preferences` para el manifiesto v32.
- La comprobación instrumentada bajó de 193 consultas `PRAGMA table_info` seriales a 121 lecturas únicas, en grupos acotados. La repetición local tarda alrededor de 0.9 s; ese tiempo no se presenta como medición de producción.
- La prueba de privacidad confirma que el modo read-only valida las sesiones sin cambiar marcas de actividad y que el modo normal sigue actualizándolas.
- La prueba de ruta confirma que el exportador no referencia `ensureSeed` ni ejecuta `run`/`batch` directamente.
- No se ha exportado D1 productiva, no se ejecutó DDL, no se alteraron datos financieros y no se habilitaron escrituras MCP.

## Secuencia pendiente

La versión v109 ya publicada contiene la ruta anterior. Para generar el respaldo lógico actual con el arreglo, hace falta guardar y publicar una versión de código que incluya esta corrección y luego usar la sesión autenticada del propietario. La copia deberá validar hash, cobertura, conteos, referencias y límites según `MCP_BACKUP_RECOVERY.md`.

Ese JSON seguirá siendo una exportación lógica limitada: no incluye la estructura física/ledger completos de D1, el estado de autenticación y autorizaciones MCP, ni permite restaurar Compras. No es un snapshot de D1 ni un rollback integral.

Luego, la única operación de esquema propuesta para v32 será crear `home_user_preferences` con la definición exacta de `drizzle/0032_issue55_user_task_preferences.sql`. El instalador oficial owner-only deberá volver a inspeccionar la D1 y mostrar el plan exacto; el POST solo se autorizará tras aprobación independiente del propietario.

## Preparación de la candidata posterior a v109

La lectura y modificación de la fuente privada debe usar el helper oficial de Sites. En el entorno de trabajo, el primer intento de apertura falló en Git por una CA TLS del proxy que no se estaba entregando a libcurl. Se identificó la CA ya instalada del entorno y se la indicó mediante `GIT_SSL_CAINFO` únicamente al proceso del helper. La verificación TLS permaneció activa, el helper reabrió el branch configurado en el commit de v109 y confirmó que no había divergencia remota. No se transportó la credencial fuera de la entrada privada por stdin del helper, no se escribió en archivos ni configuración y no se hizo push en ese intento.

La propuesta de corrección en curso conserva v109 como producción hasta que exista autorización de publicación. La actualización del inspector y la ruta de respaldo continúa probada con D1 sintética; no se ejecutó el export productivo, el POST del instalador, DDL ni escrituras de negocio. La variable de identidad conserva la revisión oficial 58; v109 sigue asociado a la revisión de entorno 57, por lo que el cambio todavía no está en runtime.
