"use client";

import type { FinanceSpace } from "@/lib/app-types";

export function FinanceSpaceSelect({ spaces, value, onChange }: { spaces: FinanceSpace[]; value: string; onChange: (value: string) => void }) {
  return <label>Espacio financiero*<select required value={value} onChange={(event) => onChange(event.target.value)}><option value="">Selecciona un espacio</option>{spaces.filter((space) => space.active).map((space) => <option key={space.id} value={space.id}>{space.name}</option>)}</select></label>;
}
