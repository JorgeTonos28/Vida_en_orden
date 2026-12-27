# Compilación de recuperación para D1 v34

Esta referencia identifica el paquete de recuperación de solo lectura para la transición de #95–#98. Su código conserva los cálculos de v34 y los controles de privacidad. Las escrituras de negocio y la instalación de esquema permanecen bloqueadas. El desbloqueo y bloqueo mediante WebAuthn conservan únicamente las escrituras de seguridad necesarias.

## Construcción y verificación

1. Usar un checkout limpio del commit de recuperación registrado. Instalar las dependencias con `npm ci` y usar Node 24.
2. Ejecutar `VEO_BUILD_RECOVERY_READ_ONLY=true npm run build` y `npm run verify:recovery-v34`.
3. Empaquetar dos veces con `node scripts/package-reproducible-site.mjs <tar-absoluto-nuevo> <helper-sites-absoluto> recovery-read-only`. Comparar archivos y manifiestos, y verificar el hash de cada archivo contra la salida compilada.
4. Guardar en Sites mientras este commit sea el HEAD configurado. Confirmar que el ID guardado y el hash de almacenamiento corresponden a este paquete. No publicarlo durante la preparación.

Sites reutiliza una versión guardada si el SHA de origen coincide. Por eso la referencia de recuperación tiene un commit propio y la candidata normal se guarda después desde un commit sucesor. Los paquetes no incluyen SQL ni ejecutan migraciones al desplegarse.

## Uso ante un incidente

Con D1 v34, conservar la base y suspender las escrituras de negocio. Tras la autorización productiva correspondiente, desplegar la versión de recuperación verificada y comprobar lecturas, privacidad y paridad UI/MCP. Mantener cerrado el instalador. Si los cálculos también resultan afectados, preparar una corrección hacia delante compatible con v34 antes de reabrir escrituras. No restaurar datos ni ejecutar DDL inverso como parte de la recuperación de código.

## Referencia operativa

La versión de recuperación v120 se verificó y guardó por separado. La identidad del commit privado y los hashes de los paquetes se conservan en el registro privado de la instalación. No se debe usar esta referencia para restaurar datos o revertir el esquema.
