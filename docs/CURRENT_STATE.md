# Estado actual reproducible

## GitHub y activación · 30 de noviembre de 2026

- `main` verificado: `5f92fd83306b0d6f0081227b78149f799aff074b`. PR #21–#26 están integrados; el CI posterior al merge de #26 terminó aprobado.
- El PR #27 prepara gates productivos configurables por instalación, pero conserva los defaults compartidos `false / false / null`. El runtime acepta únicamente las dos variables booleanas exactas y un release SHA idéntico al SHA estampado en el build real; una configuración parcial queda cerrada y no puede usar `synthetic-qa`.
- No se agregan migraciones ni se modifican Sites, D1, permisos, credenciales o datos. El CI ejecutará fixtures sintéticos y las verificaciones obligatorias.
- R1/R2 usan autorización WebAuthn del propietario por cinco días; R3 exige WebAuthn para la propuesta exacta durante 60 segundos desde `approved_at`. RD$50,000 por propuesta se acepta provisionalmente; no hay agregación entre propuestas ni límite de una sola operación.
- El propietario acepta el respaldo lógico privado existente como recuperación principal para esta etapa. Su alcance y exclusiones están documentados; no equivale a un snapshot integral de D1.

## Estado operativo de Sites

No se actualizó ni inspeccionó un Site como parte de este cambio. La fuente administrativa de Sites, el repositorio de GitHub, la versión guardada y el deployment son objetos distintos; este PR no contiene estado de una instalación individual.

El propietario aceptó el respaldo lógico disponible como mecanismo principal de recuperación para esta etapa. Ese JSON cubre los registros incluidos en la exportación de la aplicación, pero no equivale a un snapshot de D1: puede excluir DDL, ledger, triggers, índices, metadatos internos y filas técnicas fuera de su alcance. La activación no queda bloqueada exclusivamente por no disponer de un export nativo. Ver [runbook de activación](PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md) para los límites documentados y el procedimiento.

## Instalador portable integrado

`/admin/mcp-schema` usa la identidad autenticada del propietario que Sites adjunta al request y el binding D1 del Worker. En `main` el manifiesto v15 generado desde `0008`–`0015` contiene 121 pasos y 113 objetos MCP. La instalación de esquema y su estado son locales a cada Site; este PR no cambia el esquema. El diagnóstico compara objetos y columnas contra variantes explícitas, calcula la huella del esquema y muestra qué falta. El POST queda ligado a esa huella, a la huella del manifiesto, al origen HTTPS y a CSRF.

La instalación ejecuta únicamente DDL fijo faltante mediante `DB.batch()`, verifica el resultado y luego registra el marcador/auditoría. No acepta SQL, no ejecuta al cargar la app, no modifica el ledger ni las filas de negocio. Un conflicto detiene la instalación; un fallo DDL se revierte como lote; si falla el marcador después del DDL, el reintento lo completa. El despliegue de código y la instalación de esquema son actos separados.

La suite focalizada del instalador cubre preservación, repetición, conflictos, rollback/reintento y controles HTTP. Este PR #27 corrige la propagación de gates y añade integración sintética por HTTP/MCP; no se ejecuta en una D1 administrada personal.

## Próximos gates

1. Completar revisión independiente y CI del PR de release.
2. Verificar hash, lectura, conteos, relaciones y saldos dentro del alcance del respaldo lógico disponible. Mantener el JSON privado y comunicar sus límites; el propietario aceptó el riesgo de no recuperar todo el estado interno de D1.
3. Después de revisar el artefacto, solicitar autorización separada antes de publicar o configurar gates. La primera publicación conserva cerrada la ejecución.

## Fuentes y antecedentes

- [Roadmap](ROADMAP.md): fases funcionales, estado de código y gates.
- [Instalación portable MCP en Sites](SITES_MCP_SCHEMA_INSTALL.md).
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md).
- [Guía de instalación nueva/existente](NEW_INSTANCE_GUIDE.md).
- Los informes de entrega anteriores conservan evidencia histórica; sus referencias a commits, PR o bloqueos anteriores no sustituyen el estado vigente de GitHub.
