# Aprobación humana y autorización de ejecución productiva

## Estado de seguridad

El código integrado conserva las herramientas de lectura y expone propuestas/aprobaciones según la configuración MCP. En `main`, los valores por defecto siguen fail-closed (`false / false / null`). El runtime productivo solo queda armado cuando ambas variables booleanas privadas valen exactamente `true`, el SHA de release esperado coincide con el SHA que el build estampó en el Worker y existe una credencial WebAuthn válida. Un permiso `synthetic-qa`, `confirmed: true`, un build sin SHA o un cambio parcial de variables no habilita producción.

Las propuestas caducan en diez minutos. La aprobación firma un desafío aleatorio vinculado en D1 al propietario, propuesta, revisión y digest. El endpoint humano exige identidad de Sites, política owner-only, origen HTTPS exacto, CSRF y WebAuthn con presencia/verificación de usuario. El modelo no dispone de herramienta approve ni de inscripción de claves de confianza.

## Evidencia y decisiones

Se consultaron [MCP de OpenAI](https://developers.openai.com/plugins/build/mcp-server), [SimpleWebAuthn 14.1](https://simplewebauthn.dev/docs/packages/server) y [D1.batch](https://developers.cloudflare.com/d1/worker-api/d1-database/). Las herramientas de Sites y la documentación consultada no proporcionaron una prueba firmada específica de aprobación de negocio verificable por este servidor. Esto es el resultado de la investigación, no una afirmación de inexistencia de toda API de aprobación. Una aprobación de llamada del host/API de Responses no se equipara automáticamente a nuestra evidencia de propietario + digest + revisión.

Se implementa el canal alternativo del plan maestro: página autenticada del Site y WebAuthn oficial. Firmas y registros sintéticos se prueban criptográficamente, con denegaciones; **no certifican interacción humana real, hardware ni una integración alojada**. Attestation `none` no certifica fabricante/hardware. La confianza depende de que el administrador fije personalmente la credencial legítima; no debe fijar candidatos de un modelo o tercero. Los contadores cero admiten passkeys sincronizadas; los desafíos únicos impiden replay, sin prometer detección de todos los clones de una clave comprometida.

## Preparar una instancia de desarrollo

No actualizar la instalación personal ni el Site original para probar esto. Usar una instancia de desarrollo privada, con D1 ficticia propia y acceso solo del propietario.

Seguir primero SITES_METADATA_BOOTSTRAP.md: usar la proyección de esquema sin modificar SQL originales; el primer POST autenticado de registro o preparación inicializa metadatos atómicamente y ninguna lectura lo hace. verify:hosting debe pasar en el candidato privado. Los ensayos de desarrollo descritos en DEVELOPMENT_PROGRESS corresponden únicamente a sus instalaciones y datos sintéticos; no demuestran aprobación humana productiva ni describen el estado de la instalación personal.

1. Integrar/revisar las dependencias de PR en orden, o instalar la rama exacta de desarrollo indicada en DEVELOPMENT_PROGRESS. Ejecutar suite y build.
2. Validar 0000–0012 en D1 local; el índice de 0012 es obligatorio para el candidato de auditoría aún no desplegado. Para Sites publicar la proyección de esquema preparada desde el commit limpio según SITES_METADATA_BOOTSTRAP; no aplicar la cadena mixta original a ciegas ni sustituirla por ORM sin triggers. La primera preparación inicializa metadata_version=1 e invalida planes anteriores; conserva negocio, identidad/revisión existentes y recibos.
3. Configurar privadamente `MCP_OWNER_USER_ID` y/o `MCP_OWNER_EMAIL` de esta instalación. Configurar `MCP_PROPOSALS_ENABLED=true` y `MCP_APPROVAL_ORIGIN` con el origen HTTPS exacto de **este** Site (sin slash/ruta). No ponerlo en el manifiesto público.
4. Dejar `MCP_APPROVAL_CREDENTIALS` ausente o `[]`. Esto permite probar preparación/denegaciones, pero no aprobar con una clave sin fijar.
5. Publicar únicamente la versión de desarrollo autorizada. Abrir `/approvals/enroll` directamente, iniciar sesión como propietario y pulsar «Crear credencial con mi autenticador». Completar el control del sistema personalmente.
6. La página verifica el registro y entrega un candidato de clave pública. No lo activa. El administrador debe comprobar que corresponde al proceso que acaba de realizar y fijar ese JSON en la variable privada `MCP_APPROVAL_CREDENTIALS` mediante Sites. No copiarlo al repositorio. Nunca fijar una clave generada/proporcionada por el modelo. La página no recibe la clave privada.
7. Desplegar la nueva configuración en el mismo Site de desarrollo según su flujo. Si cambia el origen/RP ID, registrar otra credencial; no relajar el chequeo de origen.
8. Actualizar la conexión/plugin de desarrollo y verificar el catálogo y las herramientas que estén habilitadas por configuración. Preparar una tarea `UAT Synthetic approval` y pedir request_approval. Abrir el enlace, revisar todos los efectos y la huella/versión/caducidad; pulsar «Aprobar esta versión» y completar el autenticador.
9. Consultar get_approval_status: APPROVED para esa versión; no debe existir una tarea persistida. Pedir commit debe devolver writes_disabled incluso con esa aprobación. El alta/aprobación no habilita escrituras por sí misma.

La configuración y los IDs pertenecen exclusivamente a cada instalación. No sustituir los headers autenticados con argumentos del modelo ni usar el fallback local de la UI para este canal: las APIs de aprobación no tienen ese fallback.

## Habilitación futura y revocación

Todavía **no autorizada por esta entrega**: las escrituras productivas no están habilitadas ni desplegadas. La autorización de producción se mantiene separada de la ruta `synthetic-qa`: un permiso o credencial de QA solo sirve para datos sintéticos y nunca satisface la política productiva.

### Política proporcional al riesgo preparada en PR

La política de autorización proporcional al riesgo y el permiso de cinco días se documentan en [MCP_RISK_BASED_WRITE_AUTHORIZATION.md](MCP_RISK_BASED_WRITE_AUTHORIZATION.md). R1/R2 usan un permiso WebAuthn del propietario con alcance, instalación, origen, release y catálogo limitados; su vencimiento absoluto parte de `authorized_at`, admite revocación y se vuelve a validar por operación y dentro del lote atómico. R3 continúa con WebAuthn por propuesta y la caducidad fija de 60 segundos desde `approved_at`. El contrato de preparación muestra campos declarados como expresos, referencias del Site que se verificaron e inferencias declaradas; el servidor bloquea valores requeridos faltantes.

El PR de preparación no cambia variables, publica Sites ni habilita ejecución. El permiso temporal no puede emitirse mientras la configuración productiva no esté completa y aprobada.

### Autorización productiva R3 por propuesta

La política productiva vuelve a leer y verificar la aprobación WebAuthn exacta antes de ejecutar. Exige coincidencia de propietario, instalación D1, origen HTTPS, release, catálogo, propuesta, revisión y digest; confirma la evidencia y el desafío consumido. El resultado de autorización conserva su vencimiento dentro del guard del lote atómico del motor, con idempotencia y auditoría. La aprobación no es un token reutilizable ni un permiso permanente.

### Condiciones para cualquier habilitación futura

Antes de habilitar producción: CI y revisión deben estar aprobados; publicar el artefacto de un commit exacto cuyo SHA se haya estampado durante el build; comprobar que Sites reporta ese mismo SHA; conservar la credencial y el origen fijados por el propietario; y obtener autorización específica para publicar y configurar las variables privadas. El propietario aceptó expresamente el riesgo residual de usar un respaldo lógico como mecanismo principal: no equivale a un snapshot integral de D1 ni cubre todo el DDL, ledger, triggers, índices, metadatos internos o filas excluidas. Esta limitación queda documentada y no bloquea por sí sola esta entrega ni una futura activación. Las dos compuertas booleanas y el SHA se configuran fuera del repositorio, sin relajar WebAuthn ni los controles de ejecución. Este PR no publica, no cambia variables y no activa escrituras.

Para R3, la autorización para ejecutar comienza en el `approved_at` de la misma fila de aprobación asociada a la evidencia WebAuthn y vence a los 60 segundos. Se exige `now >= approved_at` y `now < approved_at + 60_000`; el vencimiento entregado al motor es el mínimo entre la expiración de la propuesta y `approved_at + 60_000`. Cada comprobación vuelve a verificar la evidencia, pero no renueva ni desplaza ese plazo. El TTL propio de la propuesta (hasta diez minutos) no extiende la ventana posterior a la firma. R1/R2 usan la política temporal de cinco días y nunca pueden usarla para R3.

Para retirar una credencial, quitarla de la configuración de esa instalación y cancelar propuestas pendientes/aprobadas antes de cualquier activación futura. No registrar claves nuevas a través de MCP. Ante pérdida/compromiso de una credencial, usar el control administrativo del Site y no publicar sus valores.

## Release productivo

La preparación reproducible y el orden exacto de respaldo, publicación, activación R1/R2 y aprobación R3 están en [PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md](PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md). El release ID de runtime debe coincidir con el SHA compilado en el Worker y con `source.commit_sha` de la versión guardada. No se debe derivar el ID únicamente de la variable de ejecución que se está validando.

## Migración y rollback

La rama de autorización por riesgo agrega `0015_married_butterfly.sql`, que crea únicamente tablas e índices técnicos para desafíos y permisos temporales. No cambia saldos, entidades financieras ni las migraciones históricas ya aplicadas. El instalador portable valida el esquema existente y añade lo que falte mediante su manifiesto fijo; no altera manualmente `d1_migrations`.

La primera publicación debe conservar cerrada la ejecución de negocio. Si se revierte el código, las tablas aditivas quedan inactivas; no borrar tablas ni restaurar D1 como rollback ordinario. El diff, el digest, la revisión, la auditoría y las evidencias continúan ligados a cada propuesta. Una clave retirada se deniega para nuevas ejecuciones.
