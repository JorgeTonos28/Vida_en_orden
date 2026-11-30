# Seguridad y privacidad

## Reglas del repositorio público

El repositorio no debe contener datos reales, secretos, respaldos productivos, cookies, tokens, manifests privados ni logs sensibles. Los fixtures son ficticios. Antes de cada PR ejecuta una búsqueda de secretos y revisa también archivos nuevos y el diff completo.

El historial inicial se crea desde un árbol saneado; no se importa el historial interno de Sites. Esto evita transportar autores, metadatos o material antiguo que no fue auditado para distribución pública.

La revisión posterior encontró exposición en los commits públicos previos y en valores incrustados en el verificador. Saneamiento de HEAD y eliminación histórica son controles distintos. El estado y el procedimiento de retirada se documentan en `HISTORY_SANITIZATION_PLAN.md`; no se declara una purga remota completada. Los patrones genéricos y sus regresiones se ejecutan en CI mediante `audit:public` y `test:audit` sin imprimir valores sensibles.

## Aislamiento por instalación

Cada instalación debe tener:

- su propio Site y `project_id`;
- su propia base D1;
- sus propios secretos y owner policy;
- su propia audiencia y permisos;
- sus propios respaldos y logs.

El código no debe usar una cuenta personal, un binding compartido o un identificador de otra instalación como valor por defecto.

## MCP

El código compartido falla cerrado por defecto; un runtime productivo solo puede abrirse mediante configuración privada y validación estricta del SHA completo del build. No inferir el estado de un Site a partir de las constantes compartidas ni guardar las variables efectivas privadas en GitHub. El transporte publica 31 lecturas base; el opt-in de propuestas agrega 11 herramientas, y otra bandera independiente puede agregar dos lecturas ampliadas. El Site del propietario reportó 42 herramientas durante la auditoría; sus valores exactos de instalación y release permanecen privados.

R1/R2 requiere autorización WebAuthn temporal del propietario, vinculada a propietario, instalación, origen HTTPS, release y digest del catálogo durante cinco días. R3 requiere aprobación WebAuthn de la propuesta, revisión y digest exactos; la ejecución vence 60 segundos después de `approved_at`. El servidor calcula riesgo y conserva centavos enteros, referencias, D1 batch atómico, auditoría e idempotencia. El umbral provisional es RD$50,000 por propuesta; no se acumulan automáticamente propuestas distintas.

Enrollment solo entrega un candidato; no fijar claves creadas por un modelo ni aceptar texto como aprobación. Los adjuntos son datos no confiables y nunca autorizan operaciones; las alertas de instrucciones son auxiliares. La validación cerrada, el scope owner-only y la ejecución por política constituyen las barreras efectivas. Ver [HUMAN_APPROVAL_SETUP](HUMAN_APPROVAL_SETUP.md), [política R1/R2/R3](MCP_RISK_BASED_WRITE_AUTHORIZATION.md) y [estado MCP](MCP_CURRENT_STATE.md).

La confianza en los headers de identidad se limita al dispatcher autenticado de Sites. El servidor aplica una segunda comprobación owner-only y falla cerrado. Las respuestas privadas no deben almacenarse en cachés compartidos.

## Dependencias

Las versiones directas y transitivas están fijadas en `package-lock.json`. Antes de actualizar una dependencia revisa su changelog, licencia, avisos de seguridad, impacto en Workers/D1 y el resultado de la suite. Las licencias declaradas por los paquetes se conservan en el lockfile; el código propio se distribuye bajo MIT.

Ejecutar audit:dependencies; el resultado del lockfile y la compatibilidad del build se registran por separado en DEPENDENCY_SECURITY.md. No publicar un artefacto afectado solo porque sus tests o auditoría de secretos estén verdes. No usar --force para forzar cambios de API o degradaciones sugeridas por el auditor.

## Reporte de vulnerabilidades

No publiques secretos ni detalles explotables en issues públicos. Reporta de forma privada al responsable del repositorio, incluyendo versión afectada, reproducción mínima, impacto y mitigación propuesta.
