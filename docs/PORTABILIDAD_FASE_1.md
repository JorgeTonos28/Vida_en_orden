# Portabilidad de Vida en Orden · Fase 1

## Resultado y alcance

La rama de fase 1 implementa un runtime Node persistente para ensayos locales con datos sintéticos. Conserva React, las rutas Next.js, los servicios de dominio y los contratos MCP. El binding D1 se sustituye por el adaptador SQLite en el build de Node. El build original de Workers continúa disponible.

El servidor se limita a loopback y exige una instalación sintética explícita. Su puerta de entrada utiliza credenciales de prueba separadas para web y MCP. Las sesiones web son temporales y desaparecen al reiniciar. La ejecución de negocio por MCP permanece deshabilitada. Esta implementación requiere la identidad real de fases posteriores antes de cualquier instalación operativa.

## Runtime y seguridad

- Configuración obligatoria y validada para modo, directorio, TLS, puerto y credenciales sintéticas. Se rechaza una configuración productiva incompatible.
- El directorio de datos debe ser absoluto, real y marcado como sintético. La inicialización crea un directorio nuevo y rechaza uno existente.
- El proceso verifica el esquema y el marcador de aplicación antes de aceptar solicitudes. Las migraciones no se ejecutan al arrancar.
- Las rutas `/health/live` y `/health/ready` aceptan GET y HEAD. La sonda de disponibilidad usa `SELECT 1` y no escribe datos de negocio.
- El perímetro rechaza hosts y orígenes inesperados, elimina cabeceras de identidad aportadas por clientes y mantiene los controles de privacidad y CSRF de la aplicación.
- El cierre deja de aceptar solicitudes, espera las conexiones activas y cierra SQLite. Tras diez segundos puede cortar conexiones pendientes y señalar un cierre forzado.
- La aprobación WebAuthn real, OAuth MCP, el registro de clientes y el enlace de propietario continúan en #107 y #108.

## Persistencia y migraciones

SQLite utiliza WAL, `foreign_keys=ON`, `synchronous=FULL` y un tiempo de espera de bloqueo de 5.000 ms. Los lotes del adaptador usan `BEGIN IMMEDIATE` con confirmación o rollback. Las operaciones financieras conservan enteros en unidades monetarias menores. Los enlaces que exceden el rango entero seguro de JavaScript se rechazan.

Las 35 migraciones se aplican en orden dentro de una transacción junto con el ledger local. El ledger registra nombre, posición y SHA-256. El verificador reconstruye el esquema desde las migraciones y compara sus definiciones con el catálogo local. Rechaza una base desconocida, un historial alterado y cambios de esquema fuera del ledger. El marcador MCP se inicializa dentro de la misma transacción para instalaciones sintéticas.

La reconstrucción contiene 126 tablas de aplicación, 1.404 columnas, 201 índices explícitos, 125 implícitos y 144 triggers. El ledger local es una tabla adicional. El catálogo productivo observado sigue limitado a 50 nombres y requiere comparación administrativa completa.

## Copias y recuperación

La copia usa la API de respaldo en línea de SQLite y captura los cambios confirmados del WAL. El manifiesto registra tamaño, SHA-256, huella de esquema y número de migraciones. Se comprueban integridad, claves foráneas, marcador y esquema. La restauración exige un directorio nuevo y verifica el archivo antes de habilitarlo.

El ensayo de dominio ejecuta las operaciones sintéticas del catálogo, restaura la copia y compara huellas por tabla. Incluye transacciones, obligaciones, distribuciones, fondos y auditoría. También hay pruebas de corrupción del archivo, manifiesto alterado e interrupción de una transacción abierta.

Las copias del ensayo no están cifradas ni firmadas. Para uso operativo quedan pendientes custodia cifrada, autenticidad, retención, recuperación ensayada en hosting y separación entre escritor y restauración. Un hash local detecta cambios accidentales y por sí solo no acredita el origen de una copia.

## Pruebas y rendimiento

| Comprobación | Evidencia local |
| --- | --- |
| `npm run test:sqlite` | 12 pruebas aprobadas. Incluye D1 local, rollback, JSON, restricciones, triggers, WAL y recuperación tras interrupción |
| `npm run test:runtime` | 2 pruebas aprobadas. Configuración cerrada, UI y MCP simultáneos, CSRF, sesiones y persistencia tras reinicio |
| Ensayo de dominio | Catálogo completo sobre SQLite persistente, copia, restauración y comparación de todas las tablas |
| `npm run test:poc` | Aprobada la regresión de la pasarela de fase 0 |
| `npm run runtime:build` | Compilación Next.js y TypeScript aprobada |
| `npm run verify:schema` | Aprobada con generación aislada. En Windows la primera ejecución dentro del sandbox falló por una consulta de cuenta del sistema |
| `npm run audit:public` | 534 archivos, sin hallazgos |

La prueba de dominio existente también ejecuta el mismo escenario sobre D1 local en CI. La CI completa del PR valida las regresiones del runtime original, las finanzas y MCP. En Windows el cierre de proceso de prueba usa un canal local de control. En Linux se verifica SIGTERM sobre el servidor real.

La primera prueba del runtime detectó que faltaba inicializar el marcador de esquema MCP. Se incorporó a la transacción de instalación. La prueba de reinicio se ejecuta en procesos separados para reproducir el ciclo real de Node y evitar la caché global del framework.

El ensayo en disco local usa siete muestras por volumen en Node 22.22.1. Los tiempos siguientes son orientativos y dependen de la máquina.

| Tareas | Estado mediano | Estado p95 | Búsqueda MCP mediana | Búsqueda MCP p95 | Retraso p95 del siguiente turno, búsqueda |
| --- | --- | --- | --- | --- | --- |
| 100 | 3,23 ms | 5,96 ms | 6,57 ms | 49,07 ms | 51,64 ms |
| 1.000 | 24,51 ms | 28,12 ms | 42,39 ms | 55,57 ms | 57,15 ms |
| 5.000 | 142,95 ms | 161,57 ms | 222,50 ms | 233,37 ms | 236,19 ms |

Las consultas síncronas bloquean el bucle de Node durante parte de la operación. Antes del corte se necesitan pruebas con historial financiero representativo, disco y límites del hosting. Si la latencia supera los objetivos acordados, evaluar un proceso de trabajo dedicado antes de habilitar tráfico.

## Reproducción local

Requiere Node 22.16 o posterior, npm y OpenSSL para las pruebas HTTPS. Los comandos siguientes generan únicamente archivos y credenciales sintéticos en un directorio temporal nuevo.

```sh
npm ci
npm run runtime:build
npm run test:sqlite
npm run test:runtime
npm run benchmark:runtime

umask 077
scratch="$(mktemp -d)"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 \
  -keyout "$scratch/key.pem" -out "$scratch/cert.pem" \
  -subj /CN=localhost -addext subjectAltName=DNS:localhost
export VEO_RUNTIME_MODE=synthetic
export VEO_DATA_DIR="$scratch/installation"
export VEO_TLS_KEY_FILE="$scratch/key.pem"
export VEO_TLS_CERT_FILE="$scratch/cert.pem"
export VEO_PORT=3443
export VEO_SYNTHETIC_BOOTSTRAP_TOKEN="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
export VEO_SYNTHETIC_MCP_TOKEN="$(node -p "require('node:crypto').randomBytes(32).toString('hex')")"
npm run runtime:storage -- init
npm run runtime:storage -- verify
npm run runtime:start
```

El servidor se detiene con Ctrl-C. Con el mismo entorno local y después de detenerlo se puede ensayar una copia con `VEO_BACKUP_DIR` apuntando a un directorio nuevo. Para restaurar se asigna `VEO_DATA_DIR` a otro directorio inexistente. Los comandos `backup`, `verify-backup`, `restore` y `migrate` rechazan destinos o esquemas incompatibles. Las credenciales y copias deben permanecer fuera de Git.

## Trabajo pendiente

- Validar ejecución persistente, proxy HTTPS, reinicios, disco local y cuotas en una cuenta aislada de hosting con autorización específica.
- Completar identidad y OAuth interoperable con ChatGPT. Verificar WebAuthn y R1/R2/R3 en el nuevo origen.
- Obtener el catálogo D1 y la comparación privada de fuente. Mantener #54 abierto hasta acreditar la invalidación independiente de SIWC.
- Confirmar acceso administrativo a la exportación nativa de D1 o desarrollar el exportador lógico integral de #109.
- Ensayar la conciliación, las copias cifradas, la aceptación y el retorno antes del corte.

## Estimación restante

| Trabajo | Días-persona orientativos |
| --- | --- |
| Endurecimiento final de runtime e integración | 1–3 |
| Identidad web y OAuth MCP | 5–9 |
| WebAuthn y autorizaciones | 3–6 |
| Exportación, importación y conciliación | 4–7 |
| Hosting y recuperación | 3–6 |
| Aceptación, corte y retorno | 3–5 |
| Total base restante | 19–36 |

Si se necesita un servidor de autorización adicional, reservar 4–8 días más. El rango condicionado es 23–44 días-persona. Las cifras dependen de la evidencia de identidad, hosting y acceso al catálogo. La recomendación es revisar #106 y continuar con #107 después de integrar la fase 1.
