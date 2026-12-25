# Empaquetado reproducible de una actualización de Sites

Este procedimiento sirve para comparar paquetes de contenido idéntico. La normalización se realiza después del empaquetado oficial y no modifica el código compilado ni reemplaza las verificaciones de publicación. Cada archivo TAR conserva la ficha mínima de Sites y el Worker ya compilado.

## Preparación

1. Confirma el commit limpio, el SHA incorporado al Worker y el modo `existing-site-code-only`. Usa Node 24 y el archivo de bloqueo para construir desde ese commit cuando corresponda.
2. Genera el paquete oficial a partir de la compilación existente con `scripts/package-existing-site-update.mjs`. Comprueba la ausencia de migraciones y archivos privados adicionales, el binding y la identidad de los archivos de la compilación. Conserva el paquete original y su SHA-256.
3. Para obtener una variante determinista, usa GNU tar y gzip de versiones fijadas. Registra sus versiones junto al SHA del código. Ejecuta el siguiente procedimiento con rutas absolutas a un paquete oficial verificado y a un archivo de salida nuevo.

```bash
set -euo pipefail
export LC_ALL=C TZ=UTC
input=/ruta/absoluta/paquete-oficial.tar.gz
output=/ruta/absoluta/paquete-normalizado.tar.gz
test -f "$input"
test ! -e "$output"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT

# Rechaza rutas inseguras, duplicados y enlaces antes de extraer.
python3 - "$input" <<'PY'
import pathlib, sys, tarfile
with tarfile.open(sys.argv[1], "r:gz") as archive:
    seen = set()
    for member in archive:
        name = member.name.rstrip("/")
        path = pathlib.PurePosixPath(name)
        if (not name or path.is_absolute() or ".." in path.parts
                or path.parts[0] != "dist" or name in seen
                or not (member.isfile() or member.isdir())):
            raise SystemExit("Entrada de archivo no admitida")
        seen.add(name)
    if not {"dist/server/index.js", "dist/.openai/hosting.json"} <= seen:
        raise SystemExit("Faltan archivos de despliegue")
PY
tar --no-same-owner --no-same-permissions -xzf "$input" -C "$stage"
find "$stage/dist" -type f -exec chmod 0644 {} +
find "$stage/dist" -type d -exec chmod 0755 {} +
tar --sort=name --format=posix \
  --pax-option='exthdr.name=%d/PaxHeaders/%f,delete=atime,delete=ctime' \
  --mtime=@0 --owner=0 --group=0 --numeric-owner \
  -C "$stage" -cf - dist | gzip -n -9 > "$output"
sha256sum "$output"
```

## Verificación

Repite la normalización sobre el mismo paquete de entrada en otro directorio temporal y compara ambos resultados con `cmp` y `sha256sum`. Compara también la lista de rutas y el SHA-256 de cada archivo extraído con los del paquete oficial. Los metadatos de propietario, permisos, fecha y cabeceras extendidas se normalizan; el contenido debe permanecer idéntico.

La receta supone la misma versión de GNU tar y gzip y el mismo contenido de entrada. No garantiza que dos compilaciones independientes produzcan los mismos bytes. Para eso deben fijarse también dependencias, entorno de compilación y fuentes de variación del empaquetador de la aplicación. No sustituyas un artefacto ya autorizado por la variante normalizada sin verificar su contenido y registrar su nuevo hash.
