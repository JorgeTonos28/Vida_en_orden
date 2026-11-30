# Estado actual reproducible

## Corte auditado · 30 de noviembre de 2026

- GitHub `main`: `9250746205718dceea9cbb39a078838725e291e2`. PR #32 está integrado; su comprobación de CI asociada al HEAD aparece aprobada. El conector consultado no devolvió un workflow ni un status independiente para el SHA de merge, por lo que este documento no afirma haber observado una segunda ejecución de post-merge.
- Site original: v63 según el registro privado de sincronización. La comparación de árboles confirmó que el código de aplicación compartido coincide con `main`; las diferencias existentes antes del sprint eran cinco documentos Sites-first y configuración privada de build. Esas diferencias se conservaron y no se copiaron al repositorio.
- El repositorio no registra el commit interno del Site, su artefacto, URL privada, propietario, variables, datos, credenciales ni D1. El manifiesto privado de Sites sigue siendo la fuente de esos detalles.
- En esta revisión no se publicó un Site, no se cambió configuración, no se modificó D1 ni se realizaron operaciones de negocio. La validación de referencias del plugin autenticado informó cero incidencias; health reportó esquema listo, metadatos MCP v1, staging vacío y autorización R1/R2 activa. El propietario se reconoció con acceso owner-only y el plugin expuso 42 herramientas.
- La autorización del motor indicó escrituras efectivas habilitadas en la observación. Este dato no debe inferirse del código GitHub ni de los defaults compartidos; consultar health autenticado para el estado operativo del Site.

## MCP y alcance

El manifiesto privado del Site registra esquema MCP v15. En el código actual hay 31 herramientas base de lectura, 11 herramientas de propuestas y 45 operaciones internas (19 no financieras y 26 financieras). Las dos lecturas ampliadas siguen siendo opt-in y no están publicadas en el plugin observado: `inspect_attachment_context` y `get_financial_integrity_report`.

La existencia de una acción en el catálogo y su cobertura sintética no significan que cada operación haya sido aceptada por separado en producción. Históricamente el propietario confirmó operaciones reales seleccionadas de tareas y finanzas; no se ejecutaron pruebas R3 en datos reales. La matriz de cobertura y las limitaciones están en [MCP_FINAL_ACCEPTANCE_2026-11-30](MCP_FINAL_ACCEPTANCE_2026-11-30.md) y [OPERATION_ACCEPTANCE_MATRIX](OPERATION_ACCEPTANCE_MATRIX.md).

## Política de seguridad

- El riesgo se clasifica en servidor. Se conserva el umbral provisional de RD$50,000 por propuesta; importes de propuestas distintas no se agregan.
- R1/R2 usan una autorización WebAuthn del propietario de cinco días, ligada a propietario, instalación, origen, release y catálogo.
- R3 requiere WebAuthn para la propuesta, revisión y digest exactos; vence 60 segundos después de `approved_at`.
- Cada ejecución conserva validación de identidad y referencias, idempotencia, auditoría, centavos enteros y lote atómico.
- Los defaults compartidos permanecen cerrados. La configuración privada por instalación puede habilitar el runtime productivo y se revisa con health autenticado; este repositorio no guarda sus valores.

## Recuperación y respaldo

El propietario aceptó el alcance y riesgo residual del respaldo lógico existente. No equivale a un snapshot integral de D1 ni garantiza recuperar ledger, DDL, índices, triggers o filas internas excluidas. El respaldo y sus detalles se mantienen privados. Esta limitación no se reabre ni se usa como bloqueo exclusivo de este cierre.

## Historial y sincronización

Los apartados e informes anteriores conservan evidencia histórica y no se reescriben. La fuente activa de trabajo de Sites conserva instrucciones Sites-first y cambios documentales privados aún no sincronizados; su configuración no se debe reemplazar con un checkout anterior de GitHub. Este sprint prepara un PR crítico independiente y deja un inventario explícito para reconciliar sus cambios con la fuente más reciente de Sites después de la revisión. Ver [SITES_FIRST_RECONCILIATION](SITES_FIRST_RECONCILIATION.md).
