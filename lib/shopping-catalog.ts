export type ShoppingCategoryDefinition = { id:string; name:string; reserved?:boolean };
export type ShoppingCatalogProduct = { id:string; name:string; categoryId?:string|null; active?:boolean|number };
export type ShoppingCatalogGroup = { id:string; name:string; reserved:boolean; products:ShoppingCatalogProduct[] };
export const SHOPPING_CATEGORIES:readonly ShoppingCategoryDefinition[]=[
  {id:"fruit_citrus",name:"Frutas y cítricos"},
  {id:"fresh_vegetables",name:"Vegetales, hortalizas y hierbas frescas"},
  {id:"roots_tubers",name:"Víveres, raíces y tubérculos"},
  {id:"red_meat_cold_cuts",name:"Carnes rojas y embutidos"},
  {id:"poultry_white_meat",name:"Aves y carnes blancas"},
  {id:"fish_seafood",name:"Pescados y mariscos",reserved:true},
  {id:"dairy_eggs",name:"Lácteos y huevos"},
  {id:"grains_legumes",name:"Cereales, arroz, legumbres y granos"},
  {id:"pasta_bread_flour",name:"Pastas, panes y harinas"},
  {id:"canned_goods",name:"Conservas y enlatados"},
  {id:"oils_spreads",name:"Aceites, grasas y untables"},
  {id:"seasonings",name:"Condimentos, especias y sazonadores"},
  {id:"sauces_dressings",name:"Salsas y aderezos"},
  {id:"breakfast_baking",name:"Desayunos, repostería e ingredientes para hornear"},
  {id:"sweets_snacks",name:"Golosinas, dulces y snacks"},
  {id:"beverages_coffee",name:"Bebidas, café e infusiones"},
  {id:"baby_care",name:"Productos para bebés y cuidado infantil"},
  {id:"personal_care",name:"Higiene personal, cabello y cuidado femenino"},
  {id:"home_cleaning",name:"Limpieza del hogar, lavandería y lavado de platos"},
  {id:"pets",name:"Mascotas, alimentación y cuidado"},
  {id:"disposables_household",name:"Desechables, papelería y suministros domésticos"},
  {id:"hardware_batteries",name:"Ferretería, iluminación, pilas y herramientas"},
  {id:"gardening",name:"Jardinería y exteriores",reserved:true},
  {id:"medicine_first_aid",name:"Medicamentos y primeros auxilios",reserved:true},
  {id:"electronics",name:"Electrónica y accesorios",reserved:true},
  {id:"textiles_clothing",name:"Textiles y ropa",reserved:true},
  {id:"uncategorized",name:"Otros / sin clasificar"},
];

/** Groups each active base product exactly once. Unknown or missing categories stay visibly unclassified. */
export function groupShoppingProducts(products:readonly ShoppingCatalogProduct[],categories:readonly ShoppingCategoryDefinition[]):ShoppingCatalogGroup[]{
  const categoryById=new Map(categories.map((category)=>[category.id,category]));
  const grouped=new Map<string,ShoppingCatalogProduct[]>();
  const seen=new Set<string>();
  for(const product of products){
    if(product.active===false||product.active===0||seen.has(product.id))continue;
    seen.add(product.id);
    const categoryId=product.categoryId&&categoryById.has(product.categoryId)?product.categoryId:"__unclassified__";
    grouped.set(categoryId,[...(grouped.get(categoryId)??[]),product]);
  }
  const sortProducts=(rows:ShoppingCatalogProduct[])=>rows.sort((a,b)=>a.name.localeCompare(b.name,"es-DO",{sensitivity:"base"}));
  const result=categories.flatMap((category)=>{
    const rows=grouped.get(category.id);
    return rows?.length?[{id:category.id,name:category.name,reserved:category.reserved===true,products:sortProducts(rows)}]:[];
  });
  const unclassified=grouped.get("__unclassified__");
  if(unclassified?.length)result.push({id:"__unclassified__",name:"Sin clasificar",reserved:false,products:sortProducts(unclassified)});
  return result;
}

export const SHOPPING_ESTABLISHMENTS=Object.freeze([
  {id:"national",name:"Nacional",kind:"supermarket"},
  {id:"bravo",name:"Bravo",kind:"supermarket"},
] as const);
export const SHOPPING_ESTABLISHMENT_KINDS=["supermarket","pharmacy","hardware","clothing","pet_store","electronics","other"] as const;
export const SHOPPING_UNITS=["g","kg","oz","ml","l","fl_oz","unit","pair","package","other"] as const;
export const normalizeShoppingText=(value:unknown)=>String(value??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es-DO").replace(/[^a-z0-9]+/g," ").trim().replace(/\s+/g," ");

export function unitGroup(unit:string|null|undefined):"mass"|"volume"|"count"|null{
  if(!unit)return null;
  if(["g","kg","oz"].includes(unit))return "mass";
  if(["ml","l","fl_oz"].includes(unit))return "volume";
  if(["unit","pair"].includes(unit))return "count";
  return null;
}
export function toComparableQuantity(quantity:number,unit:string|null|undefined):{value:number;group:"mass"|"volume"|"count"}|null{
  const group=unitGroup(unit);if(!group||!Number.isFinite(quantity)||quantity<=0)return null;
  if(unit==="kg")return {value:quantity*1000,group};
  if(unit==="oz")return {value:quantity*28.349523125,group};
  if(unit==="l")return {value:quantity*1000,group};
  if(unit==="fl_oz")return {value:quantity*29.5735295625,group};
  if(unit==="pair")return {value:quantity*2,group};
  return {value:quantity,group};
}

export type PackagePriceObservation = {
  productId:string;productName?:string;variantId:string;brandName?:string|null;variantName?:string|null;
  presentationId:string;establishmentCode:string;branchId:string|null;branchName?:string|null;observedAt:string;currency:string;
  shelfPriceMinor:number|null;discountMinor:number|null;contentQuantity:number|null;contentUnit:string|null;unitsPerPackage:number|null;
};
export function comparePackageSavings(observations:PackagePriceObservation[]){
  const comparisons:Record<string,unknown>[]=[];
  for(const pack of observations.filter((row)=>Number(row.unitsPerPackage??1)>1))for(const single of observations){
    if(pack.productId!==single.productId||pack.variantId!==single.variantId||pack.presentationId===single.presentationId||pack.establishmentCode!==single.establishmentCode||pack.branchId!==single.branchId||pack.currency!==single.currency||pack.observedAt.slice(0,10)!==single.observedAt.slice(0,10)||Number(single.unitsPerPackage??1)!==1||pack.shelfPriceMinor===null||single.shelfPriceMinor===null||pack.discountMinor===null||single.discountMinor===null)continue;
    const count=Number(pack.unitsPerPackage),packContent=pack.contentQuantity===null?null:toComparableQuantity(pack.contentQuantity,pack.contentUnit),singleContent=single.contentQuantity===null?null:toComparableQuantity(single.contentQuantity,single.contentUnit);
    if(!Number.isInteger(count)||!packContent||!singleContent||packContent.group!==singleContent.group||Math.abs(packContent.value-singleContent.value)>Math.max(0.000001,singleContent.value*0.000001))continue;
    const singleNet=single.shelfPriceMinor-single.discountMinor,packNet=pack.shelfPriceMinor-pack.discountMinor,reference=singleNet*count;if(reference<=0)continue;
    const saving=reference-packNet;
    comparisons.push({productId:pack.productId,productName:pack.productName??null,brandName:pack.brandName??null,variantName:pack.variantName??null,establishmentCode:pack.establishmentCode,branchId:pack.branchId,branchName:pack.branchName??null,observedOn:pack.observedAt.slice(0,10),individualPresentationId:single.presentationId,packagePresentationId:pack.presentationId,individualUnitsCompared:count,individualShelfMinor:single.shelfPriceMinor,individualDiscountMinor:single.discountMinor,packageShelfMinor:pack.shelfPriceMinor,packageDiscountMinor:pack.discountMinor,referenceCostBeforeTaxMinor:reference,packageCostBeforeTaxMinor:packNet,savingsBeforeTaxMinor:saving,percentVsIndividual:Number((saving/reference*100).toFixed(2)),result:saving>0?"savings":saving<0?"package_overprice":"equal",basis:"same product, variant, establishment, branch, currency and date; known discounts; before tax",historical:true,currentPriceNotAsserted:true});
  }
  return comparisons;
}

export type ShoppingImportSuggestion={sourceName:string;proposedName:string;aliases:string[];preferences:string[];suggestedVariants:string[];sourceNote:string;groupChildren?:{name:string;suggestedVariants:string[]}[]};
const PRELIMINARY_VEGETABLE_GROUP:ShoppingImportSuggestion["groupChildren"]=[
  {name:"Plátano",suggestedVariants:["maduro","verde","verde Fiat"]},
  {name:"Papas",suggestedVariants:[]},
  {name:"Ahuyama",suggestedVariants:[]},
  {name:"Yautía",suggestedVariants:["coco","amarilla","morada"]},
  {name:"Guineitos",suggestedVariants:[]},
];
export function suggestShoppingImport(name:string):ShoppingImportSuggestion{
  const sourceName=name.trim(),group=sourceName.match(/^víveres\s*(?:[-–—].*)?$/iu);
  if(group)return{sourceName,proposedName:"Víveres",aliases:[],preferences:[],suggestedVariants:[],sourceNote:"Encabezado de grupo; revisar sus componentes antes de confirmar.",groupChildren:PRELIMINARY_VEGETABLE_GROUP};
  const deodorant=sourceName.match(/^desodorante\s+(.+)$/iu);
  if(deodorant){const preference=deodorant[1].trim();return{sourceName,proposedName:"Desodorante",aliases:[sourceName],preferences:preference?[preference]:[],suggestedVariants:[],sourceNote:"La referencia final se interpreta como preferencia personal; no como marca."};}
  const stripped=sourceName.split(/\s+[-–—]\s+/u,2),namePart=stripped[0].trim(),sourceNote=stripped[1]?.trim()??"";
  const variantMatch=namePart.match(/^(.+?)\s*\(([^()]*)\)$/u);
  const proposedName=(variantMatch?.[1]??namePart).trim()||sourceName;
  const suggestedVariants=variantMatch?variantMatch[2].split(/,|\s+o\s+/iu).map((item)=>item.trim()).filter(Boolean):[];
  const aliases=normalizeShoppingText(sourceName)===normalizeShoppingText(proposedName)?[]:[sourceName];
  return{sourceName,proposedName,aliases,preferences:[],suggestedVariants,sourceNote};
}

export type EstimateInput={quantity:number|null; shelfPriceMinor:number|null; discountMinor:number|null; taxTreatment:string|null; taxRateBps:number|null; taxMinor:number|null; taxConfirmed:boolean};
export function estimateShoppingLine(input:EstimateInput){
  const quantity=input.quantity;
  if(input.shelfPriceMinor===null||quantity===null||!Number.isFinite(quantity)||quantity<=0)return {subtotalMinor:null,discountMinor:null,taxMinor:null,totalMinor:null,priceKnown:false,taxKnown:false,discountKnown:input.discountMinor!==null,complete:false};
  const subtotalMinor=Math.round(input.shelfPriceMinor*quantity);
  const discountMinor=input.discountMinor===null?null:Math.min(subtotalMinor,Math.round(input.discountMinor*quantity));
  const taxableBase=subtotalMinor-(discountMinor??0);
  let taxMinor:number|null=null,totalMinor:number|null=null;
  if(input.taxMinor!==null){taxMinor=Math.round(input.taxMinor*quantity);totalMinor=taxableBase+taxMinor;}
  else if(input.taxTreatment==="exempt"&&input.taxConfirmed){taxMinor=0;totalMinor=taxableBase;}
  else if(input.taxRateBps!==null&&input.taxConfirmed&&input.taxTreatment==="exclusive") { taxMinor=Math.round(taxableBase*input.taxRateBps/10_000);totalMinor=taxableBase+taxMinor; }
  else if(input.taxRateBps!==null&&input.taxConfirmed&&input.taxTreatment==="included") { taxMinor=Math.round(taxableBase*input.taxRateBps/(10_000+input.taxRateBps));totalMinor=taxableBase; }
  if(discountMinor===null)totalMinor=null;
  return {subtotalMinor,discountMinor,taxMinor,totalMinor,priceKnown:true,taxKnown:taxMinor!==null,discountKnown:discountMinor!==null,complete:taxMinor!==null&&discountMinor!==null};
}

export function fuzzyShoppingScore(query:string,candidate:string):number{
  const q=normalizeShoppingText(query),c=normalizeShoppingText(candidate);if(!q||!c)return 0;if(q===c)return 1;
  if(c.startsWith(q)||q.startsWith(c))return 0.86;
  if(c.includes(q)||q.includes(c))return 0.78;
  const queryTokens=[...new Set(q.split(" "))],candidateTokens=[...new Set(c.split(" "))];
  const tokenScore=(token:string)=>{
    let best=0;
    for(const candidateToken of candidateTokens){
      if(token===candidateToken)return 1;
      const shorter=token.length<=candidateToken.length?token:candidateToken,longer=token.length>candidateToken.length?token:candidateToken;
      if(shorter.length>=3&&longer.startsWith(shorter))best=Math.max(best,.84);
      else if(shorter.length>=4){let common=0;while(common<shorter.length&&shorter[common]===longer[common])common++;if(common>=4)best=Math.max(best,.72*common/Math.max(token.length,candidateToken.length));}
    }
    const measure=token.match(/^(\d+(?:\.\d+)?)([a-z]+)$/);
    if(measure&&candidateTokens.includes(measure[1])&&candidateTokens.includes(measure[2]))best=Math.max(best,.9);
    return best;
  };
  const scores=queryTokens.map(tokenScore),queryCoverage=scores.reduce((sum,value)=>sum+value,0)/queryTokens.length;
  if(queryTokens.length===1)return queryCoverage;
  const exactOverlap=queryTokens.filter(token=>candidateTokens.includes(token)).length/Math.max(queryTokens.length,candidateTokens.length);
  return Math.max(queryCoverage*.82+exactOverlap*.18,exactOverlap);
}
