# Estado actual reproducible

Actualizado el 1 de diciembre de 2026. Para identificadores y estado privado del Site, la ficha de trabajo es `.openai/sites-sync-state.json`; esta documentación compartida no replica secretos, pin, artefactos ni IDs internos.

## Código y Site

- GitHub `main` verificado: `a9876ae26cc045da1be91b03116533633882a027`. PR #36 y #37 están integrados; el CI posterior al merge aprobó todos los pasos en el run `46644451568`.
- El Site original está publicado en v68. Los cambios de v66–v68 permanecen Sites-first y todavía no se han sincronizado a GitHub. No reconstruyas su fuente desde un checkout más antiguo de `main`.
- v68 usa `existing-site-code-only`, mantiene el binding `DB` y conserva D1 existente. No se ejecutaron migraciones por estas publicaciones.
- La nueva fuente de trabajo es el repositorio interno del Site. GitHub sigue siendo la fuente oficial estable; sincronizar requiere una orden expresa.

## MCP, autorización y datos

- El servidor publicado ofrece 42 herramientas con esquema MCP v15 y acceso owner-only. El catálogo de operaciones y las funciones de interfaz son superficies distintas.
- La última lectura registrada del release v68 mostró release/pin coincidentes, pero requiere una autorización WebAuthn R1/R2 nueva; hasta que el propietario la complete, las escrituras permanecen cerradas. No reutilices autorización de otro release.
- Política conservada: WebAuthn temporal R1/R2 por cinco días; aprobación WebAuthn específica R3 por propuesta y ventana de 60 segundos; clasificación de riesgo en servidor y umbral provisional de RD$50,000 por propuesta.
- `phase: 3` describe disponibilidad del motor; `extendedReadsEnabled: false` mantiene apagadas dos lecturas opt-in; `platformHumanApprovalVerified: false` indica que no se declara la aprobación humana nativa del host. Ninguno reemplaza WebAuthn ni prueba que una propuesta esté autorizada.
- No se modificaron datos de negocio ni la D1 durante los cambios Sites-first indicados en el registro. Los ensayos automatizados usan bases sintéticas.
- El riesgo residual del respaldo lógico no integral fue aceptado; no es un bloqueo para el flujo de desarrollo ni autorización para restaurar sobre la base viva.

## Flujo de trabajo

- Para cada solicitud, abre la fuente interna más reciente, revisa el diff y clasifica por impacto real. Lee solo el runbook del área afectada.
- A (visual), B (funcional) y C (crítico) usan las comprobaciones proporcionales de `docs/SITES_GITHUB_SYNC.md`. No ejecutes la suite completa MCP/financiera para cambios A/B sin dependencia en esas áreas.
- Editar/guardar fuente, vista previa, publicación Sites y sincronización GitHub son pasos distintos. Documentación sin cambio de runtime no requiere build, versión, deployment ni WebAuthn.
- Cada nuevo release del Worker tiene un SHA nuevo. Su pin debe coincidir y la autorización WebAuthn previa no se reutiliza; agrupa cambios A/B para reducir publicaciones y renovaciones.
- Conserva rollback, `existing-site-code-only`, la exclusión de `drizzle/`/SQL y los límites fail-closed. No ejecutes operaciones de negocio ficticias en producción.

## Historial y backlog

- Issue #35 está cerrada con el cierre administrativo y técnico del ciclo de sincronización.
- Las issues [#29](https://github.com/JorgeTonos28/Vida_en_orden/issues/29), [#30](https://github.com/JorgeTonos28/Vida_en_orden/issues/30) y [#31](https://github.com/JorgeTonos28/Vida_en_orden/issues/31) siguen siendo trabajo futuro y no se implementan como parte del flujo Sites-first.
- Cambios Sites-first pendientes de sincronización y sus hashes/artefactos privados se detallan solo en `.openai/sites-sync-state.json`.
