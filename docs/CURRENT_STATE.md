# Estado actual reproducible

## Código y Sites · 29 de noviembre de 2026

- `main` de GitHub verificado: `d0691fc529b3b6ce48487080956859a5cfb0432f`, con PR #21–#25 integrados y CI aprobado tras el merge de PR #25.
- La rama de esta entrega prepara autorización proporcional al riesgo y migración aditiva `0015_married_butterfly.sql`; requiere revisión y CI antes de integrarse.
- La instalación personal queda fuera de este cambio: ningún Site ni D1 productivo se modificó. No se versionan inventarios, saldos ni respaldos específicos de una instalación.
- `main` conserva 31 lecturas y el catálogo de 45 operaciones. Los tres cierres de negocio siguen en `false / false / null`.

## Instalador portable propuesto

`/admin/mcp-schema` usa la identidad autenticada del propietario que Sites adjunta al request y el binding D1 del Worker. En `main` el manifiesto generado desde `0008`–`0014` contiene 117 pasos y 109 objetos MCP. Este PR propone `0015` para el consentimiento WebAuthn temporal, elevando la proyección del manifiesto a 121 pasos y 113 objetos; aún no está instalado en Sites. El diagnóstico compara objetos y columnas contra variantes explícitas, calcula la huella del esquema y muestra qué falta. El POST queda ligado a esa huella, a la huella del manifiesto, al origen HTTPS y a CSRF.

La instalación ejecuta únicamente DDL fijo faltante mediante `DB.batch()`, verifica el resultado y luego registra el marcador/auditoría. No acepta SQL, no ejecuta al cargar la app, no modifica el ledger ni las filas de negocio. Un conflicto detiene la instalación; un fallo DDL se revierte como lote; si falla el marcador después del DDL, el reintento lo completa. El despliegue de código y la instalación de esquema son actos separados.

La suite focalizada del instalador cubre siete pruebas para preservar datos/cálculos, instalación repetida, esquemas parciales, conflictos, rollback/reintento y controles HTTP, incluida incompatibilidad de clave primaria y scope. La suite requerida y los ensayos de Worker/Sites/actualización pasaron localmente; el CI de PR #25 aprobó antes de integrarse. La autorización temporal R1/R2 de este PR aún requiere su CI y revisión. No se ejecutó en una D1 administrada personal.

## Próximos gates

1. Completar CI y revisión independiente de esta política.
2. La migración `0015` añade solo los desafíos y permisos temporales del propietario; no se aplicó a Sites ni a D1 real.
3. Después de revisar y fusionar, solicitar autorización separada antes de publicar o aplicar migraciones. Las tres compuertas seguirán cerradas hasta una aprobación independiente.

## Fuentes y antecedentes

- [Roadmap](ROADMAP.md): fases funcionales, estado de código y gates.
- [Instalación portable MCP en Sites](SITES_MCP_SCHEMA_INSTALL.md).
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md).
- [Guía de instalación nueva/existente](NEW_INSTANCE_GUIDE.md).
- Los informes de entrega anteriores conservan evidencia histórica; sus referencias a commits, PR o bloqueos anteriores no sustituyen el estado vigente de GitHub.
