# Renovación WebAuthn durante la suspensión

La ruta de autorización del propietario conserva las verificaciones existentes de sesión, origen, CSRF, credencial, firma, release, instalación y catálogo. Durante la pausa admite únicamente el desafío y la emisión R1/R2. Una capacidad local de base de datos permite solo las sentencias exactas de ese flujo. Los lotes rechazan sentencias ajenas a la capacidad. La autorización emitida permanece inactiva para escrituras de negocio hasta la reapertura.

La pausa no habilita revocación, propuestas R3, administración de privacidad, movimientos ni procesos internos. La compilación de recuperación sigue impidiendo renovar autorizaciones. La versión de recuperación v120 y sus referencias verificadas se conservan por separado.

Las pruebas locales con D1/workerd cubren escrituras concurrentes bloqueadas, aislamiento de lotes, firma WebAuthn sintética, CSRF y origen, consumo único concurrente, auditoría de la emisión y reapertura. No sustituyen una prueba de drenaje en la infraestructura productiva. Para la transición y sus riesgos residuales, seguir ISSUE95_98_RELEASE_TRANSITION.md.
