import type { ShoppingRecord } from "@/lib/app-types";

export const SHOPPING_CART_STATUSES = [
  { id: "pending", label: "Pendientes" },
  { id: "purchased", label: "Comprados" },
  { id: "unavailable", label: "Agotados" },
  { id: "partial", label: "Parciales" },
  { id: "omitted", label: "Omitidos" },
] as const;

export type ShoppingCartFilter = "all" | (typeof SHOPPING_CART_STATUSES)[number]["id"];

export type ShoppingCartAisleGroup = {
  id: string;
  label: string;
  items: ShoppingRecord[];
};

export type ShoppingCartStatusGroup = {
  id: (typeof SHOPPING_CART_STATUSES)[number]["id"];
  label: string;
  count: number;
  aisles: ShoppingCartAisleGroup[];
};

const value = (row: ShoppingRecord, key: string, fallback = "") => row[key] == null ? fallback : String(row[key]);
const statusOf = (row: ShoppingRecord) => SHOPPING_CART_STATUSES.some((status) => status.id === value(row, "status")) ? value(row, "status") : "pending";
const compareNames = (a: ShoppingRecord, b: ShoppingRecord) => value(a, "requestedName", value(a, "productSnapshot")).localeCompare(value(b, "requestedName", value(b, "productSnapshot")), "es-DO", { sensitivity: "base" });

export function buildShoppingCartView({
  items,
  aisles,
  branches,
  establishmentCode,
  branchId,
  filter = "all",
}: {
  items: ShoppingRecord[];
  aisles: ShoppingRecord[];
  branches: ShoppingRecord[];
  establishmentCode: string;
  branchId: string;
  filter?: ShoppingCartFilter;
}) {
  const branch = branches.find((row) => value(row, "id") === branchId && value(row, "establishmentCode") === establishmentCode);
  const configuredAisles = branch ? aisles
    .filter((aisle) => value(aisle, "branchId") === branchId && Number(aisle.active ?? 1) === 1)
    .sort((a, b) => {
      const aOrder = Number(a.orderIndex), bOrder = Number(b.orderIndex);
      const aHasOrder = a.orderIndex != null && a.orderIndex !== "" && Number.isFinite(aOrder);
      const bHasOrder = b.orderIndex != null && b.orderIndex !== "" && Number.isFinite(bOrder);
      if (aHasOrder && bHasOrder && aOrder !== bOrder) return aOrder - bOrder;
      if (aHasOrder !== bHasOrder) return aHasOrder ? -1 : 1;
      return value(a, "name").localeCompare(value(b, "name"), "es-DO", { sensitivity: "base" });
    }) : [];
  const aisleById = new Map(configuredAisles.map((aisle) => [value(aisle, "id"), aisle]));
  const counts = Object.fromEntries(SHOPPING_CART_STATUSES.map(({ id }) => [id, items.filter((item) => statusOf(item) === id).length])) as Record<(typeof SHOPPING_CART_STATUSES)[number]["id"], number>;
  const visibleStatuses = filter === "all" ? SHOPPING_CART_STATUSES.filter(({ id }) => id !== "omitted") : SHOPPING_CART_STATUSES.filter(({ id }) => id === filter);
  const groups: ShoppingCartStatusGroup[] = visibleStatuses.map(({ id, label }) => {
    const statusItems = items.filter((item) => statusOf(item) === id);
    const located = new Map<string, ShoppingRecord[]>();
    const unknown: ShoppingRecord[] = [];
    for (const item of statusItems) {
      const itemStore = value(item, "establishmentCode");
      const itemBranch = value(item, "branchId");
      const aisleId = value(item, "aisleId");
      const aisle = aisleById.get(aisleId);
      if (!aisle || (itemStore && itemStore !== establishmentCode) || (itemBranch && itemBranch !== branchId)) {
        unknown.push(item);
        continue;
      }
      const list = located.get(aisleId) ?? [];
      list.push(item);
      located.set(aisleId, list);
    }
    const aisleGroups = configuredAisles.flatMap((aisle) => {
      const aisleItems = located.get(value(aisle, "id"));
      return aisleItems?.length ? [{ id: value(aisle, "id"), label: value(aisle, "name"), items: aisleItems.sort(compareNames) }] : [];
    });
    if (unknown.length) aisleGroups.push({ id: "__unknown__", label: "Pasillo sin definir", items: unknown.sort(compareNames) });
    return { id, label, count: counts[id], aisles: aisleGroups };
  });
  return { counts, groups, visibleCount: filter === "all" ? items.length - counts.omitted : counts[filter] };
}
