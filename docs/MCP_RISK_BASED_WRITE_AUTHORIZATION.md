# Autorización MCP proporcional al riesgo

## Alcance y estado

Esta política agrega autorización WebAuthn temporal del propietario para las operaciones R1/R2 y conserva la firma WebAuthn individual para R3. La migración `0015_married_butterfly.sql` añade exclusivamente dos tablas técnicas: desafíos y autorizaciones del propietario. La página `/approvals/authorization` puede emitir o revocar el permiso; `/api/mcp/authorization` no acepta SQL, no es una herramienta MCP y no modifica datos de negocio.

En la rama que prepara esta política, la ejecución sigue cerrada por `MCP_BUSINESS_WRITES_ENABLED=false`, `MCP_PRODUCTION_EXECUTION_ENABLED=false` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID=null`. Fusionar, publicar o fijar credenciales no abre esos controles. Para desplegar la primera vez se conserva la ejecución cerrada y se aplica la migración aditiva únicamente con autorización separada.

## Niveles de riesgo calculados en servidor

La clasificación se deriva de las acciones validadas, el delta real del staging y el impacto financiero; nunca se acepta un nivel enviado por el modelo.

| Nivel | Regla | Autorización de ejecución |
| --- | --- | --- |
| R1 | Cambios reversibles de tareas, notas, planificación, áreas, proyectos y eventos, sin efectos financieros sensibles ni eliminaciones. | Permiso WebAuthn temporal del propietario vigente. |
| R2 | Operaciones financieras ordinarias y otras modificaciones de impacto limitado. Toda acción financiera tiene como mínimo este nivel. | Permiso WebAuthn temporal del propietario vigente. |
| R3 | Acción destructiva o no reversible; eliminación real en el delta; cambios de cuentas/configuración financiera; operación financiera de RD$50,000 o más; cambio de liquidez igual o mayor al 20%; 5 o más acciones; o 20 o más filas modificadas. | Aprobación WebAuthn de la propuesta, revisión y digest exactos. La ventana productiva vence 60 segundos después de `approved_at`. |

Los umbrales son conservadores y están versionados en `lib/mcp/plans/risk-policy.ts`. Cualquier cambio futuro de umbral o de semántica de una acción debe pasar revisión y pruebas; el nivel presentado por la propuesta se vuelve a calcular al ejecutar y una discrepancia bloquea el commit.

El umbral de RD$50,000 suma los importes de las acciones financieras dentro de **una propuesta**. La variación de liquidez también se compara contra el estado previo de esa propuesta. Esta versión no acumula el total de varias propuestas R2 realizadas durante los cinco días; el permiso limita los tipos de riesgo, pero no impone un techo financiero global para todo el período. Esa exposición debe revisarse antes de habilitar R2 productivo. Para un primer ensayo de una sola tarea R1, se debe cerrar la ejecución de negocio inmediatamente después de verificar su recibo y auditoría.

## Permiso temporal R1/R2

- El propietario inicia el flujo desde la página autenticada del Site y firma un desafío WebAuthn. La credencial se toma únicamente de `MCP_APPROVAL_CREDENTIALS` privado y se verifica con el origen HTTPS exacto.
- El registro se vincula a propietario autenticado, instalación D1, origen, release, catálogo de acciones, credencial, desafío consumido y alcance fijo `R1,R2`.
- `expires_at` se fija como `authorized_at + 432000000` milisegundos (cinco días exactos). Una consulta, uso o reintento no renueva ni desplaza el vencimiento.
- El propietario puede revocarlo desde la misma página. Al emitir otro se revocan los anteriores de esa instalación.
- En cada commit se vuelve a validar la identidad Sites/MCP, estado, instalación, origen, release, catálogo, alcance, vencimiento y firma almacenada. El lote atómico vuelve a comprobar expiración, revocación, dueño, instalación y evidencia antes de aplicar el delta.
- No se genera ni devuelve un bearer token al modelo. El identificador del permiso solo se devuelve a la página autenticada; la API MCP devuelve un estado acotado, nunca un token reutilizable.
- Una propuesta en estado `PENDING_APPROVAL` no se ejecuta mediante el permiso temporal. Debe resolverse su aprobación explícita. La autorización temporal permite comprometer propuestas `VALIDATED` R1/R2 que el propietario haya solicitado desde el flujo autenticado.

R3 nunca acepta el permiso temporal, aunque siga vigente. Conserva la evidencia WebAuthn de aprobación individual, su owner, instalación, release, catálogo, revisión y digest; cada comprobación utiliza el tiempo absoluto derivado de `approved_at`.

## Captura de datos

El contrato de `prepare_change_plan` instruye al asistente a consultar primero lecturas MCP existentes para reutilizar cuentas, categorías, conceptos, obligaciones, presupuestos y patrones reales. El esquema de cada operación bloquea campos requeridos faltantes (por ejemplo, no se prepara un gasto sin cuenta) y el servicio de dominio valida referencias. La propuesta expone los campos que el asistente marca como expresos, campos recibidos, referencias verificadas en el Site, inferencias declaradas y campos obligatorios faltantes; muestra también el delta y el impacto financiero.

No se infiere una cuenta, un método de pago, un banco destino ni una comisión financiera cuando el contexto no permite determinarlo. El asistente debe preguntar solo lo que falte y presentar las inferencias y decisiones financieras pertinentes antes del commit. El servidor comprueba que los campos expresos declarados existan y que cada inferencia declarada coincida con el valor incluido, pero no puede probar la procedencia conversacional de esos datos: esas declaraciones del asistente son transparencia, no autenticación ni señal de riesgo. La aprobación WebAuthn y las guardas del servidor no se sustituyen por texto de chat.

La ejecución R1/R2 no exige una firma biométrica repetida en cada propuesta mientras el permiso temporal siga vigente. Una confirmación conversacional cuando falte información es un control distinto; la firma WebAuthn solo se usa para renovar el permiso temporal o aprobar una propuesta R3.

## Instalación y verificación por Site

1. Aplicar `0015_married_butterfly.sql` o el manifiesto MCP generado desde esa migración mediante el flujo de esquema aprobado para esa instalación. No editar el ledger manualmente.
2. Publicar el código con las tres compuertas cerradas y conservar identidad, origen, binding y datos.
3. Configurar `MCP_PROPOSALS_ENABLED=true`, el origen HTTPS exacto y la credencial fijada por el propietario, mediante configuración privada del Site.
4. Abrir `/approvals/authorization` solo cuando un release productivo haya sido aprobado y habilitado de forma independiente. La ruta no emite permisos mientras las compuertas estén cerradas o no haya release fijado.
5. Verificar el estado y las auditorías en D1; luego probar en un entorno aislado. La firma sintética no demuestra intención humana.
6. Cualquier habilitación productiva requiere autorización separada del propietario y revisión de código/CI. Revertir el código deja las tablas aditivas inactivas; no se recomienda borrarlas como rollback.

