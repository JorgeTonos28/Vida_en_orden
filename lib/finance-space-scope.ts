/** Label the scope returned by the server alongside financial indicators. */
export function financeSpaceScopeLabel(finance: {
  selectedSpaceId: string | null;
  spaces: ReadonlyArray<{ id: string; name: string }>;
}): string {
  if (finance.selectedSpaceId === null) return "Todos los espacios";
  return finance.spaces.find((space) => space.id === finance.selectedSpaceId)?.name || "Espacio no disponible";
}
