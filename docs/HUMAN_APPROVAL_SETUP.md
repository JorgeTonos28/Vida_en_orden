# Aprobación humana y autorización de ejecución productiva

## Estado de seguridad

El código integrado conserva las 31 herramientas de lectura y expone las herramientas de propuestas y aprobaciones mediante la configuración MCP correspondiente. La autorización productiva está preparada en código, pero sigue desarmada: `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`. Ningún permiso `synthetic-qa`, argumento `confirmed: true` ni cambio aislado de configuración habilita escrituras de negocio. La fusión del código no configura credenciales ni acredita una aprobación humana alojada.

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

### Autorización de ejecución productiva preparada\n\nLa política productiva vuelve a leer y verificar la aprobación WebAuthn exacta antes de ejecutar. Exige coincidencia de propietario, instalación D1, origen HTTPS, release, catálogo, propuesta, revisión y digest; confirma la evidencia y el desafío consumido. El resultado de autorización conserva su vencimiento dentro del guard del lote atómico del motor, con idempotencia y auditoría. La aprobación no es un token reutilizable ni un permiso permanente.

### Condiciones para cualquier habilitación futura\n\nAntes de una futura habilitación se requiere un cambio de código explícito, revisado y con CI aprobado; configurar fuera del repositorio una credencial WebAuthn fijada para el propietario y el origen exacto del Site; identificar el release exacto revisado; validar el flujo en un entorno aislado; y obtener la autorización administrativa y del propietario para publicar y habilitarlo. Solo entonces podría fijarse un release productivo en código y abrirse el gate en un cambio posterior revisable. No hay activación alojada ni configuración productiva realizada por este PR.

En una futura activación productiva, la autorización para ejecutar comienza en el `approved_at` de la misma fila de aprobación asociada a la evidencia WebAuthn y vence a los 60 segundos. Se exige `now >= approved_at` y `now < approved_at + 60_000`; el vencimiento entregado al motor es el mínimo entre la expiración de la propuesta y `approved_at + 60_000`. Cada comprobación vuelve a verificar la evidencia, pero no renueva ni desplaza ese plazo. El TTL propio de la propuesta (hasta diez minutos) no extiende la ventana posterior a la firma.

Para retirar una credencial, quitarla de la configuración de esa instalación y cancelar propuestas pendientes/aprobadas antes de cualquier activación futura. No registrar claves nuevas a través de MCP. Ante pérdida/compromiso de una credencial, usar el control administrativo del Site y no publicar sus valores.

## Migración y rollback

0009 solo añade desafíos de registro con propietario, caducidad y consumición. Ninguna migración modifica saldos o entidades productivas. Revertir al código anterior con propuestas deshabilitadas deja tablas aditivas inactivas. No borrar tablas/restaurar D1 como rollback ordinario. El registro y las propuestas contienen datos del propietario y requieren una política de retención de desarrollo; el endurecimiento y recuperación se entregan separadamente.

0010 invalida propuestas y aprobaciones anteriores sin evidencia durable. Deshabilitar propuestas y drenar requests al aplicar el upgrade; preparar nuevas versiones después. El diff incluye efectos por acción y el impacto financiero calculado, también ligado a la huella. La firma/evidencia permanece después del commit y una clave retirada se deniega antes de una ejecución nueva.
