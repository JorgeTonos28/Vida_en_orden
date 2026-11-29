# Estado actual reproducible

## Código y Sites · 29 de noviembre de 2026

- `main` de GitHub verificado: `67f19af49267011a284002ba1c56b6ecf763ff99`, con PR #21, #22 y #23 integrados y CI aprobado después de la última fusión.
- PR #25 propone el instalador portable de esquema MCP; su CI está en curso y la revisión independiente sigue pendiente. No se fusionó automáticamente.
- La instalación personal queda fuera del cambio: ningún Site ni D1 productivo se modificó. No se versionan inventarios, saldos ni respaldos específicos de una instalación.
- El código de la rama mantiene las 31 lecturas y el estado de escrituras de negocio cerrado por defecto. El instalador de esquema todavía no se ha ejecutado en Sites.

## Instalador portable propuesto

`/admin/mcp-schema` usa la identidad autenticada del propietario que Sites adjunta al request y el binding D1 del Worker. Un manifiesto generado desde las migraciones oficiales 0008–0014 describe 117 pasos y 109 objetos de esquema MCP. El diagnóstico compara objetos y columnas contra variantes explícitas, calcula la huella del esquema y muestra qué falta. El POST queda ligado a esa huella, a la huella del manifiesto, al origen HTTPS y a CSRF.

La instalación ejecuta únicamente DDL fijo faltante mediante `DB.batch()`, verifica el resultado y luego registra el marcador/auditoría. No acepta SQL, no ejecuta al cargar la app, no modifica el ledger ni las filas de negocio. Un conflicto detiene la instalación; un fallo DDL se revierte como lote; si falla el marcador después del DDL, el reintento lo completa. El despliegue de código y la instalación de esquema son actos separados.

La suite focalizada del instalador cubre siete pruebas para preservar datos/cálculos, instalación repetida, esquemas parciales, conflictos, rollback/reintento y controles HTTP, incluida incompatibilidad de clave primaria y scope. La suite obligatoria y los ensayos de Worker/Sites/actualización pasaron localmente en esta rama; el CI de PR #25 está en curso y falta revisión. Este código todavía no se ha ejecutado en la D1 administrada personal.

## Próximos gates

1. Completar Actions y obtener revisión independiente del PR #25.
2. Tras revisión e integración, el propietario decide por separado publicar el Worker en el mismo Site y ejecutar el plan owner-only de instalación.
3. Después del esquema, habilitar/probar herramientas de propuesta mediante el registro WebAuthn propio. Esto no habilita la ejecución de negocio: las tres compuertas siguen cerradas y requerirán aprobación independiente.

## Fuentes y antecedentes

- [Roadmap](ROADMAP.md): fases funcionales, estado de código y gates.
- [Instalación portable MCP en Sites](SITES_MCP_SCHEMA_INSTALL.md).
- [Actualización y rollback](UPGRADE_AND_ROLLBACK.md).
- [Guía de instalación nueva/existente](NEW_INSTANCE_GUIDE.md).
- Los informes de entrega anteriores conservan evidencia histórica; sus referencias a commits, PR o bloqueos anteriores no sustituyen el estado vigente de GitHub.
