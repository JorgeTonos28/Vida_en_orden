import assert from "node:assert/strict";
import test from "node:test";
import { comparePackageSavings, estimateShoppingLine, groupShoppingProducts, normalizeShoppingText, SHOPPING_CATEGORIES, suggestShoppingImport, toComparableQuantity } from "../lib/shopping-catalog.ts";

test("catálogo agrupado muestra cada producto una vez, ordena por nombre y conserva sin clasificar",()=>{
  const groups=groupShoppingProducts([
    {id:"milk",name:"Leche",categoryId:"dairy_eggs"},
    {id:"rice",name:"Arroz",categoryId:"grains_legumes"},
    {id:"unknown",name:"Artículo sin categoría",categoryId:null},
    {id:"milk",name:"Leche duplicada",categoryId:"dairy_eggs"},
    {id:"inactive",name:"Producto archivado",categoryId:"dairy_eggs",active:false},
  ],SHOPPING_CATEGORIES);
  assert.deepEqual(groups.map((group)=>group.id),["dairy_eggs","grains_legumes","__unclassified__"]);
  assert.deepEqual(groups.flatMap((group)=>group.products.map((product)=>product.id)),["milk","rice","unknown"]);
  assert.equal(groups.at(-1)?.name,"Sin clasificar");
});

test("normaliza acentos y convierte solo unidades compatibles",()=>{
  assert.equal(normalizeShoppingText("Ají morrón ROJO"),"aji morron rojo");
  assert.deepEqual(toComparableQuantity(1,"kg"),{value:1000,group:"mass"});
  assert.equal(toComparableQuantity(1,"l")?.group,"volume");
  assert.equal(toComparableQuantity(1,"kg")?.group===toComparableQuantity(1,"l")?.group,false);
  assert.equal(toComparableQuantity(1,"package"),null);
});

test("no convierte impuestos desconocidos en cero y respeta exenciones confirmadas",()=>{
  const unknown=estimateShoppingLine({quantity:1,shelfPriceMinor:1000,discountMinor:0,taxTreatment:"unknown",taxRateBps:null,taxMinor:null,taxConfirmed:false});
  assert.equal(unknown.taxMinor,null);assert.equal(unknown.totalMinor,null);assert.equal(unknown.complete,false);
  const exempt=estimateShoppingLine({quantity:2,shelfPriceMinor:1000,discountMinor:0,taxTreatment:"exempt",taxRateBps:null,taxMinor:null,taxConfirmed:true});
  assert.equal(exempt.taxMinor,0);assert.equal(exempt.totalMinor,2000);assert.equal(exempt.complete,true);
  const taxed=estimateShoppingLine({quantity:1,shelfPriceMinor:10000,discountMinor:0,taxTreatment:"exclusive",taxRateBps:1800,taxMinor:null,taxConfirmed:true});
  assert.equal(taxed.taxMinor,1800);assert.equal(taxed.totalMinor,11800);
});

test("compara empaques solo con evidencia de la misma opción, tienda, sucursal, fecha y descuentos",()=>{
  const base={productId:"synthetic-rice",variantId:"synthetic-brand",establishmentCode:"national",branchId:null,currency:"DOP",observedAt:"2026-12-01T12:00:00.000Z",contentQuantity:5,contentUnit:"oz"};
  const rows=[
    {...base,presentationId:"single",shelfPriceMinor:5000,discountMinor:0,unitsPerPackage:1},
    {...base,presentationId:"pack-five",shelfPriceMinor:20000,discountMinor:0,unitsPerPackage:5},
  ];
  const [comparison]=comparePackageSavings(rows) as Array<{savingsBeforeTaxMinor:number;percentVsIndividual:number;result:string}>;
  assert.equal(comparison.savingsBeforeTaxMinor,5000);assert.equal(comparison.percentVsIndividual,20);assert.equal(comparison.result,"savings");
  assert.equal(comparePackageSavings(rows.map((row)=>({...row,discountMinor:null}))).length,0);
  assert.equal(comparePackageSavings(rows.map((row)=>({...row,branchId:row.presentationId==="single"?"branch-a":"branch-b"}))).length,0);
  assert.equal(comparePackageSavings(rows.map((row)=>({...row,observedAt:row.presentationId==="single"?"2026-12-01T12:00:00.000Z":"2026-12-02T12:00:00.000Z"}))).length,0);
});

test("la importación propone Víveres como grupo y conserva referencias personales como preferencias",()=>{
  const group=suggestShoppingImport("Víveres");assert.equal(group.proposedName,"Víveres");assert.equal(group.groupChildren?.length,5);assert.ok(group.groupChildren?.some((child)=>child.name==="Plátano"&&child.suggestedVariants.includes("verde Fiat")));
  const personal=suggestShoppingImport("Desodorante Abel");assert.equal(personal.proposedName,"Desodorante");assert.deepEqual(personal.preferences,["Abel"]);assert.ok(!personal.aliases.includes("Abel"));
  const packageNote=suggestShoppingImport("Fósforos - Paquete de x cantidad");assert.equal(packageNote.proposedName,"Fósforos");assert.equal(packageNote.sourceNote,"Paquete de x cantidad");assert.ok(packageNote.aliases.includes("Fósforos - Paquete de x cantidad"),"conserva el texto original como alias y no crea una presentación desconocida");
  assert.equal(suggestShoppingImport("Ahuyama").proposedName,"Ahuyama");
});
