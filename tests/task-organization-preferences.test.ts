import assert from "node:assert/strict";
import test from "node:test";
import { testDatabase } from "./helpers/d1.ts";
import { action, ensureSeed, stateFor } from "../lib/domain/home-service.ts";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { HOUSEHOLD_SCOPE } from "../lib/data-scopes.ts";
import { defaultTaskOrganizationConfig } from "../lib/task-organization.ts";

test("la UI persiste modo, perfiles y favoritos por usuario sin modificar la planificación compartida", async () => {
  const f = testDatabase();
  try {
    const owner = defaultTaskOrganizationConfig();
    owner.activeMode = "next_actions";
    owner.favorites.areaIds = ["user-a-area"];
    const other = defaultTaskOrganizationConfig();
    other.favorites.areaIds = ["user-b-area"];
    await runWithDomainDatabase(f.database, async () => {
      await action("preference-user-a", "Synthetic owner A", { action: "workspace", taskOrganization: owner });
      await action("preference-user-b", "Synthetic owner B", { action: "workspace", taskOrganization: other });
    });
    const [stateA, stateB] = await Promise.all([
      runWithDomainDatabase(f.database, () => stateFor("preference-user-a")),
      runWithDomainDatabase(f.database, () => stateFor("preference-user-b")),
    ]);
    assert.equal(stateA.taskOrganizationReady, true);
    assert.equal(stateA.taskOrganization.activeMode, "next_actions");
    assert.deepEqual(stateA.taskOrganization.favorites.areaIds, ["user-a-area"]);
    assert.deepEqual(stateB.taskOrganization.favorites.areaIds, ["user-b-area"]);
    assert.equal(Number(f.sqlite.prepare("SELECT COUNT(*) AS total FROM home_workspaces WHERE user_id=?").get(HOUSEHOLD_SCOPE)?.total), 1);
    assert.equal(Number(f.sqlite.prepare("SELECT COUNT(*) AS total FROM home_user_preferences").get()?.total), 2);
  } finally {
    f.close();
  }
});

test("la fuente v31 falla cerrada al guardar preferencias y no aplica un cambio parcial", async () => {
  const f = testDatabase(31);
  try {
    await runWithDomainDatabase(f.database, () => ensureSeed());
    const before = f.sqlite.prepare("SELECT budget_limit,sort_mode,updated_at FROM home_workspaces WHERE user_id=?").get(HOUSEHOLD_SCOPE);
    const config = defaultTaskOrganizationConfig();
    await assert.rejects(() => runWithDomainDatabase(f.database, () => action("preference-user-a", "Synthetic owner", { action: "workspace", taskOrganization: config })), /requiere la actualización de esquema 0032/);
    const after = f.sqlite.prepare("SELECT budget_limit,sort_mode,updated_at FROM home_workspaces WHERE user_id=?").get(HOUSEHOLD_SCOPE);
    assert.deepEqual(after, before);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM sqlite_master WHERE type='table' AND name='home_user_preferences'").get()?.total, 0);
  } finally {
    f.close();
  }
});
