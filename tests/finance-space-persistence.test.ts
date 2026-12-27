import assert from "node:assert/strict";
import test from "node:test";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action, v2StateFor } from "../lib/domain/v2-service.ts";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { financeSpaceScopeLabel } from "../lib/finance-space-scope.ts";
import { withoutFinancialAccess } from "../lib/privacy/projection.ts";
import { emptyData } from "../lib/app-types.ts";
import { testDatabase } from "./helpers/d1.ts";

test("reopening, refreshing and unlocking preserve the selected financial scope and match MCP", async () => {
  const fixture = testDatabase();
  const owner = "synthetic-scope-owner";
  const now = () => new Date("2026-12-15T15:00:00Z");
  const run = <T>(fn: () => T) => runWithDomainDatabase(fixture.database, fn, now);
  const act = (action: string, input: Record<string, unknown>) => run(() => v2Action(owner, { action, ...input }));
  const reads = createMcpReadService(fixture.database, { userId: owner, email: "owner@example.test", fullName: null }, now);
  try {
    const personal = await act("finance.space.create", { name: "Personal" }) as { id: string };
    const business = await act("finance.space.create", { name: "Business" }) as { id: string };
    for (const [spaceId, amount] of [[personal.id, 10000], [business.id, 25000]] as const) {
      await act("finance.account.create", { name: "Synthetic " + spaceId, type: "cash", openingBalanceMinor: amount, openingBalanceDate: "2026-12-01", spaceId });
    }
    await act("finance.space.set_default", { spaceId: personal.id });
    for (const [id, label, liquid] of [[business.id, "Business", 25000], [null, "Todos los espacios", 35000], [personal.id, "Personal", 10000]] as const) {
      await act("finance.space.select", { spaceId: id });
      const preference = () => fixture.database.prepare("SELECT default_space_id,selected_space_id,updated_at FROM finance_space_preferences WHERE owner_id=?").bind(owner).first();
      const before = await preference();
      for (let i = 0; i < 3; i++) {
        const state = await run(() => v2StateFor(owner));
        assert.equal(state.finance.selectedSpaceId, id);
        assert.equal(state.finance.defaultSpaceId, personal.id);
        assert.equal(financeSpaceScopeLabel(state.finance), label);
        assert.equal(state.finance.summary.liquidMinor, liquid);
        const budget = await reads.getBudget({ month: "2026-12", ...(id ? { finance_space_id: id } : {}), limit: 1 }) as { summary: Record<string, number> };
        for (const key of ["liquidMinor", "committedMinor", "uncommittedMinor", "budgetRemainingMinor", "obligationReservedMinor", "goalReservedMinor", "safetyBufferMinor"] as const) {
          assert.equal(state.finance.summary[key], budget.summary[key], key);
        }
        const locked = withoutFinancialAccess({ ...emptyData, finance: { ...emptyData.finance, selectedSpaceId: state.finance.selectedSpaceId, spaces: state.finance.spaces } });
        assert.equal(locked.finance.selectedSpaceId, null);
        assert.equal(locked.finance.spaces.length, 0);
      }
      assert.deepEqual(await preference(), before, "reads must not rewrite the selection");
    }
  } finally { fixture.close(); }
});

test("scope labels do not silently identify an unknown space as All", () => {
  assert.equal(financeSpaceScopeLabel({ selectedSpaceId: "missing", spaces: [] }), "Espacio no disponible");
});
