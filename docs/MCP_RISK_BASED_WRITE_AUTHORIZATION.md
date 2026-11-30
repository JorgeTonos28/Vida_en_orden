# Autorización MCP proporcional al riesgo

## Alcance y estado

El código vigente conserva la autorización WebAuthn temporal del propietario para R1/R2 y la firma WebAuthn individual para R3. La migración canónica `0015_married_butterfly.sql` define tablas técnicas de desafíos y autorizaciones del propietario. La página `/approvals/authorization` puede emitir o revocar el permiso; `/api/mcp/authorization` no acepta SQL, no es una herramienta MCP y no modifica datos de negocio.

Los defaults compartidos permanecen cerrados. El runtime productivo solo queda listo cuando las dos variables privadas booleanas valen exactamente `true`, el SHA esperado coincide con el SHA de build embebido y hay credenciales WebAuthn válidas. Un release sin stamp, una compuerta parcial, un SHA mal formado o una discrepancia fallan cerrados. El health autenticado es la fuente para leer el estado efectivo de una instalación; GitHub no contiene sus valores privados.

## Niveles de riesgo calculados en servidor

La clasificación se deriva de las acciones validadas, el delta real del staging y el impacto financiero; nunca se acepta un nivel enviado por el modelo.

| Nivel | Regla | Autorización de ejecución |
| --- | --- | --- |
| R1 | Cambios reversibles de tareas, notas, planificación, áreas, proyectos y eventos, sin efectos financieros sensibles ni eliminaciones. | Permiso WebAuthn temporal del propietario vigente. |
| R2 | Operaciones financieras ordinarias y otras modificaciones de impacto limitado. Toda acción financiera tiene como mínimo este nivel. | Permiso WebAuthn temporal del propietario vigente. |
| R3 | Acción destructiva o no reversible; eliminación real en el delta; cambios de cuentas/configuración financiera; operación financiera de RD$50,000 o más; cambio de liquidez igual o mayor al 20%; 5 o más acciones; o 20 o más filas modificadas. | Aprobación WebAuthn de la propuesta, revisión y digest exactos. La ventana productiva vence 60 segundos después de `approved_at`. |

Los umbrales son conservadores y están versionados en `lib/mcp/plans/risk-policy.ts`. Cualquier cambio futuro de umbral o de semántica de una acción debe pasar revisión y pruebas; el nivel presentado por la propuesta se vuelve a calcular al ejecutar y una discrepancia bloquea el commit.

El límite provisional de RD$50,000 suma los importes financieros dentro de **una propuesta**. La variación de liquidez también se compara contra el estado previo de esa propuesta. No se acumulan importes de propuestas distintas durante el permiso R1/R2 de cinco días y no existe un límite artificial de una operación por autorización. Por tanto, varias propuestas ordinarias pueden producir una exposición acumulada superior a RD$50,000. El propietario acepta provisionalmente este riesgo; debe revisarse después del uso inicial y antes de cambiar el umbral.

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

## Verificación de evidencia en recibos

Los recibos distinguen `temporary_owner_webauthn` (R1/R2) de `proposal_webauthn` (R3). Para R1/R2 la verificación enlaza el evento auditado de autorización al registro temporal, propietario, instalación, origen, release, catálogo, alcance, ventana de cinco días y prueba WebAuthn archivada. `signatureVerifiedAgainstRecordedKey` es `null` porque no hubo firma WebAuthn individual para esa propuesta; no se informa falsamente como `true`. Para R3 se consulta evidencia individual ligada a propuesta, revisión y digest y se verifica la firma contra la clave pública registrada.

## Instalación y verificación por Site

El procedimiento completo de publicación, verificación del respaldo lógico de alcance limitado, autorización de las tres compuertas y recuperación está en [PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md](PRODUCTION_WRITE_ACTIVATION_RUNBOOK.md).

1. Verificar que la instalación tenga el manifiesto MCP v15 requerido. No editar el ledger ni aplicar SQL remoto improvisado.
2. Para esta activación, el propietario aceptó expresamente operar con el respaldo lógico disponible. Verifica su hash, conteos y referencias dentro de su alcance; no lo describas como copia integral de D1. DDL, ledger, triggers, índices, metadatos del proveedor y filas excluidas pueden requerir reconstrucción independiente. Este riesgo residual no bloquea por sí solo la revisión del PR ni la futura activación.
3. Preparar y revisar el artefacto del commit exacto. Durante el build, `MCP_BUILD_RELEASE_ID` debe coincidir con el commit de origen usado para guardar la versión; el build incorpora ese SHA al Worker. Verificar que la versión guardada de Sites devuelve el mismo `source.commit_sha`.
4. Publicar con los tres cierres efectivos en `false / false / null`, manteniendo el Site, binding, permisos y credenciales. Cualquier publicación o cambio de D1 requiere autorización específica.
5. En la configuración privada del Site, fijar `MCP_PROPOSALS_ENABLED=true`, el origen HTTPS exacto y la credencial WebAuthn del propietario. La compuerta de ejecución sigue cerrada.
6. Solo después de la revisión final y autorización independiente, fijar privadamente `MCP_BUSINESS_WRITES_ENABLED=true`, `MCP_PRODUCTION_EXECUTION_ENABLED=true` y `MCP_PRODUCTION_EXECUTION_RELEASE_ID` al mismo SHA embebido. Una discrepancia bloquea ejecución.
7. El propietario inicia personalmente el permiso de cinco días en `/approvals/authorization` con su autenticador. Verificar propuestas y aprobaciones antes de probar cambios reales.
8. Luego, solo siguiendo instrucciones específicas del propietario, probar crear, modificar y completar tareas reales, verificando persistencia, auditoría e idempotencia. Registrar un gasto pequeño únicamente con todos sus datos confirmados; nunca crear uno ficticio. Probar R3 solo con una operación real expresamente indicada y aprobación WebAuthn para esa propuesta.
9. Tras cada paso comparar el estado persistido. No corregir balances automáticamente. Un fallo de integridad, dueño, release, autorización, auditoría o idempotencia detiene la secuencia: revocar permiso, cerrar compuertas a `false / false / null` y diagnosticar antes de reintentar.

