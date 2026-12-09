import { stateFor, userId } from "@/lib/home-server";
import { v2StateFor } from "@/lib/v2-server";
import { logicalBackupCoverage } from "@/lib/backup/logical";

export const runtime = "edge";

export async function GET(request: Request) {
  try {
    const owner = userId(request);
    const [home, v2] = await Promise.all([stateFor(), v2StateFor(owner, { includeAllAuditsForBackup: true })]);
    const state = { ...home, ...v2 };
    return Response.json({ version: 2, exportedAt: new Date().toISOString(), coverage: logicalBackupCoverage(state), ...state }, {
      headers: { "cache-control": "private, no-store" },
    });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "No se pudo exportar el respaldo lógico." }, { status: 500, headers: { "cache-control": "private, no-store" } });
  }
}
