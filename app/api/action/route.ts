import { action, stateFor, userId, userName } from "@/lib/home-server";
import { v2Action, v2StateFor } from "@/lib/v2-server";
import { assertRestorableLogicalBackup } from "@/lib/backup/logical";

export const runtime = "edge";

export async function POST(request: Request) {
  try {
    const user = userId(request);
    const body = await request.json() as Record<string, unknown>;
    if (body.action === "finance.transaction.reclassify") return Response.json({ error: "Esta reclasificación requiere una propuesta MCP autorizada." }, { status: 403 });
    let actionResult: unknown;
    if (body.action === "backup.restore") {
      assertRestorableLogicalBackup(body.data);
      await action(user, userName(request), { action: "importBackup", data: body.data });
      await v2Action(user, { action: "backup.restoreV2", data: body.data });
    } else if (String(body.action || "").includes(".")) {
      actionResult = await v2Action(user, body);
    } else {
      actionResult = await action(user, userName(request), body);
    }
    const [home, v2] = await Promise.all([stateFor(), v2StateFor(user)]);
    return Response.json({ ...home, ...v2, actionResult });
  } catch (error) {
    if (error instanceof Response) return error;
    return Response.json({ error: error instanceof Error ? error.message : "Error" }, { status: 400 });
  }
}
