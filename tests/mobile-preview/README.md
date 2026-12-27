# Pruebas de diseño adaptable

La vista de prueba utiliza los componentes reales con datos sintéticos en memoria. Las solicitudes de escritura a la API se rechazan y no se conecta a D1.

Desde la raíz del proyecto se inicia el servidor local.

```sh
node node_modules/vite/bin/vite.js --config tests/mobile-preview/vite.config.mjs --configLoader native
```

Abra `http://127.0.0.1:4173/tests/mobile-preview/runner.html` y espere el informe JSON. La prueba recorre 320, 360, 375, 390, 430, 768, 1024, 1280 y 1440 px mediante un marco de prueba. Comprueba el ancho del documento, abre detalles de tareas y conceptos, despliega la conciliación y abre las acciones Incorporar, Conciliar y Revisar. `failures` debe estar vacío. Las barras de navegación con desplazamiento propio se excluyen de la lista de elementos desbordados.

Para recoger el resultado desde un proceso local, configure `MOBILE_TEST_RESULT` con una ruta de salida y abra el mismo enlace con `?report=1`. El servidor de prueba solo escribe el informe en esa ruta cuando se configura explícitamente.
