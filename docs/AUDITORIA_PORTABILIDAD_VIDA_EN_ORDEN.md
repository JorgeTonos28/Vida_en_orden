# Auditoría inicial de portabilidad de Vida en Orden

## Dictamen

La arquitectura preferida es Node.js con SQLite. El análisis inicial identificó una reutilización alta del frontend y de los servicios TypeScript. La fase 0 confirmó esa posibilidad con datos sintéticos. El resultado práctico y sus límites están en el [informe de fase 0](PORTABILIDAD_FASE_0.md).

La decisión de migrar requiere validar el hosting, la identidad, la continuidad de ChatGPT y la recuperación. Se recomienda mantener la instalación actual mientras se realizan esos ensayos.

## Evidencia y alcance

- Base de código [v124 en GitHub](https://github.com/JorgeTonos28/Vida_en_orden/tree/5710fb6d9cb0f411e61eee9a706b0d963a2e16b2).
- La auditoría previa registró metadatos de la versión guardada y publicada en Sites. La comparación completa de la fuente privada sigue pendiente del informe complementario.
- Se reutilizó el inventario operativo disponible de las aplicaciones existentes en PremiumHosting. Su vigencia debe confirmarse para una instalación nueva.
- No se consultaron filas de negocio para preparar este informe. Las pruebas posteriores de fase 0 usaron datos sintéticos.

Este documento resume la evidencia técnica. Se omiten identificadores privados de Sites, cuentas, hosts, rutas internas, credenciales y datos de usuarios.

El [complemento de origen v124](PORTABILIDAD_AUDITORIA_ORIGEN_V124.md) distingue la evidencia productiva disponible de la reconstrucción local y documenta los bloqueos pendientes.

## Arquitectura actual

| Componente | Estado y dependencia |
| --- | --- |
| Interfaz | React y TypeScript con Vinext/Next.js, páginas y componentes compartidos |
| API | Rutas web para estado, acciones, privacidad, notificaciones, respaldo y aprobaciones |
| Dominio | Servicios TypeScript para hogar, tareas, agenda, finanzas, compras y relaciones |
| Persistencia | D1 con SQL y migraciones Drizzle, índices y triggers |
| Identidad | Cabeceras verificadas por Sites, política de propietario y ámbitos de miembros |
| Privacidad | Sesiones de desbloqueo, CSRF y WebAuthn ligados al origen HTTPS |
| MCP | JSON-RPC por HTTPS, catálogo de lectura y motor de propuestas con autorizaciones por riesgo |
| Operación | Workers, configuración de bindings y mecanismos del proveedor para ejecución y datos |

Los importes se representan en unidades monetarias menores enteras. Los totales se calculan desde registros y relaciones. La portabilidad debe conservar estas reglas y sus pruebas.

## Capacidades de destino observadas

| Capacidad | Evidencia histórica y límite |
| --- | --- |
| cPanel y WHM | El entorno dispone de herramientas de gestión. El alta efectiva y los recursos de una cuenta independiente requieren verificación autorizada |
| SSH | Se obtuvo inventario de solo lectura del entorno existente. Esta evidencia no acredita permisos en una cuenta nueva |
| Node.js | Se observaron runtimes Node 22 y 24 y disponibilidad del gestor de aplicaciones. Falta ensayar ejecución persistente, reinicio y proxy HTTPS |
| PHP y bases de datos | PHP, MariaDB y SQLite estaban disponibles en el inventario. Node y SQLite fueron elegidos para la fase 0 |
| CloudLinux | Hay aislamiento y cuotas por cuenta. CPU, memoria, I/O, procesos y solicitudes simultáneas requieren medición bajo carga representativa |
| HTTPS y dominios | Los servicios existentes respondieron por HTTPS. El nuevo dominio y su certificado requieren configuración autorizada |
| Cron y recuperación | Se observó soporte de cron y procedimientos de respaldo existentes. La restauración específica de SQLite en hosting sigue pendiente |
| MCP remoto | Un proceso Node detrás de HTTPS es una opción plausible. El contrato OAuth, los límites del proxy y los reinicios requieren un ensayo separado |

La opción preferida para el ensayo es una cuenta cPanel independiente, sujeta a confirmación de capacidad y autorización. No se creó una cuenta, dominio o servicio.

## Compatibilidad y decisión

| Alternativa | Ventaja | Riesgo principal |
| --- | --- | --- |
| Conservar Workers y D1 | Menor cambio de runtime | Dependencia del proveedor y necesidad de sustituir identidad de Sites |
| Node y SQLite | Reutilización de dominio y contratos, validada en fase 0 | Operación persistente, identidad y recuperación pendientes |
| Laravel y otra base | Aprovechamiento de experiencia PHP | Reescritura del dominio y mayor riesgo de divergencia financiera |

La fase 0 favorece Node y SQLite. Laravel y MariaDB quedan reservados para un impedimento técnico demostrado.

## Datos y seguridad

La exportación lógica actual cubre datos de negocio del propietario, con límites en Compras. Su restaurador rechaza colecciones de Compras pobladas y conserva la auditoría exportada como referencia. El JSON excluye esquema físico, ledger, identidad de instalación y estado interno de MCP.

Una migración completa requiere inventariar tablas, índices, triggers y relaciones. Se necesita un snapshot consistente que preserve identificadores, preferencias, fondos, auditoría e importes. El ensayo debe comparar conteos y hashes, validar claves foráneas y conciliar saldos y resultados derivados.

El cambio de origen requiere nuevas inscripciones WebAuthn. Las sesiones y permisos anteriores deben invalidarse o quedar confinados al origen anterior. Los permisos temporales R1/R2 se vinculan a propietario, instalación, origen, release y catálogo. R3 requiere aprobación de la propuesta concreta. La autenticación MCP debe validar el sujeto, el recurso, el alcance y la vigencia en cada solicitud.

## Continuidad de ChatGPT

El transporte MCP debe estar disponible por HTTPS y ofrecer un flujo OAuth compatible con el cliente. La evaluación de Caona Identity requiere comprobar el contrato efectivo de descubrimiento, registro de clientes, audiencia, PKCE, scopes y revocación. La conexión productiva se mantiene intacta hasta una autorización específica.

La prueba de fase 0 valida transporte y herramientas con una credencial sintética local. La aceptación con ChatGPT necesita una conexión de prueba autorizada y controles de identidad reales.

## Riesgos y recuperación

- Una exportación parcial puede perder Compras, auditoría o relaciones financieras. Verificar cobertura por tabla antes de aceptar el snapshot.
- SQLite requiere almacenamiento con bloqueo fiable, política de escritura y mediciones de concurrencia. Ensayar copias consistentes y restauración cifrada.
- Las cabeceras de identidad sólo pueden proceder de un perímetro autenticado. Rechazar suplantación, accesos de otros propietarios y solicitudes sin autorización.
- El corte necesita una barrera común de escrituras, conciliación final y un único escritor. Si el destino ya recibió cambios, el retorno exige reconciliar el delta.
- El rollback de código no restaura datos. El plan debe especificar copia, custodia, tiempo de recuperación y criterios de parada.

## Estimación y próximos pasos

La estimación inicial de 27–50 días-persona quedó revisada tras la fase 0. El rango base actual es de 21–38 días-persona, con 4–8 adicionales si hace falta un servidor de autorización adicional. Son rangos de ingeniería sujetos a validación del hosting y de identidad.

La fase 1 consolida runtime, persistencia, rendimiento y recuperación local. El seguimiento está en #106 y el programa completo en #105. Los cambios productivos, datos reales y pruebas en hosting requieren autorizaciones independientes.
