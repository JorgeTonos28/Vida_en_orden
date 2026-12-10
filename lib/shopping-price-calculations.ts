import { toComparableQuantity } from "./shopping-catalog.ts";

export type UnitPriceResult={amountMinor:number;unitLabel:"kg"|"L"|"unidad"};

/** Calculates a displayed unit reference only when content and its physical unit are known. */
export function pricePerComparableUnit(shelfPriceMinor:number|null,contentQuantity:number|null,contentUnit:string|null,unitsPerPackage:number|null=1):UnitPriceResult|null{
  if(shelfPriceMinor===null||contentQuantity===null||!contentUnit)return null;
  const packageCount=unitsPerPackage??1;
  if(!Number.isFinite(packageCount)||packageCount<=0)return null;
  const quantity=toComparableQuantity(contentQuantity*packageCount,contentUnit);
  if(!quantity)return null;
  const divisor=quantity.group==="count"?quantity.value:quantity.value;
  if(divisor<=0)return null;
  return{amountMinor:Math.round(shelfPriceMinor*(quantity.group==="count"?1:1000)/divisor),unitLabel:quantity.group==="mass"?"kg":quantity.group==="volume"?"L":"unidad"};
}
