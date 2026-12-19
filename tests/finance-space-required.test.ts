import assert from "node:assert/strict";
import test from "node:test";
import { runWithDomainDatabase } from "../lib/domain/context.ts";
import { v2Action } from "../lib/domain/v2-service.ts";
import { testDatabase } from "./helpers/d1.ts";

test("finance requires an owned active space and preserves separate allocations", async () => {
  const f = testDatabase();
  const owner = "synthetic-space-owner";
  const run = (action: string, body: Record<string, unknown>) => runWithDomainDatabase(f.database, () => v2Action(owner, { action, ...body }), () => new Date("2026-12-15T15:00:00Z"));
  try {
    const personal = await run("finance.space.create", { name: "Personal" }) as { id: string };
    const business = await run("finance.space.create", { name: "Business" }) as { id: string };
    const account = { name: "Synthetic", type: "cash", openingBalanceMinor: 10000, openingBalanceDate: "2026-12-01" };
    await assert.rejects(() => run("finance.account.create", account), /espacio/i);
    await assert.rejects(() => run("finance.account.create", { ...account, spaceId: "foreign" }), /espacio/i);
    const created = await run("finance.account.create", { ...account, spaceId: personal.id }) as { id: string };
    await assert.rejects(() => run("finance.space.assign_account", { accountId: created.id, spaceId: null }), /espacio/i);
    const category = await run("finance.category.create", { name: "Synthetic expense", kind: "expense" }) as { id: string };
    const budget = { month: "2026-12", categoryId: category.id, assignedMinor: 5000 };
    await assert.rejects(() => run("finance.budget.set", { ...budget, spaceId: null }), /espacio/i);
    const p = await run("finance.budget.set", { ...budget, spaceId: personal.id }) as { id: string };
    const b = await run("finance.budget.set", { ...budget, spaceId: business.id }) as { id: string };
    assert.notEqual(p.id, b.id);
    await assert.rejects(() => run("finance.budget.assign_space", { id: p.id, spaceId: null }), /espacio/i);
    await assert.rejects(() => run("finance.obligation.create", { title: "Synthetic", kind: "expense", expectedAmountMinor: 100, categoryId: category.id, nextDueDate: "2026-12-20" }), /espacio/i);
    await assert.rejects(() => run("finance.goal.create", { title: "Synthetic", targetMinor: 100, categoryId: category.id }), /espacio|cuenta/i);
    await run("finance.obligation.create", { title: "Synthetic", kind: "expense", expectedAmountMinor: 100, accountId: created.id, categoryId: category.id, nextDueDate: "2026-12-20", spaceId: personal.id });
  } finally { f.close(); }
});
