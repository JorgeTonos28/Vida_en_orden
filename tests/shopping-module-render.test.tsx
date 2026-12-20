import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { compareAcquiredTotals, compareListAtStore, ShoppingModule } from "../components/shopping-module.tsx";
import { ShoppingProductManager } from "../components/shopping-product-manager.tsx";
import { ShoppingPriceHistory } from "../components/shopping-price-history.tsx";
import { ShoppingReceiptDetails, ShoppingReceiptHistory } from "../components/shopping-receipt-history.tsx";
import { pricePerComparableUnit } from "../lib/shopping-price-calculations.ts";
import { emptyData, emptyShopping, type AppData } from "../lib/app-types.ts";

test("Compras abre en el catálogo agrupado y mantiene las demás secciones ocultas",()=>{
  const data:AppData={
    ...emptyData,
    shopping:{
      ...emptyShopping,
      available:true,
      products:[
        {id:"rice",name:"Arroz",categoryId:"grains_legumes",active:1},
        {id:"milk",name:"Leche",categoryId:"dairy_eggs",active:1},
        {id:"unknown",name:"Producto ambiguo",categoryId:null,active:1},
      ],
    },
  };
  const html=renderToStaticMarkup(createElement(ShoppingModule,{data,act:async()=>null}));
  assert.match(html,/aria-label="Secciones de Compras"/);
  assert.match(html,/<button[^>]*aria-current="page"[^>]*>Armar lista<\/button>/);
  assert.match(html,/class="panel shoppingCatalogPanel"[^>]*>/);
  assert.match(html,/id="shopping-group-dairy_eggs"/);
  assert.match(html,/id="shopping-group-grains_legumes"/);
  assert.match(html,/id="shopping-group-__unclassified__"/);
  assert.match(html,/Producto ambiguo/);
  assert.match(html,/Agregar<\/button>/);
  assert.match(html,/class="shoppingWorkspace"[^>]*hidden=""/);
});

test("la lista activa distingue producto, variante y presentación; comprado no equivale a selección",()=>{
  const base:AppData={
    ...emptyData,
    shopping:{...emptyShopping,available:true,
      products:[{id:"product",name:"Producto de prueba",categoryId:"dairy_eggs",active:1}],
      brands:[{id:"brand",name:"Marca de prueba"}],
      variants:[{id:"variant-a",productId:"product",brandId:"brand",name:"Variante A"},{id:"variant-b",productId:"product",brandId:"brand",name:"Variante B"}],
      presentations:[{id:"presentation-a",variantId:"variant-a",name:"500 ml",contentQuantity:500,contentUnit:"ml",unitsPerPackage:1},{id:"presentation-b",variantId:"variant-a",name:"1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1},{id:"presentation-c",variantId:"variant-b",name:"500 ml",contentQuantity:500,contentUnit:"ml",unitsPerPackage:1}],
      lists:[{id:"list-a",name:"Lista A",status:"open"}],
      sessions:[{id:"session-a",listId:"list-a",status:"active",establishmentCode:"national"}],
      listItems:[{id:"line-a",listId:"list-a",productId:"product",variantId:"variant-a",presentationId:"presentation-a",requestedName:"Producto de prueba",plannedQuantity:1,status:"purchased"}],
    },
  };
  const bought=renderToStaticMarkup(createElement(ShoppingModule,{data:base,act:async()=>null}));
  assert.match(bought,/En esta lista · comprado/);
  assert.match(bought,/Planificar de nuevo/);
  assert.match(bought,/Agregar opción/);
  assert.equal([...bought.matchAll(/class="shoppingMembershipStatus"/g)].length,1,"solo la variante y presentación exactas de la lista activa muestran pertenencia");
  assert.match(bought,/class="shoppingCatalogProductMain"/);

  const switched:AppData={...base,shopping:{...base.shopping,
    lists:[{id:"list-b",name:"Lista B",status:"open"}],
    sessions:[{id:"session-b",listId:"list-b",status:"active",establishmentCode:"national"}],
    listItems:[{id:"line-b",listId:"list-b",productId:"product",variantId:"variant-a",presentationId:"presentation-b",requestedName:"Producto de prueba",plannedQuantity:1,status:"pending"}],
  }};
  const afterSwitchOrReload=renderToStaticMarkup(createElement(ShoppingModule,{data:switched,act:async()=>null}));
  assert.match(afterSwitchOrReload,/En esta lista/);
  assert.doesNotMatch(afterSwitchOrReload,/En esta lista · comprado/);
  assert.match(afterSwitchOrReload,/Agregar otra unidad/);

  const afterRemoval:AppData={...base,shopping:{...base.shopping,listItems:[]}};
  const catalogAfterRemoval=renderToStaticMarkup(createElement(ShoppingModule,{data:afterRemoval,act:async()=>null}));
  assert.doesNotMatch(catalogAfterRemoval,/class="shoppingMembershipStatus"/,"al recargar tras quitar el artículo se elimina la marca de pertenencia");
});

test("el catálogo conserva controles de escritorio y reorganiza tarjetas y opciones en móvil",()=>{
  const css=readFileSync(new URL("../app/globals.css",import.meta.url),"utf8");
  assert.match(css,/\.shoppingCatalogControls\{display:grid;grid-template-columns:repeat\(2,minmax\(150px,1fr\)\)/,"en escritorio los selectores mantienen su rejilla de dos columnas");
  assert.match(css,/\.shoppingCatalogProduct button\{[^}]*min-height:44px/,"los botones conservan un área táctil adecuada");
  assert.ok(css.includes(".shoppingCatalogControls{grid-template-columns:1fr;min-width:0;width:100%}"),"en móvil los controles pasan a una sola columna");
  assert.ok(css.includes(".shoppingCatalogOptions>div>div{align-items:flex-start;flex-direction:column}"),"las opciones comerciales se apilan en móvil");
  assert.ok(css.includes(".shoppingCatalogProductMain{align-items:stretch;flex-direction:column}"),"en pantallas estrechas el botón de producto queda debajo del texto");
});

test("estimaciones usan presentación, establecimiento y sucursal exactos y mantienen incompletos los desconocidos",()=>{
  const observations=[
    {id:"national",presentationId:"p1",establishmentCode:"national",branchId:"national-sde",status:"confirmed",currency:"DOP",shelfPriceMinor:2500,taxMinor:450,discountMinor:0,totalMinor:2950,validUntil:"2026-12-20",observedAt:"2026-12-01T12:00:00.000Z"},
    {id:"future",presentationId:"p1",establishmentCode:"national",branchId:"national-sde",status:"confirmed",currency:"DOP",shelfPriceMinor:99000,taxMinor:0,discountMinor:0,totalMinor:99000,validUntil:"2026-12-30",observedAt:"2026-12-11T12:00:00.000Z"},
    {id:"bravo",presentationId:"p1",establishmentCode:"bravo",branchId:null,status:"confirmed",currency:"DOP",shelfPriceMinor:2300,taxMinor:0,discountMinor:0,totalMinor:2300,validUntil:"2026-12-20",observedAt:"2026-12-02T12:00:00.000Z"},
    {id:"other-size",presentationId:"p2",establishmentCode:"national",branchId:"national-sde",status:"confirmed",currency:"DOP",shelfPriceMinor:1000,taxMinor:0,discountMinor:0,totalMinor:1000,validUntil:"2026-12-20",observedAt:"2026-12-02T12:00:00.000Z"},
  ];
  const planned=[{id:"line",presentationId:"p1",establishmentCode:"national",branchId:"national-sde",plannedQuantity:2}];
  const national=compareListAtStore(planned,observations,"national","2026-12-10");
  assert.equal(national.knownShelfSubtotal,5000);
  assert.equal(national.currentTotalMinor,5900);
  assert.equal(national.currentTotalLines,1);
  const unknownQuantity=compareListAtStore([{...planned[0],plannedQuantity:null}],observations,"national","2026-12-10");
  assert.equal(unknownQuantity.unknownQuantityLines,1);
  assert.equal(unknownQuantity.currentTotalLines,0,"una cantidad desconocida no se convierte en cero");
  assert.equal(pricePerComparableUnit(80000,2,"kg",3)?.amountMinor,13333);
  assert.equal(pricePerComparableUnit(1000,null,"g"),null);
  assert.equal(pricePerComparableUnit(1000,1,"other"),null);
});

test("la diferencia real compara solo cantidades adquiridas y no toma como adquiridos los renglones pendientes",()=>{
  const observations=[{id:"price",presentationId:"p1",establishmentCode:"national",branchId:null,status:"confirmed",currency:"DOP",shelfPriceMinor:2500,taxMinor:450,discountMinor:0,totalMinor:2950,validUntil:"2026-12-20",observedAt:"2026-12-01T12:00:00.000Z"}];
  const acquired=[{id:"bought",presentationId:"p1",establishmentCode:"national",branchId:null,plannedQuantity:5,purchasedQuantity:3}];
  const comparison=compareAcquiredTotals(acquired,observations,"national","2026-12-10",9000,true);
  assert.equal(comparison.estimate.currentTotalMinor,8850,"usa tres unidades adquiridas, no las cinco previstas");
  assert.equal(comparison.differenceMinor,150);
  const unknownQuantity=compareAcquiredTotals([{...acquired[0],purchasedQuantity:null}],observations,"national","2026-12-10",9000,true);
  assert.equal(unknownQuantity.differenceMinor,null,"sin cantidad adquirida no se inventa una diferencia");
});

test("el carrito no presenta un estimado como total real cuando falta el importe de factura",()=>{
  const data:AppData={...emptyData,shopping:{...emptyShopping,available:true,sessions:[{id:"active-session",status:"active",establishmentCode:"national"}],sessionItems:[{id:"purchased-line",sessionId:"active-session",status:"purchased",establishmentCode:"national",requestedName:"Leche",productSnapshot:"Leche",plannedQuantity:2,purchasedQuantity:2,shelfPriceMinor:1000,totalEstimateMinor:2000,actualTotalMinor:null,actualSubtotalMinor:null,actualTaxMinor:null,actualDiscountMinor:null}]}};
  const html=renderToStaticMarkup(createElement(ShoppingModule,{data,act:async()=>null}));
  assert.match(html,/class="shoppingLineValue"><span>Total real pendiente<\/span><b>Sin dato<\/b>/);
});

test("administración de productos e historial muestran el catálogo completo y todas las observaciones",()=>{
  const presentations=Array.from({length:27},(_,index)=>({id:`observation-${index}`,presentationId:"presentation-1",establishmentCode:index%2?"national":"bravo",branchId:null,observedAt:`2026-12-${String((index%9)+1).padStart(2,"0")}T12:00:00.000Z`,shelfPriceMinor:1000+index,currency:"DOP",source:index===0?"receipt":"user",status:"confirmed",validUntil:null}));
  const receipt={id:"receipt-1",invoiceId:"NCG-060126",establishmentCode:"national",occurredOn:"2026-12-06",subtotalMinor:379382,taxMinor:26918,totalMinor:406300,currency:"DOP",status:"pending"};
  const receiptLines=Array.from({length:38},(_,index)=>({id:`line-${index}`,receiptId:"receipt-1",lineNumber:index+1,sourceText:`LÍNEA ${index+1}`,quantity:1,unitPriceMinor:100,totalMinor:100,resolution:index<27?"confirmed":"pending",matchedProductId:index<27?"product-1":null,matchedVariantId:index<27?"variant-1":null,matchedPresentationId:index<27?"presentation-1":null}));
  const data:AppData={...emptyData,shopping:{...emptyShopping,available:true,products:[{id:"product-1",name:"Leche genérica",categoryId:"dairy_eggs",active:1}],brands:[{id:"brand-1",name:"Marca"}],variants:[{id:"variant-1",productId:"product-1",brandId:"brand-1",name:"Entera"}],presentations:[{id:"presentation-1",variantId:"variant-1",name:"1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1}],priceObservations:presentations,receipts:[receipt],receiptLines}};
  const noop=async()=>null;
  const manager=renderToStaticMarkup(createElement(ShoppingProductManager,{data,act:noop,onShowPrices:()=>{}}));
  assert.match(manager,/Catálogo de productos/);
  assert.match(manager,/Leche genérica/);
  assert.match(manager,/Crear producto/);
  const editManager=renderToStaticMarkup(createElement(ShoppingProductManager,{data,act:noop,onShowPrices:()=>{},initialProductId:"product-1"}));
  assert.match(editManager,/value="Leche genérica"/,"abrir el editor desde Detalles hidrata el producto correcto");
  const history=renderToStaticMarkup(createElement(ShoppingPriceHistory,{data,act:noop}));
  assert.match(history,/27 observaciones registradas/);
  assert.equal((history.match(/class="shoppingPriceHistoryRows"/g)||[]).length,1);
  assert.equal((history.match(/<article>/g)||[]).length,27,"el historial no se limita a 12 filas");
  const invoices=renderToStaticMarkup(createElement(ShoppingReceiptHistory,{data,act:noop,onDistributionProposal:()=>{}}));
  assert.match(invoices,/38 renglones/);
});

test("la factura permite revisar un gasto exacto aunque siga pendiente la conciliación por línea",()=>{
  const data:AppData={
    ...emptyData,
    finance:{...emptyData.finance,
      accounts:[{id:"account-1",name:"Cuenta sintética",type:"bank",bankName:"Banco sintético",currency:"DOP",openingBalanceMinor:0,openingBalanceDate:"2026-12-06",archived:false,balanceMinor:0,createdAt:"2026-12-06"}],
      transactions:[{id:"expense-1",type:"expense",accountId:"account-1",destinationAccountId:null,amountMinor:406300,transferMode:null,feeMinor:0,paymentMethod:"transfer",counterpartyBank:"",feeCategoryId:null,occurredOn:"2026-12-06",status:"confirmed",categoryId:null,taskId:null,projectId:null,description:"Synthetic registered expense",voidedAt:null,createdAt:"2026-12-06",obligationOccurrenceId:null,reservationConsumedMinor:0,reservationMonth:"",goalId:null,goalReservationConsumedMinor:0,conceptId:null,detail:"",conceptReviewStatus:"reviewed"}],
    },
    shopping:{...emptyShopping,available:true,receipts:[{id:"receipt-pending",establishmentCode:"national",occurredOn:"2026-12-06",currency:"DOP",totalMinor:406300,status:"pending"}],receiptLines:[{id:"line-pending",receiptId:"receipt-pending",lineNumber:1,sourceText:"Línea de cantidad desconocida",resolution:"confirmed",matchedProductId:"product-1",matchedVariantId:"variant-1",matchedPresentationId:"presentation-1"}]},
  };
  const html=renderToStaticMarkup(createElement(ShoppingReceiptDetails,{receipt:data.shopping.receipts[0],data,act:async()=>null}));
  assert.match(html,/La conciliación financiera es independiente/i);
  assert.match(html,/Cuenta sintética/);
  assert.match(html,/Synthetic registered expense/);
  assert.match(html,/Confirmar vínculo del gasto existente/);
  assert.match(html,/Línea de cantidad desconocida/);
  assert.match(html,/1 de 1 renglones vinculados/);
});
