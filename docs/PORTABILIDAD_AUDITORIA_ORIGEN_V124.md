# Vida en Orden · Auditoría complementaria de origen v124

## Alcance y conclusión

Este complemento documenta las verificaciones pendientes para el programa de portabilidad de #105. La referencia pública es `5710fb6d9cb0f411e61eee9a706b0d963a2e16b2`. La fase 0 se revisa en #112 hacia `portabilidad/node-sqlite`. La aplicación de Sites permanece como única instalación productiva.

La auditoría anterior confirmó los metadatos de v124 y el estado MCP. Esta revisión consulta la coordinación de GitHub y las capacidades administrativas disponibles. No vuelve a probar la fase 0 ni invoca rutas productivas. No se accedió a filas de negocio ni se iniciaron exportaciones, rotaciones, publicaciones o cambios de datos.

| Verificación | Resultado | Impacto y siguiente evidencia |
| --- | --- | --- |
| Fuente privada frente a GitHub | Parcial. La correspondencia de versión fue documentada en la auditoría anterior. No se obtuvo el árbol privado | Queda pendiente la paridad archivo por archivo antes de fijar el corte |
| Catálogo D1 productivo | Parcial. El listado anterior entregó 50 nombres, sin DDL ni ledger | Solicitar catálogo y ledger al operador con acceso autorizado |
| Diferencias de esquema | Indeterminadas en producción. Las 35 migraciones reconstruyen 126 tablas locales | Comparar definiciones reales antes de importar datos |
| SIWC | Rotaciones históricas documentadas, invalidación independiente pendiente | #54 conserva el seguimiento. Solicitar constancia administrativa saneada |
| Exportación integral | Existe una vía nativa de Cloudflare condicionada a acceso administrativo. Sites no ofrece exportación nativa en el conector disponible | Confirmar con el operador acceso, alcance, punto de captura y ventana de disponibilidad |

La fase 0 demuestra reutilización local con datos sintéticos. El corte sigue condicionado al catálogo real, la recuperación, la identidad y la operación en hosting.

## Fuente y empaquetado

La auditoría anterior registró la versión guardada y publicada y el commit privado informado por Sites. La referencia pública de v124 y el PR de sincronización #104 identifican la proyección de GitHub. El árbol público tenía 503 archivos y se verificaron los bytes de 84 archivos seleccionados contra sus identificadores Git. Esa comprobación valida la copia leída de GitHub. La igualdad con cada archivo privado sigue pendiente.

Sites informó un artefacto TAR de 276 archivos. El identificador de commit Git, el identificador de blob Git, el hash del archivo empaquetado y el hash del manifiesto de contenido corresponden a objetos distintos. Los archivos de build y el código fuente tienen conjuntos de rutas diferentes. Una diferencia de hash del TAR puede deberse a metadatos de archivo o compresión. Para resolverla se necesitan el artefacto autorizado y un manifiesto de contenido con receta y versión de empaquetado.

La proyección pública conserva servicios de dominio, UI, rutas, contratos MCP y migraciones. La configuración privada de Sites, su estado de sincronización, los secretos y los datos quedan fuera. No se ha demostrado que esa lista cubra todas las diferencias funcionales privadas. GitHub es una base de trabajo para la prueba local. La reproducción completa de producción sigue sin acreditarse.

### Solicitud de evidencia al operador

Solicitar una exportación de fuente fijada a la versión v124 mediante una vía oficial de solo lectura, o un manifiesto generado dentro del perímetro del operador. Pedir ruta, modo, tamaño y SHA-256 del contenido, con una clasificación de exclusiones. El operador debe excluir secretos y datos antes de entregar el manifiesto. Una huella del TAR por sí sola no permite la comparación.

La ayuda de Sites indica que Codex puede exportar la fuente. La única operación Git expuesta en esta sesión genera acceso de escritura, fuera del alcance autorizado. No se ejecutó. Si el operador facilita un manifiesto saneado de solo lectura, comparar conjuntos de rutas con GitHub, clasificar archivos iguales, modificados y exclusivos, y revisar las diferencias funcionales. Mantener el manifiesto privado bajo custodia y publicar únicamente el resultado saneado. La identidad y el artefacto de despliegue se verifican por separado.

## Catálogo y diferencias

La respuesta previa del conector para el binding D1 incluyó 50 nombres. Coinciden, en orden, con los primeros 50 de la reconstrucción local de las migraciones. El conector no ofreció paginación del catálogo ni consultas SQL arbitrarias. Su indicador de proyección sin omisiones no acredita que el catálogo productivo contenga solo esas tablas.

| Evidencia | Alcance |
| --- | --- |
| Producción observada previamente | 50 nombres, sin columnas, restricciones, índices, triggers ni ledger |
| Reconstrucción local | 35 migraciones, de 0000 a 0034, producen 126 tablas, 1.404 columnas, 201 índices explícitos, 125 implícitos y 144 triggers |
| Grupos esperados sin observación productiva | 21 tablas de Compras, 21 de staging de Compras, 7 de privacidad y 4 de notificaciones, además de otras tablas MCP |
| Diferencias reales | Desconocidas hasta disponer del catálogo productivo completo y del ledger aplicado |

El SQL local constituye una referencia de comparación. Las 38 filas de definición de claves foráneas de esa reconstrucción tampoco acreditan las restricciones productivas. La salud MCP comprueba su propio contrato y no certifica todo D1. El journal de Drizzle contiene migraciones previstas. El marcador MCP y la revisión de instalación cumplen funciones diferentes del ledger del proveedor.

### Consulta administrativa propuesta

Un operador autorizado con acceso D1 de lectura puede usar el endpoint oficial de consulta o una herramienta equivalente. Debe confirmar la base correcta y ejecutar únicamente inspecciones de esquema. El siguiente SQL es una propuesta para ese operador. No se ejecutó contra producción.

```sql
SELECT type, name, tbl_name, sql
FROM sqlite_schema
WHERE type IN ('table', 'index', 'trigger', 'view')
ORDER BY type, name;

PRAGMA table_xinfo("privacy_authenticators");
PRAGMA foreign_key_list("finance_transactions");
PRAGMA index_list("shopping_lists");
```

Para cada tabla del catálogo, obtener columnas con `table_xinfo`, claves con `foreign_key_list` e índices con `index_list`. Para cada índice obtener `index_xinfo`. Validar y escapar los identificadores. Conservar el SQL de los objetos para comparar CHECK, valores predeterminados, índices parciales, expresiones y triggers. Identificar el nombre efectivo del ledger antes de solicitar sus metadatos de migración aplicados. No leer tablas de negocio ni material de autenticación. El operador debe certificar la cobertura y cualquier limitación de la consulta. Revisar posibles literales sensibles en el DDL antes de compartirlo y mantener las definiciones completas bajo custodia restringida.

Comparar el catálogo recibido con una reconstrucción local fijada al commit de referencia. Clasificar objetos faltantes, adicionales y definiciones distintas. Revisar diferencias de normalización SQL y relaciones de dominio sin FK. Registrar hashes del DDL saneado y el origen de la evidencia. No aplicar migraciones ni modificar el ledger productivo.

## Dependencias que se sustituyen

| Dependencia | Reemplazo y aceptación |
| --- | --- |
| Identidad y cabeceras de confianza de Sites | Sesión web autenticada y sujeto estable ligado al propietario y a su ámbito. Rechazar cabeceras de identidad suministradas por clientes |
| Worker, bindings y D1 | Entrada Node supervisada, configuración privada y adaptador SQLite. Probar lotes atómicos, FK, triggers, tipos, JSON y errores |
| Configuración y release | Identidad de instalación nueva y release verificable. Las compuertas deben fallar cerradas ante discrepancias |
| WebAuthn y privacidad | Registrar autenticadores en el nuevo origen HTTPS. Probar RP ID, verificación de usuario, CSRF, sesiones, bloqueo y recuperación |
| MCP y OAuth | Recurso HTTPS, descubrimiento OAuth, PKCE y registro compatible con ChatGPT. Validar emisor, audiencia, vigencia, scopes y propietario en cada solicitud |
| R1/R2/R3 | Renovar autorizaciones ligadas a instalación, origen, release y catálogo. R3 conserva aprobación individual por propuesta, revisión y digest |
| SIWC de bypass | No trasladar la credencial de Sites. La identidad de web y OAuth debe resolverse en la infraestructura propia |
| Notificaciones | Separar lecturas de inicialización y generación. Revisar las rutas GET antes de usarlas como sondas |

El código de la fase 0 ensaya el adaptador y la pasarela con datos sintéticos. La conexión OAuth real, los autenticadores del nuevo dominio y la ejecución persistente en hosting siguen pendientes en sus fases respectivas.

### Conexión MCP y administración del plugin

La auditoría anterior identificó el recurso MCP y los permisos concedidos `offline_access`, `resource.invoke` y `email`. La lectura de permisos no expone los controles de edición del endpoint ni la configuración completa de autenticación. La inspección anterior de la interfaz administrativa quedó bloqueada por la política del navegador. No se ha acreditado que se pueda editar la conexión privada conservando su identificador.

La alternativa es registrar una conexión de prueba nueva cuando se autorice. Preparar HTTPS, descubrimiento OAuth, registro de cliente compatible con ChatGPT, URI de retorno exactas y validación de sujeto, audiencia y scopes. Comparar el catálogo `tools/list` de las 50 herramientas y sus esquemas, anotaciones y controles con datos sintéticos. Mantener intacta la conexión productiva durante las pruebas. La sustitución y el retiro de la conexión anterior requieren autorización posterior.

## SIWC y seguimiento de seguridad

El issue #54 documenta las exposiciones y rotaciones anteriores del 12, 19 y 21 de diciembre. La auditoría previa observó que el contrato de metadatos podía entregar el campo sensible. Esta revisión evitó volver a consultar esa superficie. La validez actual de una credencial anterior y la corrección del contrato permanecen sin confirmación administrativa.

La documentación oficial indica que generar un reemplazo invalida el anterior después de una posible demora de caché de hasta cinco minutos. La operación expuesta devuelve la credencial nueva. No se encontró una consulta independiente de revocación ni una operación de estado saneado. No se ejecutó la rotación.

Solicitar al operador una confirmación de invalidación sin valores, fragmentos, hashes reutilizables ni trazas de credenciales. La respuesta debe identificar la operación y su momento, explicar la ventana de caché y confirmar la corrección de la serialización de metadatos. Una rotación exitosa, el vencimiento esperado de caché y una invalidación acreditada son evidencias diferentes. Mantener #54 abierto hasta verificar la contención y la causa raíz.

## Exportación y restauración futuras

La API oficial de Cloudflare D1 permite exportar esquema y datos a SQL. Requiere permiso D1 Write para exportar. El conector de Sites disponible no expone ese permiso ni la operación. El operador debe confirmar si puede realizarla para la base administrada por Sites. Una exportación activa puede bloquear otras solicitudes y no admite bases con tablas virtuales según la documentación consultada. El modo de solo esquema también inicia una exportación. No se inició ningún trabajo.

Time Travel permite recuperación a un punto anterior según el plan de Cloudflare. Su restauración modifica la base y no ofrece clonación directa a otra base según la documentación consultada. La restauración de versiones de Sites recupera código y deja fuera los datos y archivos. La función JSON de la aplicación tiene cobertura limitada de Compras y auditoría y carece del DDL y ledger completos.

### Secuencia condicionada a autorización posterior

1. Confirmar con el operador el catálogo, el acceso, las limitaciones de exportación y el punto de captura. Comprobar si existen tablas virtuales o archivos externos. Registrar el marcador de exportación cuando el proveedor lo ofrezca y confirmar su garantía de consistencia.
2. Planificar una ventana y la barrera de escrituras de UI, MCP, tareas automáticas y otras rutas. Esperar solicitudes en vuelo si hace falta una barrera de aplicación. La revisión MCP por sí sola no cubre todos los cambios.
3. Ejecutar la exportación nativa autorizada y seguir su estado. Custodiar el resultado cifrado en un destino restringido. No guardar enlaces firmados, datos o credenciales en Git. Si el operador no dispone de exportación nativa, evaluar un exportador lógico completo con una barrera verificable y cobertura por tabla.
4. Preservar IDs, claves, valores nulos, enteros monetarios, relaciones, preferencias y auditoría. Conservar el ledger y los objetos del catálogo. Documentar cualquier exclusión de seguridad y conservar evidencia histórica protegida. Reemitir sesiones, desafíos, autenticadores, invitaciones y autorizaciones de la nueva instalación según corresponda.
5. Restaurar en una SQLite aislada. Controlar el orden de carga y los triggers para evitar efectos secundarios. Validar integridad, claves foráneas, conteos y hashes canónicos por tabla. Definir una codificación estable de tipos, nulos, BLOB y orden de filas, incluida una estrategia para tablas sin clave primaria. Verificar secuencias y valores monetarios sin conversiones de coma flotante. Conciliar saldos por cuenta y espacio, obligaciones, distribuciones, fondos y Compras.
6. Ensayar primero con datos sintéticos. La captura real, el traslado, la activación y el retorno requieren autorizaciones independientes. Mantener un único escritor y reconciliar cualquier cambio posterior al corte.

## Coordinación del trabajo

| Seguimiento | Entrega vinculada |
| --- | --- |
| #105 | Registrar este complemento y sus bloqueos en el plan maestro |
| #106 | Comparar el catálogo real cuando se reciba y conservar semántica SQLite/D1 |
| #107 | Validar identidad web, OAuth MCP y vinculación del propietario |
| #108 | Reinscribir WebAuthn y verificar R1/R2/R3 en el nuevo origen |
| #109 | Diseñar y ensayar exportación, importación y conciliación con datos sintéticos |
| #110 | Acreditar respaldo cifrado, restauración y operación del hosting con autorización |
| #111 | Preparar corte, retorno y criterios de aceptación |
| #54 | Mantener el incidente SIWC separado de la migración |

Este complemento se propone para el PR #112 y la rama de integración de portabilidad. Las fases siguientes conservan sus PR propios hacia integración. No se modificó main ni se cerraron issues.

## Referencias oficiales

- [Sites, versiones y datos](https://help.openai.com/en/articles/20001339-creating-and-using-chatgpt-sites)
- [OpenAI, conexiones MCP personalizadas](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt)
- [OpenAI, autenticación de plugins](https://developers.openai.com/plugins/build/auth)
- [Sites, identidad y SIWC](https://learn.chatgpt.com/docs/sites/data-and-connections)
- [Cloudflare D1, consultas](https://developers.cloudflare.com/api/d1/methods/query/)
- [Cloudflare D1, catálogo y PRAGMA](https://developers.cloudflare.com/d1/sql-api/sql-statements/)
- [Cloudflare D1, exportación](https://developers.cloudflare.com/api/d1/methods/export/)
- [Cloudflare D1, importación y exportación](https://developers.cloudflare.com/d1/best-practices/import-export-data/)
- [Cloudflare D1, Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)
