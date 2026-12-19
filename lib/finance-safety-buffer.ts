type BufferAccount = { id: string; archived: boolean; type: string; safetyBufferMinor?: number | null };
type BufferSpace = { id: string; active: boolean; safetyBufferMinor: number | null; accountIds: string[] };

/** Explicit account and space reserves are additive. The old global reserve is a
 * single fallback only until an explicit reserve (including zero) is configured. */
export function calculateSafetyBuffer(input: {
  accounts: BufferAccount[]; spaces: BufferSpace[]; selectedSpaceId?: string | null; legacyMinor: number;
}): number {
  const accounts = input.accounts.filter(a => !a.archived && a.type !== "credit");
  const spaces = input.spaces.filter(s => s.active);
  const explicit = accounts.some(a => a.safetyBufferMinor != null) || spaces.some(s => s.safetyBufferMinor != null);
  if (!explicit) return input.selectedSpaceId ? 0 : input.legacyMinor;
  const selected = input.selectedSpaceId ? spaces.find(s => s.id === input.selectedSpaceId) : null;
  if (input.selectedSpaceId && !selected) return 0;
  const included = selected ? new Set(selected.accountIds) : null;
  return (selected ? selected.safetyBufferMinor || 0 : spaces.reduce((sum, s) => sum + (s.safetyBufferMinor || 0), 0))
    + accounts.reduce((sum, a) => sum + (!included || included.has(a.id) ? a.safetyBufferMinor || 0 : 0), 0);
}
