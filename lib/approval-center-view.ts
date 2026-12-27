export const approvalSections = [["operations", "Propuestas R3"], ["authorization", "R1/R2"], ["schema", "Esquema"]] as const;

export function approvalTabIndexForKey(index: number, key: string) {
  if (key === "ArrowRight") return (index + 1) % approvalSections.length;
  if (key === "ArrowLeft") return (index + approvalSections.length - 1) % approvalSections.length;
  if (key === "Home") return 0;
  if (key === "End") return approvalSections.length - 1;
  return -1;
}

export function belongsToApprovalSection(risk: string, section: "R3" | "R1/R2") {
  return section === "R3" ? risk === "R3" : risk === "R1" || risk === "R2";
}

export function isPendingApproval(item: { current: boolean; state: string }) {
  return item.current && ["VALIDATED", "PENDING_APPROVAL", "APPROVED"].includes(item.state);
}
