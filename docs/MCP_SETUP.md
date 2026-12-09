# Configuración del servidor MCP

## Superficie

El servidor está en `app/mcp/route.ts` y `lib/mcp/server.ts`. El endpoint es `POST /mcp`. El transporte exige JSON-RPC/MCP moderno, headers de protocolo coherentes, `application/json` y un cuerpo acotado.

El manifiesto de Sites declara:

```json
{
  "d1": "DB",
  "capabilities": ["mcp"]
}
```

Cada instalación debe crear su propio Site, configurar su propio binding `DB` y reemplazar el marcador de `.openai/hosting.json` con el `project_id` de esa instalación. No se puede importar automáticamente el Site privado de otra cuenta.

## Identidad y owner-only

Sites autentica la visita y entrega `oai-authenticated-user-id` y `oai-authenticated-user-email`. El endpoint compara esos valores con la política configurada en el runtime. Si falta identidad responde 401; si no coincide con el propietario responde 403; si no existe política responde 503.

Configura los secretos mediante el panel o la herramienta oficial de Sites. No los guardes en `.openai/hosting.json`, `.env`, GitHub Actions ni archivos de ejemplo.

## Catálogo de lectura

La fuente privada actual contiene 32 herramientas base de lectura y sus schemas cerrados en `lib/mcp/server.ts`. El servicio de consultas está en `lib/mcp/read-service.ts`. El catálogo productivo cambia únicamente al publicar un release de Sites.

Todas:

- son de solo lectura;
- tienen `readOnlyHint=true` y `destructiveHint=false`;
- tienen límites y paginación cuando devuelven colecciones;
- filtran los datos privados por la identidad autenticada;
- no aceptan SQL, endpoints, tablas ni un propietario provisto por el modelo.

`get_financial_day_projection` consulta una fecha y el escenario completo o conservador. Reutiliza el motor de disponibilidad del calendario, protege el presupuesto del mes completo y ofrece detalles estructurados de ingresos, compromisos y flujo de caja. Sus argumentos son `date` (obligatorio), `scenario` y `detail_limit` (1–50). Cada desglose tiene conteo y marca de truncamiento. Los importes se devuelven en unidad monetaria menor. El servicio es owner-only y estrictamente de lectura. La herramienta está en la fuente privada y no está disponible en el catálogo productivo antes de su publicación.

## Validación después de publicar

Desde una conversación nueva de ChatGPT con el plugin de tu Site:

1. Ejecuta `get_capabilities` y confirma que el catálogo corresponde al release publicado y que la herramienta diaria aparece tras el despliegue. Comprueba las anotaciones de lectura. El estado de escrituras y WebAuthn se valida como controles independientes.
2. Ejecuta `get_my_profile` y confirma la identidad propia.
3. Invoca una herramienta de cada módulo.
4. Repite al menos una consulta con `limit=1` y el `nextCursor` recibido.
5. Ejecuta `validate_references` y documenta el resultado.
6. Confirma que no existe ninguna herramienta de crear, editar, eliminar, anular o restaurar.

Una lista de herramientas no sustituye la prueba individual desde el plugin de la nueva instalación.

Cuando Sites permite publicar con la capacidad `mcp`, puede crear e instalar automáticamente el plugin privado del nuevo Site. Comprueba su conexión mediante la herramienta oficial de Sites con `include_mcp_connection: true` y usa el `plugin_id` devuelto. Si la plataforma confirma que está instalado pero esta conversación no recibe sus herramientas, abre una conversación nueva y selecciona el plugin de esa instancia. No reutilices el plugin original ni configures un servidor local para sustituir esa comprobación.
