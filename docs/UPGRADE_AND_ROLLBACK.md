# Actualización incremental y rollback de Sites

## Estado vigente · 29 noviembre 2026

GitHub `main` confirmado: `67f19af49267011a284002ba1c56b6ecf763ff99`. PR #21, #22 y #23 están fusionados. El candidato incluye las mejoras de interfaz y dominio, 31 lecturas MCP, un catálogo de 45 operaciones y autorización productiva WebAuthn. Esto describe código integrado, no código alojado en una instalación Sites.

La instalación personal permanece sin cambios y las escrituras MCP de negocio siguen deshabilitadas. No se autorizó publicación o migración.

## Capacidad administrativa observada

Las herramientas de Sites permiten consultar versiones/metadatos, binding, permisos, variables y páginas limitadas de tablas de aplicación; también ofrecen guardar/desplegar una versión privada cuando se proporciona el commit de la fuente interna de Sites y el paquete correspondiente. La fuente de publicación es un repositorio interno de artefactos separado de GitHub. Fusionar `main` o hacer push no publica automáticamente.

En las herramientas disponibles no existe una operación de snapshot/restore nativo de D1, lectura íntegra del ledger/DDL ni aplicación explícita de migraciones pendientes. El respaldo lógico existente permite cotejar filas exportadas, pero no es una restauración completa de D1. El historial de versiones permite volver al código; no revierte DDL ni recupera filas cambiadas después del despliegue.

## Colisión de migraciones y plan seguro

El Site usó SQL propios `0008_income_payment_mode.sql`, `0009_expense_payment_mode.sql` y `0010_obligation_stops.sql`. GitHub conserva identificadores iguales para otros cambios, entre ellos `0008_mcp_proposal_engine.sql`, `0009_mcp_credential_candidates.sql` y `0010_mcp_hardening.sql`, y la secuencia continúa hasta `0013_sites_domain_parity.sql`. Los números por sí solos no determinan qué se aplicó.

El script `scripts/sites-upgrade-migration-plan.mjs` genera aliases posteriores al último ID del ledger completo y cotejado, omite únicamente objetos cuya presencia se verifica y no ejecuta SQL ni altera el ledger. El ensayo local 11→17 es sintético; **no** establece IDs ni migraciones pendientes para producción.

Antes de calcular el plan real se requiere un inventario administrativo íntegro de ledger y esquema. El plan resultante debe revisarse y ensayarse en una copia aislada restaurada desde un snapshot. No renumerar migraciones históricas, repetir SQL, editar el ledger, usar SQL remoto improvisado ni ejecutar `prepare:sites` (solo instalación nueva).

## Artefacto y secuencia de publicación

El artefacto que aceptan las operaciones nativas de Sites debe corresponder a un commit en la rama vigente del repositorio interno. Se requiere el flujo soportado para importar `67f19af49267011a284002ba1c56b6ecf763ff99` desde GitHub al origen interno, preservar el manifiesto y configuración de la app y construir el paquete exacto. El SHA público no se puede presentar como si fuera un commit interno. Esta sesión no tuvo el helper interno para generar ese paquete; aún no hay artefacto listo para publicar.

Una vez que Sites confirme cómo migrar en el mismo binding, se debe determinar el orden exacto entre migraciones y Worker en el ensayo aislado. No asumir que publicar el Worker aplica migraciones. La primera versión alojada debe mantener deshabilitadas las tres compuertas de negocio.

## Comparación y rollback

Usar el mismo corte antes/después y conciliar por cuenta: saldo calculado, movimientos confirmados/anulados, comisiones y transferencias sin doble conteo; presupuesto/ingresos previstos, reservas y disponible; obligaciones y pagos; metas/aportes; conteos y relaciones de tareas, subtareas, áreas, proyectos y eventos; auditoría/historial. Comparar los mismos IDs, referencias y saldos, investigar cada diferencia y no ajustar balances para forzar igualdad. Publicación y migraciones no deben crear transacciones ni borrar historia.

Rollback de aplicación: redesplegar la versión Sites anterior desde su historial, manteniendo la misma app y binding. Esto revierte el código, pero deja migraciones aditivas ya aplicadas y no deshace datos. Restaurar D1 requiere snapshot íntegro comprobado, conciliación de cambios posteriores y autorización independiente; no es parte del rollback ordinario.

## Gate pendiente

Falta obtener por el canal administrativo de Sites una ruta autorizada para snapshot restaurable, ledger/esquema completo, migración incremental sobre el binding existente y sincronización del artefacto interno desde `main`. La solicitud está preparada en [SITES_ADMIN_SUPPORT_REQUEST.md](SITES_ADMIN_SUPPORT_REQUEST.md), pero no se ha enviado.