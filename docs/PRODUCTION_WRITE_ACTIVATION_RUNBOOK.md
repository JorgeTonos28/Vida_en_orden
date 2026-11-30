# Runbook de release y activación productiva MCP

## Alcance y estado

Este procedimiento cubre R1, R2 y R3 en el mismo Site y binding D1. El código no debe habilitarse mediante texto de chat ni usando permisos `synthetic-qa`. La preparación de este PR no publica Sites, cambia variables, ejecuta SQL ni modifica registros.

Los defaults compartidos son fail-closed. La ejecución solo puede quedar lista si:

- `MCP_BUSINESS_WRITES_ENABLED` es exactamente `true`.
- `MCP_PRODUCTION_EXECUTION_ENABLED` es exactamente `true`.
- `MCP_PRODUCTION_EXECUTION_RELEASE_ID` es un SHA Git completo en minúsculas, válido, que coincide con `MCP_BUILD_RELEASE_ID` embebido en el Worker.
- El release del request, la instalación, el propietario, el catálogo, las credenciales WebAuthn y las reglas específicas de riesgo también coinciden.

Un build sin SHA, una variable parcial, un formato inválido o cualquier discrepancia deja la ejecución cerrada. El identificador de build es metadato público no secreto; las compuertas y el valor esperado de producción se guardan en la configuración privada del Site.

## Política que se conserva

- El servidor clasifica el riesgo a partir de la operación validada, el delta real, el importe, la reversibilidad, el alcance y el impacto financiero.
- R1/R2 requieren un permiso WebAuthn del propietario, vinculado a Site/D1/origen/release/catálogo, con vencimiento absoluto de cinco días y revocación. No se añade un límite de una sola operación ni otro plazo artificial.
- R3 exige WebAuthn reciente para cada propuesta exacta; la ventana termina 60 segundos después de `approved_at`.
- La ejecución conserva validación de datos, autorización en cada commit, idempotencia, auditoría y lote D1 atómico.
- Los importes financieros se suman dentro de una propuesta. El umbral R3 de RD$50,000 no agrega propuestas separadas durante los cinco días. El propietario acepta provisionalmente el riesgo de exposición acumulada por secuencia de operaciones R2; debe revisarse después del uso inicial.
- No se registra gasto de prueba ficticio. Para cualquier gasto real hacen falta importe, cuenta, categoría/concepto, fecha y método de pago confirmados. No se realizan operaciones financieras o destructivas sin instrucción específica.

## Respaldo integral y ensayo de recuperación

El JSON lógico no contiene todo el esquema ni todo el estado interno de D1, por lo que no satisface este gate de activación. El conector de ChatGPT Sites de esta sesión no ofrece exportación SQL completa ni restauración en una D1 aislada.

Con acceso autenticado a la cuenta Cloudflare que contiene la base, la ruta soportada es:

1. En una ventana de baja actividad, exportar el D1 completo, no solo datos o tablas: `npx wrangler d1 export <DATABASE_NAME> --remote --output=./private/vida-en-orden-pre-release.sql`.
2. Mantener el SQL fuera de GitHub, calcular SHA-256, comprobar que el archivo termina correctamente y que incluye DDL, índices, triggers y datos.
3. Crear una D1 aislada bajo control del propietario e importar el SQL completo allí: `npx wrangler d1 execute <ISOLATED_DATABASE_NAME> --remote --file=./private/vida-en-orden-pre-release.sql`.
4. Comparar en el origen y destino: estructura de `sqlite_master`, tablas/columnas, índices/triggers, `d1_migrations` visible, conteos de cada tabla, claves y relaciones, cuentas y saldos, liquidez, presupuesto, obligaciones, metas, tareas y auditoría. Ejecutar validación referencial y volver a leer los mismos cálculos con la misma fecha de corte.
5. Guardar fuera del repositorio el export, el SHA-256, el manifiesto de conteos, el resultado del ensayo y la identidad de la D1 destino. No alterar ni probar restauración sobre la D1 productiva.

La exportación D1 bloquea otras solicitudes mientras corre y puede tener límites de precisión para enteros mayores a 52 bits; programarla en una ventana tranquila y comprobar los valores importantes después de restaurar. Time Travel sirve para recuperar la misma D1 dentro de su retención, pero su restauración sobrescribe la base en el sitio y no permite ensayar un clon aislado; no es sustituto de la restauración de prueba.

No se considera cumplido este requisito por la existencia de un JSON lógico. La activación debe permanecer bloqueada hasta que el responsable registre el hash y el resultado satisfactorio de la restauración aislada.

## Preparación y publicación del release

1. Integrar este PR solo después de revisión independiente y CI obligatorio satisfactorio. No fusionar desde esta automatización.
2. Sincronizar el repositorio fuente que Sites usa para publicar. Identificar el SHA completo del commit exacto que se empaquetará. GitHub `main` y el repositorio interno de Sites pueden usar SHAs diferentes; no asumir equivalencia.
3. Construir ese commit con `MCP_BUILD_RELEASE_ID=<sha-del-commit>`. Si el build tiene Git metadata, Vite comprueba que el valor coincide con `git rev-parse HEAD`; sin Git metadata, solo debe sellarse el SHA verificado del código fuente usado en el archivo.
4. Guardar la versión para el Site existente. Verificar antes de publicar que el SHA embebido, el `commit_sha` pasado a Sites y `source.commit_sha` de la versión guardada son idénticos. Confirmar URL, propietario, acceso, binding `DB`, credenciales WebAuthn y configuración existente.
5. Publicar primero con `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y el release ID vacío/no configurado. Verificar interfaz, esquema MCP v15, identidad y el catálogo esperado. La publicación de una versión del Site necesita autorización específica; el merge de GitHub no la sustituye.
6. Revisar el respaldo y el ensayo aislado, el artefacto exacto y el estado post-publicación. Solo con autorización separada cambiar privadamente las dos compuertas a `true` y fijar `MCP_PRODUCTION_EXECUTION_RELEASE_ID` al SHA exacto embebido. Mantener `MCP_PROPOSALS_ENABLED`, origen HTTPS y credencial de propietario configurados.
7. El propietario inicia personalmente el permiso temporal desde `/approvals/authorization` con su autenticador. La autorización de cinco días no contiene un token para el modelo.
8. Verificar primero lecturas, owner-only, propuestas, aprobación, estado y evidencia. Después, solo siguiendo instrucciones específicas del propietario, probar crear, modificar y completar una tarea real, una por una y verificando persistencia/auditoría/idempotencia. Registrar un gasto pequeño únicamente con todos sus datos confirmados; nunca crear uno ficticio. Probar R3 solo con una operación real expresamente indicada y la aprobación WebAuthn de esa propuesta.
9. Tras cada paso comparar el estado persistido. No corregir balances automáticamente. Un fallo de integridad, dueño, release, autorización, audit o idempotencia detiene la secuencia: revocar permiso, cerrar compuertas a `false / false / null` y diagnosticar antes de reintentar.

## Cierre de emergencia y rollback

- Cerrar inmediatamente configurando `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y eliminando `MCP_PRODUCTION_EXECUTION_RELEASE_ID`; revocar además el permiso R1/R2 y cualquier aprobación pendiente.
- Volver únicamente al artefacto de código anterior si hace falta, con las escrituras cerradas. No restaurar D1 automáticamente. El rollback de Worker no deshace registros, DDL ni migraciones.
- Para recuperar datos, usar únicamente el dump integral que pasó el ensayo aislado y seguir una decisión de restauración separada del propietario.

## Referencias

- [Configuración de aprobación humana](HUMAN_APPROVAL_SETUP.md)
- [Política R1/R2/R3](MCP_RISK_BASED_WRITE_AUTHORIZATION.md)
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md)
- [Recuperación MCP](MCP_BACKUP_RECOVERY.md)
- [Cloudflare D1: exportar e importar](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [Cloudflare D1: Time Travel y backups](https://developers.cloudflare.com/d1/reference/time-travel/)
