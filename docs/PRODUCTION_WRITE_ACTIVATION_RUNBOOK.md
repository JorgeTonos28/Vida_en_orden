# Runbook de release y activación productiva MCP

## Alcance y estado

Este procedimiento cubre R1, R2 y R3 en el mismo Site y binding D1. El código no debe habilitarse mediante texto de chat ni usando permisos `synthetic-qa`. La preparación de este PR no publica Sites, cambia variables, ejecuta SQL ni modifica registros.

Este documento conserva el procedimiento operativo; no representa un estado `writes_disabled` actual. La instalación original está activa con autorización productiva privada según el health autenticado observado el 30 de noviembre de 2026. Esta tarea no cambia su configuración. No repitas pasos de activación, revocación o despliegue desde este runbook sin una autorización específica del propietario.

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

## Respaldo lógico y riesgo aceptado

El propietario aceptó expresamente el respaldo lógico privado existente como mecanismo principal de recuperación para esta etapa. No se exige un export integral restaurable de D1 para continuar con revisión, publicación futura o activación, ni se vuelve a investigar Wrangler o accesos administrativos.

Antes de activar, verificar el archivo lógico acordado: legibilidad, SHA-256, conteos y relaciones cubiertos por su exportador, y saldos financieros de los registros incluidos, con la misma fecha de corte. Mantenerlo fuera de GitHub. No modificar registros de negocio para preparar el respaldo.

Este respaldo no es una copia integral de D1. Puede omitir DDL, ledger de migraciones, índices, triggers, metadatos internos MCP/proveedor y filas excluidas del alcance de la exportación. La recuperación de esos elementos podría requerir reconstrucción técnica; no se garantiza una restauración exacta de todo el estado interno. El propietario acepta ese riesgo residual. No se debe afirmar que el JSON es un snapshot ni restaurarlo sobre la base viva.

## Preparación y publicación del release

1. Integrar este PR solo después de revisión independiente y CI obligatorio satisfactorio. No fusionar desde esta automatización.
2. Sincronizar el repositorio fuente que Sites usa para publicar. Identificar el SHA completo del commit exacto que se empaquetará. GitHub `main` y el repositorio interno de Sites pueden usar SHAs diferentes; no asumir equivalencia.
3. Construir ese commit con `MCP_BUILD_RELEASE_ID=<sha-del-commit>`. Si el build tiene Git metadata, Vite comprueba que el valor coincide con `git rev-parse HEAD`; sin Git metadata, solo debe sellarse el SHA verificado del código fuente usado en el archivo.
4. Guardar la versión para el Site existente. Verificar antes de publicar que el SHA embebido, el `commit_sha` pasado a Sites y `source.commit_sha` de la versión guardada son idénticos. Confirmar URL, propietario, acceso, binding `DB`, credenciales WebAuthn y configuración existente.
5. Publicar primero con `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y el release ID vacío/no configurado. Verificar interfaz, esquema MCP v15, identidad y el catálogo esperado. La publicación de una versión del Site necesita autorización específica; el merge de GitHub no la sustituye.
6. Revisar el respaldo lógico y su alcance aceptado, el artefacto exacto y el estado post-publicación. Solo con autorización separada cambiar privadamente las dos compuertas a `true` y fijar `MCP_PRODUCTION_EXECUTION_RELEASE_ID` al SHA exacto embebido. Mantener `MCP_PROPOSALS_ENABLED`, origen HTTPS y credencial de propietario configurados.
7. El propietario inicia personalmente el permiso temporal desde `/approvals/authorization` con su autenticador. La autorización de cinco días no contiene un token para el modelo.
8. Verificar primero lecturas, owner-only, propuestas, aprobación, estado y evidencia. Después, solo siguiendo instrucciones específicas del propietario, probar crear, modificar y completar una tarea real, una por una y verificando persistencia/auditoría/idempotencia. Registrar un gasto pequeño únicamente con todos sus datos confirmados; nunca crear uno ficticio. Probar R3 solo con una operación real expresamente indicada y la aprobación WebAuthn de esa propuesta.
9. Tras cada paso comparar el estado persistido. No corregir balances automáticamente. Un fallo de integridad, dueño, release, autorización, audit o idempotencia detiene la secuencia: revocar permiso, cerrar compuertas a `false / false / null` y diagnosticar antes de reintentar.

## Cierre de emergencia y rollback

- Cerrar inmediatamente configurando `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y eliminando `MCP_PRODUCTION_EXECUTION_RELEASE_ID`; revocar además el permiso R1/R2 y cualquier aprobación pendiente.
- Volver únicamente al artefacto de código anterior si hace falta, con las escrituras cerradas. No restaurar D1 automáticamente. El rollback de Worker no deshace registros, DDL ni migraciones.
- La restauración del respaldo lógico reconstruye solo los registros dentro de su alcance y no garantiza reconstruir todo el estado interno de D1. Cualquier restauración requiere un procedimiento separado y autorización del propietario.

## Referencias

- [Configuración de aprobación humana](HUMAN_APPROVAL_SETUP.md)
- [Política R1/R2/R3](MCP_RISK_BASED_WRITE_AUTHORIZATION.md)
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md)
- [Recuperación MCP](MCP_BACKUP_RECOVERY.md)
