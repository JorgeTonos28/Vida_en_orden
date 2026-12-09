export type LogicalBackupPayload = Record<string, unknown>;

/**
 * The JSON restore does not yet restore Shopping collections. Reject populated
 * Shopping payloads before any caller starts replacing household or finance data.
 */
export function assertRestorableLogicalBackup(value: unknown): asserts value is LogicalBackupPayload {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("El respaldo lógico no tiene un objeto raíz válido.");
  const source = value as LogicalBackupPayload;
  const shopping = source.shopping;
  if (!shopping || typeof shopping !== "object" || Array.isArray(shopping)) return;
  if (Object.entries(shopping as Record<string, unknown>).some(([key, rows]) => key !== "available" && Array.isArray(rows) && rows.length > 0)) {
    throw new Error("Este respaldo contiene datos de Compras, cuya restauración aún no está disponible. No se aplicó ningún cambio.");
  }
}

export function logicalBackupCoverage(state: Record<string, unknown>) {
  const finance = state.finance && typeof state.finance === "object" ? state.finance as Record<string, unknown> : {};
  const shopping = state.shopping && typeof state.shopping === "object" ? state.shopping as Record<string, unknown> : {};
  const collectionsAtLimit = Object.entries(shopping)
    .filter(([key, rows]) => key !== "available" && Array.isArray(rows) && rows.length >= 5000)
    .map(([key]) => key)
    .sort();
  const audits = Array.isArray(finance.audits) ? finance.audits.length : 0;
  return {
    kind: "logical-json",
    scope: "datos de hogar compartidos y datos de negocio del propietario autenticado",
    audit: {
      rowsIncluded: audits,
      ownerScoped: true,
      completeForOwner: true,
      restoredFromJson: false,
      note: "Se conserva la bitácora existente; las filas incluidas sirven como archivo de referencia y no se reinsertan como eventos verificados.",
    },
    shopping: {
      included: shopping.available === true,
      restorationSupported: false,
      maxRowsPerCollection: 5000,
      collectionsAtLimit,
      possiblyTruncated: collectionsAtLimit.length > 0,
    },
    excluded: ["esquema físico y ledger de D1", "identidad y configuración de la instalación", "propuestas, autorizaciones, evidencias, nonces y estado interno de MCP"],
  };
}
