# Transición privada de #95–#98 a D1 v34

## Alcance y estado

La candidata conserva los fondos de tránsito y de terceros con vínculos explícitos, la navegación móvil y el lote de listas vacías. No reclasifica movimientos ni cambia presupuestos. La migración 0034 agrega cuatro tablas, seis índices y seis disparadores de revisión. El instalador MCP utiliza su manifiesto fijo, no un SQL enviado por el navegador.

La versión productiva de referencia es v118 con D1 v33. Después de instalar v34, v118 deja de ser una recuperación válida. Su inspector rechaza un manifiesto más reciente y sus cálculos no excluyen correctamente los fondos de terceros.

## Suspensión y renovación

`VEO_WRITE_MODE=paused` se aplica al desplegar la candidata. El valor ausente o `open` deja el modo normal. Los demás valores suspenden escrituras. UI y procesos de notificaciones quedan bloqueados y MCP conserva lecturas sin propuestas. D1 admite solo lecturas a través del acceso habitual.

El instalador fijo de esquema requiere propietario, origen, CSRF, diagnóstico y confirmación. La renovación R1/R2 dispone de una capacidad distinta, accesible solo desde su endpoint autenticado. Permite las sentencias exactas de desafío y emisión, consumo, sustitución de una autorización anterior y auditoría. La revocación manual y las escrituras de negocio siguen bloqueadas. WebAuthn, release, instalación, origen, catálogo y caducidad siguen siendo obligatorios. Una autorización vigente durante la pausa no habilita escrituras de negocio. La variante de recuperación bloquea también la renovación y el instalador.

La suspensión rige para cada deployment. No detiene solicitudes ya iniciadas en v118 ni conexiones externas a D1. No hay contador de solicitudes en vuelo ni barrera exclusiva de infraestructura acreditados. El procedimiento siguiente reduce el riesgo sin afirmar un drenaje absoluto.

## Preparación y transición controlada

1. Verificar el respaldo lógico reciente con el verificador local. La exportación no es una imagen física, no ofrece una instantánea transaccional demostrada y no permite restaurar íntegramente compras, auditoría o autenticadores. No importarla en producción. Mantenerla protegida y conservar la referencia de recuperación v120.
2. El propietario cierra sesiones de uso, detiene clientes MCP y automatizaciones conocidas y se abstiene de usar la aplicación. Revisar otros escritores conocidos. La candidata pausada detiene el procesamiento interno de notificaciones.
3. Con autorización productiva explícita, configurar la pausa y desplegar la candidata exacta. La v118 no reconoce esta compuerta. Comprobar que se sirve la versión pausada y que las propuestas MCP y escrituras ordinarias están suspendidas. No probarlo creando registros reales.
4. Verificar estabilidad de lecturas, revisión de negocio y auditoría disponible en varias observaciones espaciadas. Consultar registros de ejecución y versión si el proveedor los ofrece. El paso del tiempo y la estabilidad reducen el riesgo, pero no demuestran que todas las solicitudes antiguas terminaron. Presentar la incertidumbre residual al propietario antes de autorizar DDL.
5. Con esa autorización, usar exclusivamente el instalador oficial v34, comprobar manifiesto, integridad, lecturas y conservación de los datos anteriores. No enviar SQL manual ni ejecutar backfill. Ante una instalación parcial, inspeccionar y reintentar solo el manifiesto fijo si es compatible.
6. Alinear el pin MCP con el SHA exacto y realizar el deployment técnico de la misma candidata manteniendo la pausa. Renovar R1/R2 con WebAuthn del propietario en `/approvals/authorization`. Confirmar grant ligado al release y negocio aún suspendido. R3 conserva su aprobación individual.
7. Solo con autorización de reapertura, establecer `VEO_WRITE_MODE=open` y desplegar la misma candidata. Verificar salud, privacidad y paridad UI/MCP. Las verificaciones productivas y la aceptación móvil no deben crear movimientos de prueba.

## Recuperación

Antes del DDL, si falla la publicación se puede recuperar v118 con D1 v33 y su pin compatible. Después de comenzar el DDL, conservar las adiciones y examinar el estado. Nunca ejecutar migraciones inversas, DROP, backfill ni restauración productiva automática.

La variante `recovery-read-only` se compila desde el mismo commit con `VEO_BUILD_RECOVERY_READ_ONLY=true`. Conserva los cálculos v34 y los controles de privacidad. La suspensión de escrituras de negocio queda fijada al compilar y bloquea también el instalador. Solo el endpoint de privacidad permite las escrituras de seguridad necesarias para bloquear o desbloquear con WebAuthn. Rechaza cambios de configuración y administración de autenticadores. Su artefacto es distinto del de publicación. Si hay un incidente tras v34, se puede desplegar esta variante mediante autorización específica para recuperar lecturas verificadas. No sustituye una corrección de código si el defecto afecta también a sus cálculos. En ese caso preparar y probar una corrección hacia delante compatible con v34 antes de reabrir escrituras. No se ejecuta una restauración de datos como rollback de código.

## Paquete reproducible

Desde un commit limpio, compilar el modo normal con `npm run build`. Para la variante de recuperación usar `VEO_BUILD_RECOVERY_READ_ONLY=true npm run build`. El SHA de release se obtiene del commit Git. Usar el empaquetador de código existente mediante `node scripts/package-reproducible-site.mjs <archivo-absoluto-nuevo> <helper-sites-package-absoluto> <candidate|recovery-read-only>`. El script excluye SQL, normaliza orden, permisos, propietario y fechas del TAR, y comprime con `gzip -n`. Emite un manifiesto por archivo con SHA-256 y un hash del archivo comprimido. No compila, publica ni cambia D1.

Repetir el empaquetado sobre la misma salida compilada y comparar ambos hashes. Verificar por separado la salida del build, el SHA del Worker y el modo mediante las pruebas locales. La igualdad del TAR no demuestra que dos compilaciones de herramientas distintas produzcan los mismos bytes. Preservar los manifiestos fuera del repositorio y dentro del almacenamiento privado autorizado.

## Estado de la transición

La instalación del propietario completó la transición a D1 v34 y publicó v123. La recuperación compatible v120 permanece disponible como referencia de solo lectura. Los commits y hashes privados se conservan en el registro privado. La aceptación funcional y la sincronización se documentan en RELEASE_V123_SYNC.md.
