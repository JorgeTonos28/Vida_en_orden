# Vida en Orden · Portabilidad, fase 0

## Resultado

Node.js y SQLite permiten ejecutar localmente la interfaz Next.js, las API y el servidor MCP existentes. La prueba usa una base nueva en memoria y datos sintéticos. Se creó y consultó una tarea desde HTTPS y se leyó mediante MCP. El adaptador también ejecutó el ensayo existente de propuestas financieras y no financieras sobre SQLite.

El resultado acredita reutilización local. La publicación en PremiumHosting sigue pendiente de una prueba de ejecución persistente, recursos y HTTPS en una cuenta autorizada. La conexión de ChatGPT con OAuth y las aprobaciones WebAuthn en el dominio definitivo siguen pendientes.

No se desplegó nada, no se consultaron filas reales y no se modificaron Sites, DNS, cuentas cPanel, Core ni el plugin. Los cambios se publicaron en la rama `portabilidad/node-sqlite-fase-0` para revisión en el [PR #112](https://github.com/JorgeTonos28/Vida_en_orden/pull/112), basada en [v124 de GitHub](https://github.com/JorgeTonos28/Vida_en_orden/tree/5710fb6d9cb0f411e61eee9a706b0d963a2e16b2). La igualdad byte a byte con la fuente privada de Sites no está acreditada.

## Evidencia y alcance

La referencia operativa fue `safe-production-ops` del perfil global. No declara versión semántica. La copia local se contrastó con la revisión operativa anterior. La propuesta de infraestructura del PR 39 estaba en borrador en esa revisión. Se aplicaron sus límites a la preparación local y se reutilizó el inventario existente. Esta fase no efectuó nuevas conexiones SSH al hosting.

| Evidencia | Alcance |
| --- | --- |
| Código | [Repositorio sincronizado](https://github.com/JorgeTonos28/Vida_en_orden/commit/5710fb6d9cb0f411e61eee9a706b0d963a2e16b2), mensaje v124 |
| Sites | La auditoría anterior registró versión 124 y metadatos de publicación. No se obtuvo una copia verificable de todos los archivos privados |
| Hosting | Se reutilizó el inventario de Core, Vamo y Presto. No se acreditó ejecución persistente de Node en una cuenta nueva |
| Skill | Instrucciones y referencias locales verificadas. Su presencia no concede acceso ni permisos en el servidor |
| Entorno local | Windows, Node 22.22.1, npm 10.9.4. `node:sqlite` emite aviso experimental en esta versión |

El alcance autorizado fue desarrollo y pruebas locales con datos sintéticos. Se excluyeron despliegues, cambios de producción, migración de datos reales y modificaciones del plugin.

## Qué se reutilizó

| Componente | Resultado local | Trabajo pendiente |
| --- | --- | --- |
| React, componentes, páginas y estilos | Misma interfaz compilada con Next.js | Pruebas de navegador, accesibilidad y cargas representativas |
| Servicios de hogar y finanzas | Se ejecutaron sin reescribir reglas de negocio | Validación con historial sintético grande y concurrencia |
| SQL y 35 migraciones | Se aplicaron en una base SQLite nueva | Ensayar una copia íntegra de una instalación existente y verificar sus diferencias |
| API web | Rutas existentes operativas sobre Node HTTPS | Sustituir identidad de Sites por sesiones autenticadas reales |
| MCP | JSON-RPC existente, lectura y catálogo operativos sobre HTTPS | OAuth interoperable, registro de cliente y validación con ChatGPT |
| Propuestas y aprobaciones | Ensayo de dominio con autenticadores sintéticos sobre SQLite | Integración real con WebAuthn en el nuevo origen, controles de despliegue y revisión |
| Privacidad | Se conservó el código y sus comprobaciones de origen y CSRF | Reinscripción de autenticadores y pruebas con navegador y dispositivo reales |
| Notificaciones | Ruta y lógica compiladas | Verificar entrega, cron y ciclo de procesos según el hosting elegido |

No se introdujeron Laravel ni MariaDB. La lógica de dominio sigue siendo TypeScript. No se reescribió el catálogo MCP.

### Sustituciones necesarias

| Área | Adaptación pendiente |
| --- | --- |
| Identidad de Sites | Sustituir las cabeceras confiables de Sites por un perímetro autenticado, sesiones y autorización de miembros. Mantener los identificadores y ámbitos de cada propietario |
| MCP remoto | Añadir OAuth interoperable y validación de audiencia, scopes y revocación por solicitud. Conservar el motor de propuestas y sus políticas |
| Operación | Sustituir el binding y la configuración de Workers por un proceso supervisado, secretos privados, registros saneados y recuperación SQLite |
| Aprobaciones | Emitir identidad de instalación y sello de release verificables. Reinscribir WebAuthn y ensayar las autorizaciones sin habilitar escrituras prematuramente |

Conservar Workers y D1 reduce cambios de plataforma, pero mantiene una dependencia externa que requiere aprobación. Node y SQLite conservan la lógica de dominio con los adaptadores probados. Laravel exigiría portar esa lógica y carece por ahora de un impedimento técnico demostrado que justifique hacerlo.

## Adaptaciones experimentales

El adaptador `platform/sqlite/d1.ts` implementa el subconjunto usado de `prepare`, `bind`, `first`, `all`, `run`, `raw`, `batch` y `withSession`. Usa claves foráneas, lotes con `BEGIN IMMEDIATE`, confirmación y rollback. Rechaza lotes de otra conexión e enteros fuera del rango seguro de JavaScript. `withSession` opera sobre una conexión local y no ofrece réplicas ni bookmarks de D1.

El proceso Node enlaza el binding de base de datos a través de un puente de servidor. Las rutas se compilan para Node y conservan la lógica existente. Se añadió un identificador de instalación que falla cerrado ante valores inválidos o ambiguos. La compilación original de Workers también terminó con una ficha sintética de configuración. No se verificó su ejecución desplegada.

`platform/node/server.mjs` crea una base desechable en memoria y escucha sólo en `127.0.0.1` con HTTPS. La pasarela de prueba valida el host y el origen, descarta cabeceras de identidad recibidas y usa credenciales sintéticas distintas para sesión web y MCP. La cookie es segura y de acceso HTTP exclusivo. Las propuestas y escrituras MCP permanecen deshabilitadas. Esta pasarela y sus tokens fijos de prueba no constituyen autenticación apta para producción.

Los finales de línea LF se fijaron para SQL y el manifiesto generado. Con CRLF, el verificador encontró diferencias de firmas. Tras normalizarlos, el manifiesto pasó sin modificar sus contenidos.

## Pruebas y resultados

| Prueba | Resultado observado |
| --- | --- |
| `npm run poc:build` | Aprobada, compilación Next.js y TypeScript |
| `npm run test:poc` | Aprobada, HTTPS, sesión, tarea sintética, lectura MCP, catálogo, rechazo de suplantación, CSRF y discrepancia de cabecera MCP |
| `npm run test:sqlite` | 4 aprobadas, lotes y rollback, FK, triggers, JSON, dinero entero, reapertura, WAL y copia SQLite restaurable |
| Ensayo de operaciones MCP sobre SQLite | 103 operaciones distintas en 138 ejecuciones, con firmas sintéticas, delta exacto, auditoría e idempotencia |
| Suite MCP sin los tres archivos de D1 local | 294 aprobadas, 0 fallidas |
| D1 local con workerd | Aprobadas las pruebas de rollback e idempotencia, lotes de 40 listas y el mismo ensayo integral de 103 operaciones y 138 ejecuciones |
| `npm run test:finance` | 35 aprobadas |
| `npm run test:recovery` | 33 aprobadas en cuatro grupos |
| `npm run test:identity-poc` | 3 aprobadas con transporte simulado |
| `npm run verify:schema` | Aprobada tras fijar LF, sin cambios Drizzle y manifiesto MCP v34 válido |
| TypeScript y lint completo | Aprobados. Lint informa 7 advertencias existentes y 0 errores |
| Auditoría de fuente pública | 517 archivos revisados, 0 hallazgos |
| Compilación original Vinext | Aprobada con una ficha temporal sintética, eliminada después |

El primer intento de verificación de esquema falló por finales de línea. El primer chequeo TypeScript mezcló tipos generados por Vinext y Next. Se repitieron ambos tras corregir el entorno local y pasaron. El ensayo integral contra workerd terminó en unos 695 segundos. El ensayo SQLite final tardó unos 27 segundos. Son duraciones observadas en condiciones distintas, sin valor de comparación de rendimiento productivo.

## Rendimiento exploratorio

El comando `npm run benchmark:sqlite` ejecutó cinco lecturas por tamaño con datos sintéticos en memoria. Las medianas incluyen consultas y conversión de filas. Se midió también el retraso hasta el siguiente turno del bucle de eventos.

| Tareas | Estado completo | Búsqueda MCP, límite 50 |
| --- | --- | --- |
| 100 | 3,94 ms | 7,01 ms |
| 1.000 | 44,38 ms | 55,16 ms |
| 5.000 | 151,52 ms | 215,42 ms |

Con 5.000 tareas, el siguiente turno tardó aproximadamente 153 ms para el estado y 215 ms para la búsqueda. Una ejecución simultánea con otras pruebas alcanzó 264 ms y 385 ms respectivamente. Son mediciones locales y la carga concurrente introduce variación. El driver síncrono puede bloquear el bucle de Node. Conviene medir disco, historial financiero, concurrencia y límites LVE antes de elegir entre conexión directa y un proceso de trabajo dedicado.

## Identidad y continuidad de ChatGPT

El controlador OAuth de Core exige cliente confidencial, redirect URI exacta, código y PKCE S256. La resolución de clientes limita clientes y scopes. El perfil devuelve un identificador Caona, correo verificado y cuenta individual activa.

`platform/identity/caona-experiment.ts` ensaya un cliente web confidencial con transporte simulado. Comprueba estado de un solo uso, PKCE, expiración, origen del callback, alcance esperado y propietario explícito. No expone el token al navegador. No se conectó a Core, no se registró un cliente y el experimento no está integrado en la pasarela.

Caona Identity es candidata para el acceso web mediante un backend de sesión. Faltan verificar en el entorno autorizado los flags efectivos, el registro del cliente, la revocación y la política de sesiones. La identidad debe vincularse por identificador estable con el propietario y su ámbito de datos existente. No se debe confiar en cabeceras enviadas por Internet.

Para MCP, el cliente confidencial observado no acredita por sí solo compatibilidad con ChatGPT. Faltan metadatos de recurso protegido, descubrimiento del servidor de autorización, registro de clientes compatible, audiencia o recurso del token, scopes por operación y revocación efectiva. El transporte JSON-RPC local funcionó con un token sintético, que ChatGPT no puede usar como sustituto del flujo OAuth. La integración deberá validarse contra la [guía de OpenAI](https://developers.openai.com/plugins/build/auth) y la [autorización MCP](https://modelcontextprotocol.io/specification/2026-07-28/basic/authorization). Si Core no ofrece el contrato necesario, evaluar un servidor de autorización compatible o una pasarela explícita con responsabilidades y credenciales separadas.

Los permisos R1 y R2 requieren la autorización temporal WebAuthn vigente del propietario. R3 requiere una firma específica de propuesta, revisión y digest, con la ventana productiva de 60 segundos. Los controles existentes permanecen cerrados en el servidor de prueba. El nuevo origen exige reinscribir autenticadores bajo el RP ID correspondiente. Las sesiones, desafíos y permisos anteriores no deben copiarse como si siguieran siendo válidos. Hay que preparar una reinscripción autenticada y un procedimiento de recuperación antes del corte.

## Datos y recuperación

La exportación lógica actual incorpora el estado de hogar y finanzas del propietario y puede incluir Compras y auditoría. [El contrato de respaldo](../lib/backup/logical.ts) declara que Compras no se restaura desde JSON, limita sus colecciones a 5.000 filas y trata la auditoría exportada como referencia. Excluye el esquema físico, la identidad de instalación y el estado interno de MCP. Por ello, el JSON no basta para una migración integral.

La siguiente fase debe ensayar una exportación completa y coherente mediante un mecanismo autorizado de D1. Antes de transferir, identificar todas las tablas, índices, triggers, ledger y ámbitos. Coordinar una barrera de escritura para el snapshot. Preservar identificadores, relaciones, enteros monetarios, JSON, fechas, preferencias, fondos propios y de terceros y auditoría. Separar los secretos y las credenciales que deban volver a emitirse.

En una base aislada, cargar el snapshot de prueba y comparar conteos y hashes canónicos por tabla. Ejecutar `foreign_key_check` e `integrity_check`. Contrastar saldos, presupuestos, obligaciones, fondos, relaciones y lecturas MCP. La prueba de copia SQLite valida un mecanismo local, pero todavía faltan cifrado, retención, respaldo externo y ensayo en el hosting.

## Riesgos y decisiones pendientes

| Riesgo | Tratamiento antes del corte |
| --- | --- |
| Proceso Node persistente en cPanel | Confirmar versión, gestor de aplicaciones, reinicio automático, proxy HTTPS, límites y aislamiento en una cuenta separada autorizada |
| SQLite y carga concurrente | Medir latencia, bloqueos y disco en el destino. Diseñar escritor único, WAL y tiempos de espera |
| Identidad y MCP | Verificar OAuth con ChatGPT, propietario, scopes, revocación y aislamiento. Mantener escrituras deshabilitadas hasta validar aprobaciones |
| WebAuthn | Probar nueva inscripción, recuperación, sesiones, CSRF y R3 en el origen HTTPS definitivo |
| Datos incompletos | Diseñar exportación integral de D1 y reconciliación. No usar el JSON como única fuente |
| Recuperación | Ensayar restauración cifrada y verificación de integridad con copias sintéticas y un plan de retorno |
| Sitio privado | Obtener comparación de archivos de v124 por una vía oficial antes de fijar la versión de corte |

No se creó una cuenta cPanel. La posibilidad de una cuenta independiente sigue sujeta al alta y recursos confirmados por el reseller. No se verificó un runtime Node persistente ni el acceso a una cuenta de prueba durante esta fase.

## Estimación revisada

Los rangos son días-persona de trabajo de ingeniería futuro. Suponen una persona familiarizada con TypeScript, SQLite y la aplicación. Excluyen esperas de proveedor y autorizaciones. La experiencia local reduce la incertidumbre del adaptador, pero no la del hosting ni de OAuth.

| Fase | Días-persona |
| --- | --- |
| Consolidar runtime, límites y pruebas de carga | 3–5 |
| Integrar identidad web y OAuth MCP compatible | 5–9 |
| Validar WebAuthn, R1/R2/R3 y privacidad de extremo a extremo | 3–6 |
| Exportación integral, importación y reconciliación | 4–7 |
| Ensayo de hosting, operación y recuperación | 3–6 |
| Pruebas de aceptación, corte y retorno | 3–5 |
| Total base | 21–38 |

Si se necesita construir o incorporar un servidor de autorización adicional, reservar 4–8 días más y revisar el alcance. El total condicionado sería 25–46 días-persona. La tarifa interna y los costos de dominio, almacenamiento cifrado, identidad y capacidad adicional del hosting requieren confirmación. Los datos reales y el corte no se han ensayado.

## Siguiente fase

Recomiendo continuar en Sites mientras se prueba una instalación aislada de Node y SQLite. El siguiente hito es acreditar persistencia, reinicio, HTTPS, cuotas y restauración en el hosting. En paralelo de diseño, cerrar el contrato de identidad y OAuth con evidencia de Core y una conexión de ChatGPT de prueba autorizada. Si esos puntos pasan, realizar un ensayo integral con un snapshot sintético, reconciliar y preparar el plan de corte con autorización separada.

## Reproducción local

Requiere Node 22.22.1 para reproducir el entorno probado. La prueba HTTPS genera certificados temporales con OpenSSL. Si OpenSSL no está en `PATH`, se puede indicar `OPENSSL_BIN`. Los scripts usan exclusivamente datos sintéticos.

```powershell
npm.cmd ci --ignore-scripts --no-audit --no-fund
npm.cmd run poc:build
npm.cmd run test:poc
npm.cmd run test:sqlite
npm.cmd run test:identity-poc
npm.cmd run benchmark:sqlite
npm.cmd run test:finance
npm.cmd run test:recovery
npm.cmd run test:mcp
npm.cmd run lint
npm.cmd run verify:schema
```

La prueba completa de operaciones contra D1/workerd puede tardar varios minutos. La ejecución manual de la pasarela requiere opt-in `VEO_SYNTHETIC_POC=1`, archivos TLS locales y dos tokens sintéticos distintos. El servidor siempre inicia una base vacía en memoria. No acepta una ruta de base de datos productiva.
