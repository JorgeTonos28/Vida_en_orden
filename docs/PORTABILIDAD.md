# Portabilidad de Vida en Orden

## Objetivo

Preparar una migración gradual desde Sites hacia infraestructura propia con Node.js y SQLite. La aplicación debe conservar sus reglas financieras, el aislamiento, la privacidad y la integración MCP con ChatGPT.

La rama de integración es `portabilidad/node-sqlite`. Cada fase trabaja en una rama propia y abre un PR hacia integración. `main` conserva la versión estable sincronizada con Sites. Ningún PR de portabilidad debe dirigirse a `main` durante estas fases.

## Arquitectura y decisiones

| Área | Decisión |
| --- | --- |
| Interfaz | Conservar React, TypeScript y componentes existentes |
| Dominio | Conservar servicios y contratos financieros y MCP |
| Runtime | Node.js con Next.js y un proceso supervisado por validar en el hosting |
| Persistencia | SQLite con adaptador compatible con las operaciones D1 utilizadas |
| Identidad | Evaluar Caona Identity para web y un contrato OAuth interoperable para MCP |
| Seguridad | Preservar WebAuthn, privacidad y controles R1/R2/R3 |
| Recuperación | Copias consistentes, cifradas y restauraciones ensayadas |

La fase 0 no habilita producción. El servidor experimental sólo acepta datos sintéticos y escucha en el equipo local. No se han verificado OAuth real, reinicios del hosting ni autenticadores en el nuevo dominio.

## Fases y seguimiento

| Fase | Estado | Seguimiento |
| --- | --- | --- |
| 0 · Prueba de concepto | Validada localmente | [Informe](PORTABILIDAD_FASE_0.md) |
| 1 · Runtime y SQLite | Pendiente de consolidación | #106 |
| 2 · Identidad web y OAuth MCP | Pendiente | #107 |
| 3 · WebAuthn, privacidad y autorizaciones | Pendiente | #108 |
| 4 · Exportación e importación | Pendiente | #109 |
| 5 · Hosting y recuperación | Pendiente de autorización y ensayo | #110 |
| 6 · Aceptación, corte y retorno | Pendiente | #111 |

El seguimiento general está en #105. Cada PR debe registrar decisiones, pruebas, limitaciones y criterios de aceptación. Actualizar esta tabla cuando cambie el estado de una fase.

## Evidencia

- [Auditoría inicial saneada](AUDITORIA_PORTABILIDAD_VIDA_EN_ORDEN.md)
- [Resultado y reproducción de fase 0](PORTABILIDAD_FASE_0.md)
- [Auditoría complementaria de origen v124](PORTABILIDAD_AUDITORIA_ORIGEN_V124.md)
- [Arquitectura de la aplicación](ARCHITECTURE.md)
- [Autorización MCP por riesgo](MCP_RISK_BASED_WRITE_AUTHORIZATION.md)

La comparación completa con la fuente privada de Sites sigue pendiente del informe complementario. Antes del corte habrá que reconciliarla con el código estable y registrar el resultado sin publicar metadatos privados.

## Riesgos y límites

| Riesgo | Control previsto |
| --- | --- |
| Diferencias de semántica entre D1 y SQLite | Pruebas de paridad, transacciones, claves foráneas y reconciliación |
| Bloqueo por consultas síncronas | Medición con datos sintéticos y límites de concurrencia |
| Identidad o autorizaciones incompatibles | Validación de OAuth, identidad estable y nuevas firmas WebAuthn |
| Exportación incompleta | Inventario físico, snapshot consistente y comprobación por tabla |
| Límites del hosting | Ensayo aislado de inicio, reinicio, HTTPS, cuotas y recuperación |
| Escrituras simultáneas durante el corte | Barrera de escrituras, un solo escritor y plan de retorno |

## Flujo de trabajo

1. Partir de la rama de integración actualizada y crear una rama específica por fase.
2. Mantener commits pequeños y pruebas reproducibles con datos sintéticos.
3. Revisar secretos, artefactos y cambios antes de publicar la rama.
4. Abrir un PR hacia integración, enlazar el issue y adjuntar la evidencia de CI.
5. Revisar y actualizar este documento. La integración requiere revisión humana.

Los cambios en hosting, Sites, DNS, datos reales y el plugin productivo requieren autorizaciones independientes. No almacenar credenciales, copias de datos ni metadatos privados en Git.
