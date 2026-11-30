import { MAX_PRODUCTION_EXECUTION_WINDOW_MS } from "./production-execution-policy.ts";

export const R3_APPROVAL_WINDOW_MS = MAX_PRODUCTION_EXECUTION_WINDOW_MS;

export function approvalExecutionMessage(risk: "R1" | "R2" | "R3" | string | undefined, productionReady: boolean, temporaryAuthorizationActive: boolean): string {
  if (risk === "R3") {
    const seconds = Math.floor(R3_APPROVAL_WINDOW_MS / 1000);
    return productionReady
      ? `Esta es una operación R3. Requiere WebAuthn para esta propuesta exacta y la ejecución debe comenzar dentro de los ${seconds} segundos posteriores a approved_at.`
      : `Esta es una operación R3. Requiere WebAuthn para esta propuesta exacta, con una ventana de ${seconds} segundos desde approved_at. Las compuertas productivas están cerradas, por lo que no puede ejecutarse ahora.`;
  }
  if (!productionReady) return "La ejecución productiva está deshabilitada para este release. La aprobación puede registrarse, pero no ejecutará cambios de negocio.";
  return temporaryAuthorizationActive
    ? "R1/R2 pueden ejecutarse durante la autorización temporal vigente del propietario, con alcance limitado y vencimiento absoluto de cinco días."
    : "R1/R2 requieren una autorización WebAuthn temporal del propietario vigente por cinco días antes de ejecutar.";
}
