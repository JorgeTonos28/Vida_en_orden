# Issue #43 — espacios personales por invitación

Estado de este documento: candidata privada #43 v95 guardada desde el código de `524dce585b234569de9c34b469bd1ef02cf4eafd`, basada funcionalmente en producción v93. Su ajuste final aclara en Configuración los espacios independientes, el Viewer requerido en Sites y MCP exclusivo del propietario. No se ha aplicado DDL a producción, no se ha cambiado la audiencia del Site, no se han habilitado invitados reales y la candidata no se ha desplegado.

## Decisión de acceso

La identidad de la interfaz procede exclusivamente de las cabeceras de usuario autenticado que inyecta ChatGPT Sites en el servidor. El servidor compara la identidad con la política del propietario o con una membresía activa almacenada en D1. Los IDs de identidad, correo, tenant y rol no se aceptan desde argumentos del navegador.

La aplicación requiere dos autorizaciones separadas para cada persona invitada: el propietario debe agregar el correo como espectador autorizado del Site mediante la configuración oficial de Sites y luego crear la invitación de Vida en Orden desde Ajustes. La aplicación no cambia la audiencia de Sites ni envía correos. El enlace de invitación contiene un token aleatorio de un solo uso en el fragmento de la URL; D1 conserva solamente su hash y la respuesta de creación muestra el token una vez. Aceptarlo exige una sesión autenticada cuyo correo coincida. La creación de membresía, espacio vacío y auditoría ocurre en una operación D1 idempotente. La emisión está limitada a 10 invitaciones por hora y a 100 invitaciones pendientes.

El propietario aprobó reducir el acceso de invitados a la interfaz web. Los invitados no acceden al servidor MCP: las rutas MCP existentes conservan la autenticación owner-only. Las sesiones WebAuthn y de privacidad de cada espacio se aíslan mediante el `tenant_id` resuelto en el servidor. Estas sesiones no son sesiones de Sites ni autorizaciones MCP.

## Límites de privacidad

Un espacio invitado usa un tenant aleatorio independiente para tareas, áreas, proyectos, cuentas, finanzas, Compras, notificaciones, privacidad, bitácora y respaldos. Las lecturas y escrituras se limitan en servidor y en la consulta de persistencia. Referencias a tareas, áreas o proyectos se verifican en el ámbito propio antes de aceptar cambios. Suspender o revocar un miembro impide operaciones posteriores, revoca sesiones WebAuthn y conserva todos sus registros. Reactivar restaura el mismo tenant.

El espacio inicial puede contener solo su fila técnica de `home_workspaces`; no se copian datos ni se crean ejemplos, categorías, cuentas, áreas o productos del propietario. La configuración financiera neutral se crea al comenzar una operación financiera; las preferencias de notificación internas, al consultar por primera vez el centro, sin que un GET cree una fila de espacio. Ninguna de esas configuraciones crea registros de negocio. Suspender o revocar invalida sesiones y desafíos de privacidad/MCP del miembro, y conserva su configuración de bloqueo para que la reactivación no lo deje fuera de su espacio si aún no tiene passkeys.

El ámbito histórico `casa-en-orden-shared` continúa asignado al espacio del propietario, y sus registros no se migran ni se reasignan. Los demás dominios personales del propietario mantienen su `owner_id` autenticado. Para invitados, ambos ámbitos se sustituyen por el tenant del miembro. El propietario administra el estado de acceso, pero la UI no le concede acceso a los datos de negocio de los invitados.

La infraestructura de Sites/D1 conserva sus capacidades operativas privilegiadas; este diseño evita el acceso entre usuarios en las rutas de aplicación, pero no afirma que un operador con acceso administrativo a infraestructura sea técnicamente incapaz de leer D1.

## Persistencia y transición

La migración `0027_issue43_invited_memberships.sql` es aditiva y crea solamente `app_users`, `app_user_invites`, `app_access_audit` y sus índices/checks. No modifica tablas históricas, no asigna propietarios, no importa datos y no contiene datos privados. La transición de manifiesto se prepara como v26→v27. Es una candidata local; no se ha instalado en D1 productiva.

Las operaciones de invitación expiran a los siete días, revocan sin borrar datos, permiten renovar invitaciones vencidas y usan restricciones únicas para impedir invitaciones pendientes duplicadas. La aceptación vuelve a comprobar la identidad, correo, estado y caducidad; la transacción crea exactamente un usuario y un espacio, incluso con reintentos concurrentes.

## Revisión del estado legado

La auditoría privada de solo lectura identificó un ámbito financiero histórico distinto del ámbito principal. Contiene diez categorías (ocho de gasto y dos de ingreso) y una fila de `finance_settings`; no aparecen cuentas, movimientos, presupuestos, obligaciones, ocurrencias, metas, repartos, vínculos de conceptos ni filas de auditoría asociadas. Las filas comparten una creación en bloque y ocho nombres coinciden con categorías actuales del propietario, pero no hay una entrada de auditoría que atribuya el origen a una persona. Una configuración o carga anterior es posible, no comprobada. El ámbito queda intacto y sin titular asignado; no se elimina, duplica, reclasifica ni reasigna. La migración v27 no lo toca.

La identidad autenticada de un invitado se vincula a un tenant aleatorio creado al aceptar la invitación; ni el navegador ni el correo pueden elegir ese tenant. Una prueba sintética adversarial usó como identidad de Sites el valor histórico de ese ámbito: el invitado recibió su propio espacio vacío y no obtuvo las categorías ni la configuración antiguas. Si el propietario solicita trasladar esos metadatos en el futuro, hace falta una decisión explícita de titularidad y un mapeo separado; la opción segura actual es conservarlos sin asignación.

## Pruebas sintéticas

`tests/issue43-access.test.ts` cubre:

- Invitación por correo exacto, rechazo de destinatario incorrecto, expiración, renovación, reutilización inválida y aceptación idempotente/concurrente.
- Creación de espacios vacíos para dos identidades y conservación del ámbito del propietario.
- Registros con nombres iguales, categorías financieras por tenant y rechazo de un vínculo de tarea a un área de otro tenant.
- Denegación de identidad/correo contradictorios, miembros suspendidos y MCP para invitados.
- Historial y marcado de lectura de notificaciones limitados al tenant.

La suite también limita la emisión por hora, verifica revocación de sesiones al suspender, prueba la deduplicación/lectura de avisos por tenant y confirma que una prevalidación/restauración de respaldo rechaza relaciones ajenas antes de escribir. La transición exacta v26→v27 se ensayó sobre D1 sintética con fallo atómico, rollback, preservación de filas y verificación de integridad; también se cubren las instalaciones independientes y actualizaciones históricas. Una prueba separada del código candidato sobre D1 v26 confirmó que el propietario conserva acceso a los estados de hogar y Finanzas mientras un invitado sin tabla de membresía falla cerrado con 503. Esto permite publicar primero el código compatible con v26, instalar v27 después de las autorizaciones correspondientes y habilitar invitaciones solo tras verificar el nuevo manifiesto. No se sembraron usuarios ni invitaciones. Las pruebas usan SQLite en memoria o Worker local y no escriben en D1 productiva.

## Verificaciones locales

En el código definitivo de esta candidata se ejecutó nuevamente la suite completa: 438/438 aprobadas, cero fallos. TypeScript y build pasaron; ESLint terminó sin errores y con cinco advertencias preexistentes. El build se reconstruyó desde el SHA exacto de la candidata. El paquete seguro reporta 270 archivos, no contiene SQL ni migraciones y no incluye el registro privado; su hash local se conserva separado del hash de almacenamiento que reportó Sites. La versión guardada v95 fue reabierta y confirmó el SHA de código esperado, sin deployment. Los metadatos legítimos de Sites permanecen en el checkout privado; la auditoría de la copia pública/sanitizada no se relajó.

La auditoría estricta `verify:hosting` conserva sus resultados históricos para operaciones DML legítimas de 0008/0010; no se cambiaron el control ni las migraciones. La revisión vigente confirma v93 exitoso en la revisión de entorno 38; el MCP propietario informa configuración de producción y release coincidente. La variable de identidad está presente, clasificada como secreta y redactada, pero esa lectura y el estado de release no prueban por sí solos la igualdad exacta requerida para el candidato. El helper oficial sí validó la identidad del manifiesto de fuente contra el Site seleccionado. El gate integral de hosting permanece sin aprobar hasta que exista evidencia oficial no sensible para la igualdad del secreto de runtime. El artefacto v95 se generó con `existing-site-code-only`; el TAR genérico del helper se descartó y no se envió a Sites.

El propietario aportó un respaldo lógico v2 exportado el 12-dic a las 22:07 UTC. Parseo, referencias restaurables, unicidad de IDs y cobertura declarada pasaron; las colecciones de Compras están incluidas y no parecen truncadas, pero el importador no restaura Compras. Auditoría se conserva como referencia y no se reimporta. El respaldo no contiene esquema físico/ledger de D1, identidad de instalación, propuestas/autorizaciones/nonces de MCP ni el ámbito financiero histórico separado; no es una restauración integral. No se restauró.

La aprobación de estas pruebas no constituye autorización para aplicar DDL productivo, cambiar visibilidad del Site, enviar enlaces reales, publicar ni habilitar invitados. El respaldo vigente ya está comprobado, pero la publicación permanece bloqueada por la ausencia de una atestación oficial no sensible de igualdad entre el secreto `MCP_SITE_PROJECT_ID` vigente y la identidad del Site. Después de resolver esa compuerta siguen requiriéndose autorizaciones de publicación y DDL separadas. #43 permanece abierto hasta la aceptación funcional; la sincronización a GitHub sigue pendiente bajo #64.
