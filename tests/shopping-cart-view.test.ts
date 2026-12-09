import assert from "node:assert/strict";
import test from "node:test";
import { buildShoppingCartView } from "../lib/shopping-cart-view.ts";

const branches = [{ id: "national-sde", establishmentCode: "national", name: "Nacional SDE" }];
const aisles = [
  { id: "produce", branchId: "national-sde", name: "Frutas y vegetales", orderIndex: 1, active: 1 },
  { id: "dairy", branchId: "national-sde", name: "Lácteos", orderIndex: 3, active: 1 },
  { id: "inactive", branchId: "national-sde", name: "Archivado", orderIndex: 0, active: 0 },
  { id: "other-branch", branchId: "bravo-sde", name: "Pasillo 1", orderIndex: 0, active: 1 },
];
const item = (id: string, status: string, aisleId = "", extra: Record<string, unknown> = {}) => ({ id, status, aisleId, requestedName: id, establishmentCode: "national", branchId: "national-sde", ...extra });

test("agrupa estados en orden fijo, oculta omitidos en Todos y expone contadores", () => {
  const result = buildShoppingCartView({
    items: [item("ya comprado", "purchased"), item("por comprar", "pending"), item("omitido", "omitted"), item("agotado", "unavailable"), item("parcial", "partial")],
    aisles, branches, establishmentCode: "national", branchId: "national-sde",
  });
  assert.deepEqual(result.groups.map((group) => group.id), ["pending", "purchased", "unavailable", "partial"]);
  assert.equal(result.visibleCount, 4);
  assert.equal(result.counts.omitted, 1);
  const omitted = buildShoppingCartView({ items: [item("omitido", "omitted")], aisles, branches, establishmentCode: "national", branchId: "national-sde", filter: "omitted" });
  assert.equal(omitted.visibleCount, 1);
  assert.equal(omitted.groups[0]?.aisles[0]?.items[0]?.id, "omitido");
});

test("ordena por pasillo y secuencia configurados y deja ubicaciones desconocidas al final", () => {
  const result = buildShoppingCartView({
    items: [item("Sin pasillo", "pending"), item("Yogur", "pending", "dairy"), item("Synthetic produce item", "pending", "produce"), item("Viejo", "pending", "inactive"), item("Otra tienda", "pending", "produce", { establishmentCode: "bravo" })],
    aisles, branches, establishmentCode: "national", branchId: "national-sde",
  });
  assert.deepEqual(result.groups[0]?.aisles.map((group) => group.label), ["Frutas y vegetales", "Lácteos", "Pasillo sin definir"]);
  assert.deepEqual(result.groups[0]?.aisles[2]?.items.map((row) => row.id), ["Otra tienda", "Sin pasillo", "Viejo"]);
});

test("no aplica pasillos si la sucursal pertenece a otro establecimiento", () => {
  const result = buildShoppingCartView({
    items: [item("leche", "pending", "dairy")], aisles, branches,
    establishmentCode: "bravo", branchId: "national-sde",
  });
  assert.equal(result.groups[0]?.aisles[0]?.label, "Pasillo sin definir");
});
