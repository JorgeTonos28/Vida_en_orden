# Estado actual reproducible

## GitHub y activación · 30 de noviembre de 2026

- `main` verificado: `c37d13147121066bc451fc7320b4944f25f63a73`. El PR #27 está integrado y su CI posterior al merge terminó aprobado.
- El runtime conserva los defaults compartidos `false / false / null`. Acepta únicamente las dos variables booleanas exactas y un release SHA idéntico al SHA estampado en el build real; una configuración parcial queda cerrada y no puede usar `synthetic-qa`.
- Esta corrección separa instalación nativa nueva de actualización existente. Como el empaquetador genérico de Sites reañade `drizzle/` desde la raíz, el TAR code-only se prepara desde una raíz temporal sin migraciones. No altera SQL canónico ni crea DDL.
- No se agregan migraciones ni se modifican Sites, D1, permisos, credenciales o datos. El CI ejecutará fixtures sintéticos y las verificaciones obligatorias.
- R1/R2 usan autorización WebAuthn del propietario por cinco días; R3 exige WebAuthn para la propuesta exacta durante 60 segundos desde `approved_at`. RD$50,000 por propuesta se acepta provisionalmente; no hay agregación entre propuestas ni límite de una sola operación.
- El propietario acepta el respaldo lógico privado existente como recuperación principal para esta etapa. Su alcance y exclusiones están documentados; no equivale a un snapshot integral de D1.

## Estado operativo de Sites

El repositorio compartido no incluye estado privado de una instalación. La fuente administrativa de Sites, el repositorio de GitHub, la versión guardada y el deployment son objetos distintos; el modo de empaquetado de esta corrección no modifica una D1.

El propietario aceptó el respaldo lógico disponible como mecanismo principal de recuperación para esta etapa. Ese JSON cubre los registros incluidos en la exportación de la aplicación, pero no equivale a un snapshot de D1: puede excluir DDL, ledger, triggers, índices, metadatos internos y filas técnicas fuera de su alcance. La activación no queda bloqueada exclusivamente por no disponer de un export nativo. Ver [runbook de activación](PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md) para los límites documentados y el procedimiento.

## Instalador portable integrado

`/admin/mcp-schema` usa la identidad autenticada del propietario que Sites adjunta al request y el binding D1 del Worker. En `main` el manifiesto v15 generado desde `0008`–`0015` contiene 121 pasos y 113 objetos MCP. La instalación de esquema y su estado son locales a cada Site; esta corrección no cambia el esquema. El diagnóstico compara objetos y columnas contra variantes explícitas, calcula la huella del esquema y muestra qué falta. El POST queda ligado a esa huella, a la huella del manifiesto, al origen HTTPS y a CSRF.

La instalación ejecuta únicamente DDL fijo faltante mediante `DB.batch()`, verifica el resultado y luego registra el marcador/auditoría. No acepta SQL, no ejecuta al cargar la app, no modifica el ledger ni las filas de negocio. Un conflicto detiene la instalación; un fallo DDL se revierte como lote; si falla el marcador después del DDL, el reintento lo completa. El despliegue de código y la instalación de esquema son actos separados.

La suite focalizada del instalador cubre preservación, repetición, conflictos, rollback/reintento y controles HTTP. El PR #27 corrigió la propagación de gates y añadió integración sintética por HTTP/MCP; este cambio solo ajusta el empaquetado.

## Próximos gates

1. Completar revisión independiente y CI de esta corrección de empaquetado.
2. Verificar el artefacto final de la instalación objetivo y confirmar que usa el modo `existing-site-code-only`.
3. Solicitar autorización de publicación por separado. Mantener cerradas las compuertas productivas; su activación siempre requiere autorización independiente.

## Fuentes y antecedentes

- [Roadmap](ROADMAP.md): fases funcionales, estado de código y gates.
- [Instalación portable MCP en Sites](SITES_MCP_SCHEMA_INSTALL.md).
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md).
- [Guía de instalación nueva/existente](NEW_INSTANCE_GUIDE.md).
- Los informes de entrega anteriores conservan evidencia histórica; sus referencias a commits, PR o bloqueos anteriores no sustituyen el estado vigente de GitHub.
