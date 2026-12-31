# Portabilidad de Vida en Orden · Fase 2

## Alcance y resultado

La rama `portabilidad/node-sqlite-fase-2` ensaya identidad web federada y OAuth para MCP sobre el runtime Node + SQLite. Toda ejecución queda limitada al entorno sintético en loopback. El runtime original de Sites conserva su comportamiento predeterminado.

El flujo probado cubre inicio de sesión, perfil, vínculo local, consentimiento, emisión y uso de un token MCP, cierre de sesión y revocación. La prueba de integración usa HTTPS local, un doble de Core y un cliente OAuth ficticio. No se crearon clientes reales, conexiones de ChatGPT ni cambios en Core o Sites.

## Contrato de Caona Identity

Se revisó [Core en el commit 76dcb32](https://github.com/JorgeTonos28/caonalabs_web_portal/tree/76dcb32b76eb3159e46182e536a07a327b199fbf). El [controlador OAuth](https://github.com/JorgeTonos28/caonalabs_web_portal/blob/76dcb32b76eb3159e46182e536a07a327b199fbf/app/Http/Controllers/Auth/InternalOAuthController.php) y la [política de clientes](https://github.com/JorgeTonos28/caonalabs_web_portal/blob/76dcb32b76eb3159e46182e536a07a327b199fbf/app/Services/Identity/InternalOAuthClients.php) exigen un cliente confidencial activo, redirección exacta, Authorization Code, PKCE S256 y `state`. El [perfil protegido](https://github.com/JorgeTonos28/caonalabs_web_portal/blob/76dcb32b76eb3159e46182e536a07a327b199fbf/app/Http/Controllers/Api/V1/MeController.php) devuelve `caona_user_id`, correo verificado y estado de la cuenta mediante `read:me`. El controlador también expone revocación del token del cliente.

La implementación inspeccionada usa Passport. No acredita descubrimiento OAuth para MCP, audiencia del recurso MCP, clientes públicos de ChatGPT ni OIDC completo. Sus rutas están protegidas por configuración y requieren el registro autorizado de una aplicación propia. El código fuente permite evaluar el contrato, pero no acredita su habilitación operativa. La revocación independiente real continúa pendiente de verificación.

## Arquitectura experimental

| Componente | Comportamiento |
| --- | --- |
| Cliente web | `oauth4webapi` valida el retorno y el estado, intercambia el código con PKCE y credencial confidencial, consulta el perfil por HTTPS y solicita revocar el token de Core después de usarlo. Los errores cierran el acceso |
| Vínculo local | El identificador estable de Core se vincula explícitamente con usuario, correo local, rol y espacio. El correo no establece vínculos. Las membresías se revalidan contra SQLite en cada solicitud |
| Sesión web | Identificador aleatorio, cookie `__Host-` con Secure, HttpOnly y SameSite=Lax, duración de 30 minutos, rotación al entrar y revocación local al salir. El cierre y el consentimiento requieren CSRF y origen exacto |
| Perímetro | Elimina cabeceras de identidad y reenvío recibidas del cliente antes de establecer la identidad verificada. Las solicitudes web que modifican estado requieren el origen exacto y conservan las comprobaciones CSRF existentes de la aplicación |
| OAuth MCP | `oidc-provider` actúa como servidor de autorización local. Publica metadatos del recurso y del emisor, Authorization Code con S256, `resource`, revocación y un cliente público predefinido de prueba |
| Autorización MCP | Cada solicitud valida el token opaco emitido localmente, su audiencia, cliente, propietario, alcance `mcp:read` y sesión web asociada. Cerrar la sesión invalida sus concesiones. Las propuestas y escrituras siguen deshabilitadas |
| Contratos MCP | Se conservan los 39 contratos de lectura y los 11 de propuestas. El catálogo experimental publica los 50 y rechaza la ejecución de las 11 propuestas. Un puente optativo traduce el ciclo Streamable HTTP de 2025 a los servicios existentes y conserva el protocolo original de 2026 |

La identidad de Core y los tokens MCP tienen emisores y finalidades independientes. No se reutilizan sesiones, desafíos ni autorizaciones de Sites. El permiso de lectura MCP se limita al propietario y nunca se obtiene de argumentos de herramientas. R1/R2/R3 y los controles WebAuthn quedan para #108.

El puente Streamable HTTP es de respuesta JSON sin sesiones HTTP persistentes. Implementa inicialización, notificación de inicialización, ping, listado y llamadas. Se ensayaron las versiones 2025-11-25, 2025-06-18 y 2025-03-26. Las llamadas modernas siguen usando su validación original. La compatibilidad con una conexión real de ChatGPT queda pendiente.

## Evidencia y reproducción

Con Node 22.16 o posterior, npm y OpenSSL disponibles, ejecutar desde la raíz del repositorio.

```sh
npm ci
npm run test:identity
npm run runtime:build
npm run test:runtime
npm run test:mcp
npm run audit:dependencies
npm run audit:public
npx tsc --noEmit
```

`test:identity` cubre estado y PKCE del cliente Core, perfiles no válidos, caducidad, rotación, revocación, aislamiento de membresías, metadatos OAuth, consentimiento, audiencia, repetición de códigos y denegación de propuestas. `test:runtime` arranca el servidor Next en HTTPS local, autentica un usuario sintético y recorre OAuth y Streamable HTTP hasta el catálogo de 50 contratos. También comprueba que el cierre invalida el acceso MCP.

Para explorar el flujo se puede iniciar la instalación sintética de [fase 1](PORTABILIDAD_FASE_1.md) con `VEO_SYNTHETIC_IDENTITY=oauth`. La ruta `/identity/login` abre el doble local de Core y `/identity/logout` cierra la sesión. No usar credenciales ni datos reales. El modo predeterminado de fase 1 se conserva para sus pruebas.

## Límites y aceptación pendiente

- Las pruebas usan un doble de Core y un cliente predefinido ficticio. Falta una prueba autorizada con una aplicación registrada en Core, su redirección exacta y un perfil real de ensayo. La revocación y suspensión efectivas de Core necesitan validación independiente.
- El servidor OAuth y las sesiones usan almacenamiento acotado en memoria. Reiniciar invalida las sesiones y concesiones. Hace falta diseñar almacenamiento duradero y coordinación entre procesos antes de una instalación operativa.
- El cliente predefinido es sintético. No se habilitan CIMD ni registro dinámico. Una conexión de prueba de ChatGPT requiere autorización específica, URI exacta del cliente y verificación del modo de registro elegido. No se ha modificado el plugin actual.
- El perfil de Core se consulta al iniciar sesión. La sesión local caduca a los 30 minutos. La invalidación inmediata tras suspensión o cierre central requiere un contrato de revalidación y revocación acordado con Core.
- La fase 3 debe validar WebAuthn, privacidad, autorizaciones R1/R2/R3 y el dominio definitivo. Los respaldos aún requieren cifrado y el hosting necesita validar procesos, cuotas y latencia de SQLite síncrono.
- Antes del corte siguen pendientes la comparación con la fuente privada de Sites, la conciliación de datos y el ensayo de retorno.

Referencias de interoperabilidad [Autenticación de plugins de OpenAI](https://developers.openai.com/plugins/build/auth), [autorización MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization) y [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports).
