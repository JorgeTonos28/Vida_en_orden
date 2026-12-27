import { seedFinanceSpace } from "./helpers/finance-space.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { domainFixture, planAction as a, localReference as ref } from "./helpers/domain.ts";

const actor={userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"};
const syntheticDate="2026-12-01";

async function makeCatalog(f:ReturnType<typeof domainFixture>){
  const created=await f.run([
    a("milk-single","shopping.product.save",{name:"Leche entera",categoryId:"dairy_eggs",brandName:"Marca sintética",variantName:"Entera",presentationName:"Envase 1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1}),
    a("milk-pack","shopping.product.save",{name:"Leche entera",categoryId:"dairy_eggs",brandName:"Marca sintética",variantName:"Entera",presentationName:"Paquete de seis",contentQuantity:1,contentUnit:"l",unitsPerPackage:6}),
    a("deodorant-abel","shopping.product.save",{name:"Desodorante",recipient:"Abel"}),
    a("deodorant-anny","shopping.product.save",{name:"Desodorante",recipient:"Anny"}),
  ]);
  return Object.fromEntries(created.receipt.results.map((row)=>[row.actionId,row.entityId!])) as Record<string,string>;
}

test("compras persiste mediante propuestas aprobadas, normaliza catálogo y mantiene las compras owner-only",async()=>{
  const f=domainFixture();try{
    const draft=await f.engine.prepare([a("base","shopping.product.save",{name:"Queso"}),a("same","shopping.product.save",{name:"  Queso  "})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,0,"preparar una propuesta no altera catálogo productivo sintético");
    const challenge=await f.engine.requestApproval(draft.proposalId);await f.engine.approve(draft.proposalId,challenge.challenge,challenge.challenge);await f.engine.commit(draft.proposalId,draft.revision,draft.digest,"synthetic-idempotency-1");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,1);
    const ids=await makeCatalog(f);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner' AND normalized='leche entera'").get()?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_categories WHERE owner_id='synthetic-owner' AND id='dairy_eggs'").get()?.n,1,"la categoría elegida se registra una sola vez en el catálogo de Compras");
    await assert.rejects(()=>f.run([a("invalid-category","shopping.product.save",{name:"Producto sintético inválido",categoryId:"gastos_personales"})]),/categoría de Compras/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_presentations WHERE owner_id='synthetic-owner'").get()?.n,2);
    const abel=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=? AND recipient='Abel'").get(ids["deodorant-abel"])?.id);
    const anny=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=? AND recipient='Anny'").get(ids["deodorant-anny"])?.id);
    await f.run([a("abel-tag","shopping.term.save",{term:"Abel",kind:"preference",entityType:"variant",entityId:abel}),a("anny-tag","shopping.term.save",{term:"Anny",kind:"preference",entityType:"variant",entityId:anny})]);
    const reads=createMcpReadService(f.database,actor),found=await reads.searchShoppingCatalog({query:"Desodorante Abel"}) as {candidates:Array<{recipient:string;variantId:string}>};
    assert.ok(found.candidates.some((row)=>row.recipient==="Abel"&&row.variantId===abel));assert.ok(!found.candidates.some((row)=>row.recipient==="Anny"&&row.variantId===abel));
    const categorized=await reads.searchShoppingCatalog({query:"Leche"}) as {candidates:Array<{categoryId:string|null;categoryName:string|null}>};assert.ok(categorized.candidates.some((row)=>row.categoryId==="dairy_eggs"&&row.categoryName==="Lácteos y huevos"));
    const other=createMcpReadService(f.database,{...actor,userId:"another-owner"});assert.equal((await other.searchShoppingCatalog({query:"Desodorante"}) as {candidates:unknown[]}).candidates.length,0);
    assert.ok(Number(f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='trigger' AND name LIKE 'mcp_revision_shopping_%'").get()?.n??0)>=63);
  }finally{f.close();}
});

test("categorías de Compras se administran sin borrar relaciones y la clasificación exige elección explícita",async()=>{
  const f=domainFixture();try{
    const created=await f.run([
      a("category","shopping.category.save",{name:"Bebidas frías",active:true}),
      a("product","shopping.product.save",{name:"Bebida sintética"}),
      a("other-product","shopping.product.save",{name:"Otra bebida sintética"}),
    ]);
    const categoryId=created.receipt.results[0].entityId!,productId=created.receipt.results[1].entityId!,otherProductId=created.receipt.results[2].entityId!;
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_categories WHERE owner_id='synthetic-owner' AND id=?").get(categoryId)?.n,1);
    const savedWithCustomCategory=await f.run([a("custom-category-product","shopping.product.save",{name:"Producto con categoría personalizada",categoryId})]);
    assert.equal(f.sqlite.prepare("SELECT category_id FROM shopping_products WHERE owner_id='synthetic-owner' AND id=?").get(savedWithCustomCategory.receipt.results[0].entityId!)?.category_id,categoryId);
    await f.run([a("classify","shopping.product.categorize",{productId,categoryId})]);
    assert.equal(f.sqlite.prepare("SELECT category_id FROM shopping_products WHERE owner_id='synthetic-owner' AND id=?").get(productId)?.category_id,categoryId);
    await f.run([a("archive","shopping.category.save",{id:categoryId,name:"Bebidas frías",active:false})]);
    assert.equal(f.sqlite.prepare("SELECT active FROM shopping_categories WHERE owner_id='synthetic-owner' AND id=?").get(categoryId)?.active,0);
    assert.equal(f.sqlite.prepare("SELECT category_id FROM shopping_products WHERE owner_id='synthetic-owner' AND id=?").get(productId)?.category_id,categoryId,"archivar no reescribe productos ni borra su categoría histórica");
    await assert.rejects(()=>f.run([a("assign-archived","shopping.product.categorize",{productId:otherProductId,categoryId})]),/archivada/i);
    await f.run([a("reserved-category","shopping.category.save",{id:"fish_seafood",name:"Pescados y mariscos",active:true})]);
    await assert.rejects(()=>f.run([a("archive-reserved","shopping.category.save",{id:"fish_seafood",name:"Pescados y mariscos",active:false})]),/categoría reservada/i);
    await assert.rejects(()=>f.run([a("foreign-product","shopping.product.categorize",{productId:"not-owned",categoryId:null})]),/referencia no existe/i);
    await assert.rejects(()=>f.run([a("duplicate-category","shopping.category.save",{name:"BEBIDAS frias"})]),/ya existe una categoría/i);
    const definitions=[...actionRegistry.values()].filter((item)=>item.kind.startsWith("shopping.category")||item.kind==="shopping.product.categorize");
    assert.equal(definitions.length,2);for(const definition of definitions){assert.equal(definition.phase,4);assert.equal(definition.inputSchema?.additionalProperties,false);}
    const audit=Number(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id='synthetic-owner' AND entity_type IN ('shopping_category','shopping_product') AND action IN ('created','category_reviewed','archived')").get()?.n??0);assert.ok(audit>=3);
  }finally{f.close();}
});

test("lista, carrito espontáneo, ubicación por sucursal, cambio de tienda, estimación y sustitución conservan contexto e historial",async()=>{
  const f=domainFixture();try{
    const ids=await makeCatalog(f),milkVariant=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(ids["milk-single"])?.id),single=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=? AND units_per_package=1").get(milkVariant)?.id),milk=ids["milk-single"];
    const main=await f.run([a("list","shopping.list.create",{name:"Lista sintética",isTemplate:true}),a("planned","shopping.list.item.add",{listId:ref("list"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Leche entera",quantity:2,unit:"package",establishmentCode:"national"}),a("duplicate","shopping.list.item.add",{listId:ref("list"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Leche entera",quantity:1,unit:"package",establishmentCode:"national"})]);
    const listId=main.receipt.results[0].entityId!,plannedId=main.receipt.results[1].entityId!;assert.equal(main.receipt.results[2].entityId,plannedId);assert.equal(f.sqlite.prepare("SELECT planned_quantity FROM shopping_list_items WHERE id=?").get(plannedId)?.planned_quantity,3);
    const session=(await f.run([a("cart","shopping.session.start",{establishmentCode:"national"}),a("item","shopping.session.item.add",{sessionId:ref("cart"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Leche entera",quantity:2,unit:"package"}),a("free","shopping.session.item.add",{sessionId:ref("cart"),requestedName:"Artículo sintético fuera de catálogo",quantity:1,unit:"unit"})])).receipt;
    const sessionId=session.results[0].entityId!,itemId=session.results[1].entityId!,freeId=session.results[2].entityId!;assert.equal(f.sqlite.prepare("SELECT product_id FROM shopping_session_items WHERE id=?").get(freeId)?.product_id,null);
    await f.run([a("branch","shopping.branch.save",{establishmentCode:"national",name:"Sucursal sintética",confirmed:false}),a("aisle","shopping.aisle.save",{branchId:ref("branch"),name:"Zona sintética",orderIndex:1}),a("branch-cart","shopping.session.update",{id:sessionId,establishmentCode:"national",branchId:ref("branch")}),a("location","shopping.session.item.update",{id:itemId,branchId:ref("branch"),aisleId:ref("aisle"),shelfPriceMinor:1000,discountMinor:0,taxTreatment:"unknown",quantity:2})]);
    assert.equal(f.sqlite.prepare("SELECT total_estimate_minor FROM shopping_session_items WHERE id=?").get(itemId)?.total_estimate_minor,null,"el impuesto desconocido mantiene el total parcial");
    assert.ok(Number(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_price_observations WHERE owner_id='synthetic-owner' AND presentation_id=? AND establishment_code='national'").get(single)?.n??0)>=1);
    const rule=await f.run([a("exempt","shopping.tax_rule.save",{targetType:"presentation",targetId:single,treatment:"exempt",confirmed:true,effectiveFrom:syntheticDate,source:"Evidencia sintética"})]);assert.ok(rule.receipt.results[0].entityId);
    await f.run([a("other-store","shopping.establishment.save",{name:"Farmacia sintética",kind:"pharmacy"}),a("other-store-branch","shopping.branch.save",{establishmentCode:"farmacia sintetica",name:"Sucursal farmacia sintética",confirmed:false})]);
    assert.equal(f.sqlite.prepare("SELECT kind FROM shopping_establishments WHERE normalized='farmacia sintetica'").get()?.kind,"pharmacy");assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_branches WHERE establishment_code='farmacia sintetica'").get()?.n,1);await assert.rejects(()=>f.run([a("reserved-store","shopping.establishment.save",{name:"Nacional",kind:"supermarket"})]),/códigos estables/i);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_establishments WHERE normalized='nacional'").get()?.n,0,"el comercio integrado conserva su código reservado y no se duplica");
    await f.run([a("change-store","shopping.session.update",{id:sessionId,establishmentCode:"bravo",branchId:null})]);assert.equal(f.sqlite.prepare("SELECT shelf_price_minor FROM shopping_session_items WHERE id=?").get(itemId)?.shelf_price_minor,null,"cambiar de tienda elimina solo la estimación activa, no su observación histórica");
    await f.run([a("bravo-price","shopping.session.item.update",{id:itemId,establishmentCode:"bravo",branchId:null,shelfPriceMinor:1050,discountMinor:0,quantity:2})]);
    await f.run([a("apply-exempt-rule","shopping.session.item.update",{id:itemId,taxTreatment:"exempt",taxRateBps:null})]);
    await f.run([a("national-unlocated-price","shopping.price.observe",{presentationId:single,establishmentCode:"national",branchId:null,observedAt:syntheticDate,shelfPriceMinor:1000,currency:"DOP",source:"user",status:"confirmed"})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_price_observations WHERE presentation_id=? AND establishment_code='national'").get(single)?.n,2,"la observación de sucursal y el precio sin sucursal quedan independientes");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_price_observations WHERE presentation_id=? AND establishment_code='bravo'").get(single)?.n,2,"corregir el impuesto conserva la observación previa y registra el total actualizado");
    const reads=createMcpReadService(f.database,actor),history=await reads.getShoppingPriceHistory({presentation_id:single}) as {items:Array<{establishmentCode:string}>};assert.deepEqual(new Set(history.items.map((row)=>row.establishmentCode)),new Set(["national","bravo"]));
    const comparison=await reads.compareShoppingPrices({list_id:listId}) as {establishments:Array<{establishmentCode:string;knownSubtotalMinor:number;totalMinor:number|null;missingPriceLines:number;unknownTaxLines:number}>;lowestLineCombination:{complete:boolean}};
    const national=comparison.establishments.find((row)=>row.establishmentCode==="national")!,bravo=comparison.establishments.find((row)=>row.establishmentCode==="bravo")!;
    assert.equal(national.knownSubtotalMinor,3000);assert.equal(bravo.knownSubtotalMinor,3150,"una lista asignada a Nacional también se compara contra el precio no asociado a sucursal de Bravo");assert.equal(national.totalMinor,null,"un impuesto desconocido no produce un total final");assert.equal(national.unknownTaxLines,1);assert.equal(bravo.totalMinor,3150,"una exención confirmada permite calcular el total observado");assert.equal(comparison.lowestLineCombination.complete,false,"no hay combinación recomendada sin vigencia explícita");
    await f.run([a("substitute","shopping.session.item.update",{id:itemId,productId:null,variantId:null,presentationId:null,requestedName:"Leche entera",productSnapshot:"Leche de otra marca",brandSnapshot:"Marca alternativa",quantity:2,purchasedQuantity:1,status:"partial",actualSubtotalMinor:1050,actualTotalMinor:1050})]);
    const changed=f.sqlite.prepare("SELECT requested_name,product_snapshot,planned_quantity,purchased_quantity,status FROM shopping_session_items WHERE id=?").get(itemId);assert.equal(changed?.requested_name,"Leche entera");assert.equal(changed?.product_snapshot,"Leche de otra marca");assert.equal(changed?.planned_quantity,2);assert.equal(changed?.purchased_quantity,1);assert.equal(changed?.status,"partial");
    await f.run([a("finish","shopping.session.finish",{id:sessionId})]);assert.equal(f.sqlite.prepare("SELECT status FROM shopping_sessions WHERE id=?").get(sessionId)?.status,"completed");assert.equal(f.sqlite.prepare("SELECT status FROM shopping_list_items WHERE id=?").get(plannedId)?.status,"pending","carrito espontáneo no duplica ni altera la lista asociada");
    await f.run([a("cancel","shopping.session.cancel",{id:session.results[0].entityId!})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_finance_links").get()?.n,0);
    assert.equal(f.sqlite.prepare("SELECT name FROM shopping_lists WHERE id=?").get(listId)?.name,"Lista sintética");
  }finally{f.close();}
});

test("reconciliar factura no duplica precios observados en carrito con descuentos por varias unidades",async()=>{
  const f=domainFixture();try{
    const ids=await makeCatalog(f),productId=ids["milk-single"],variantId=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(productId)?.id),presentationId=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=? AND units_per_package=1").get(variantId)?.id);
    const started=await f.run([a("session","shopping.session.start",{establishmentCode:"national"}),a("item","shopping.session.item.add",{sessionId:ref("session"),productId,variantId,presentationId,requestedName:"Leche sintética",quantity:2,unit:"unidad"})]),sessionId=started.receipt.results[0].entityId!,itemId=started.receipt.results[1].entityId!;
    await f.run([a("actual-price","shopping.session.item.update",{id:itemId,quantity:2,purchasedQuantity:2,status:"purchased",shelfPriceMinor:1000,discountMinor:100,taxTreatment:"exempt",taxRateBps:null,taxConfirmed:true,taxSource:"Factura sintética",actualSubtotalMinor:2000,actualDiscountMinor:200,actualTaxMinor:0,actualTotalMinor:1800})]);
    const observed=f.sqlite.prepare("SELECT * FROM shopping_price_observations WHERE owner_id='synthetic-owner' AND presentation_id=? AND establishment_code='national' ORDER BY created_at DESC LIMIT 1").get(presentationId) as Record<string,unknown>;
    assert.equal(observed.discount_minor,100,"la observación por presentación convierte el descuento del renglón en descuento unitario");assert.equal(observed.total_minor,900);
    const occurredOn=String(observed.observed_at).slice(0,10),receipt=(await f.run([a("receipt","shopping.receipt.prepare",{sessionId,fingerprint:"synthetic-multipack-receipt",fingerprintStrength:"strong",establishmentCode:"national",occurredOn,currency:"DOP",subtotalMinor:2000,discountMinor:200,taxMinor:0,totalMinor:1800,paidTotalMinor:1800,sourceName:"Synthetic receipt",lines:[{sourceText:"LECHE 2 UNIDADES",quantity:2,unitPriceMinor:1000,subtotalMinor:2000,discountMinor:200,taxMinor:0,totalMinor:1800}]})])).receipt.results[0].entityId!,lineId=String(f.sqlite.prepare("SELECT id FROM shopping_receipt_lines WHERE receipt_id=?").get(receipt)?.id);
    await f.run([a("resolve","shopping.receipt.line.resolve",{id:lineId,productId,variantId,presentationId,sessionItemId:itemId}),a("reconcile","shopping.receipt.reconcile",{receiptId:receipt})]);
    const prices=f.sqlite.prepare("SELECT source,discount_minor,total_minor FROM shopping_price_observations WHERE owner_id='synthetic-owner' AND presentation_id=? AND establishment_code='national' AND substr(observed_at,1,10)=? AND shelf_price_minor=1000 AND tax_minor=0 AND status='confirmed'").all(presentationId,occurredOn) as Array<{source:string;discount_minor:number;total_minor:number}>;
    assert.equal(prices.length,1,"la observación de carrito se reutiliza al procesar la factura posterior");assert.deepEqual({...prices[0]},{source:"user",discount_minor:100,total_minor:900});
  }finally{f.close();}
});

test("importación revisable desduplica sin inventar datos, conserva preferencias e impide reintentos conflictivos",async()=>{
  const f=domainFixture();try{
    const input=[{name:"Queso",sourceNames:["Queso","Queso blanco"],aliases:["Queso blanco"]},{name:"  queso ",sourceNames:["queso"],aliases:["Queso fresco"]},{name:"Desodorante",sourceNames:["Desodorante","Desodorante Abel"],aliases:["Desodorante Abel"],preferences:["Abel"]},{name:"Fósforos",sourceNames:["Fósforos - Paquete de x cantidad"],aliases:["Fósforos - Paquete de x cantidad"],notes:"Paquete de x cantidad"}];
    const first=await f.run([a("import","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:input})]),result=first.receipt.results[0];
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,3);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_variants WHERE owner_id='synthetic-owner'").get()?.n,0);assert.equal(f.sqlite.prepare("SELECT notes FROM shopping_products WHERE normalized='fosforos'").get()?.notes,"Paquete de x cantidad");assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_presentations WHERE owner_id='synthetic-owner'").get()?.n,0,"la nota no inventa una presentación vendible");
    const batch=f.sqlite.prepare("SELECT added_count,matched_count,duplicate_count FROM shopping_import_batches WHERE owner_id='synthetic-owner'").get() as Record<string,number>;assert.equal(batch.added_count,3);assert.equal(batch.matched_count,0);assert.equal(batch.duplicate_count,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_term_links l JOIN shopping_terms t ON t.id=l.term_id WHERE l.owner_id='synthetic-owner' AND t.kind='preference' AND l.entity_type='product'").get()?.n,1);
    assert.ok(Number(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_term_links l JOIN shopping_terms t ON t.id=l.term_id WHERE l.owner_id='synthetic-owner' AND t.kind='alias' AND t.term='Queso blanco'").get()?.n??0)>=1,"los nombres originales alternativos se conservan como alias reutilizables");
    const repeated=await f.run([a("repeat","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:input})]);assert.equal(repeated.receipt.results[0].entityId,result.entityId);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,3);
    await assert.rejects(()=>f.engine.prepare([a("conflict","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:[{name:"Otro"}]})]),/contenido distinto/i);
    await assert.rejects(()=>f.engine.prepare([a("group","shopping.import.commit",{sourceKey:"synthetic-group",items:[{name:"Víveres"}]})]),/encabezado/i);
  }finally{f.close();}
});

test("factura abreviada conserva texto literal, deja ambigüedades pendientes, reconcilia impuestos agregados y vincula pagos existentes",async()=>{
  const f=domainFixture();try{
    const catalog=await makeCatalog(f),product=catalog["milk-single"],variant=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(product)?.id),presentation=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=? AND units_per_package=1").get(variant)?.id),second=(await f.run([a("other-product","shopping.product.save",{name:"Leche evaporada",brandName:"Marca sintética",variantName:"Evaporada",presentationName:"Lata 1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1})])).receipt.results[0].entityId!,secondVariant=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(second)?.id),secondPresentation=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=?").get(secondVariant)?.id);
    const reads=createMcpReadService(f.database,actor),candidates=await reads.findShoppingReceiptCandidates({lines:[{sourceText:"LECH ENT 1L",quantity:1,subtotalMinor:2000,discountMinor:100},{sourceText:"LECHE 1L",quantity:1,subtotalMinor:1000,discountMinor:0}],headerSubtotalMinor:3000,headerDiscountMinor:100,headerTaxMinor:540,headerTotalMinor:3440}) as {lines:Array<{sourceText:string;resolution:string;candidates:unknown[]}>;totals:{headerArithmeticDifferenceMinor:number;readyToPersist:boolean};imageStored:boolean};
    assert.equal(candidates.lines[0].sourceText,"LECH ENT 1L");assert.equal(candidates.lines[0].resolution,"pending_confirmation");assert.ok(candidates.lines[0].candidates.length>=1);assert.equal(candidates.totals.headerArithmeticDifferenceMinor,0);assert.equal(candidates.totals.readyToPersist,false);assert.equal(candidates.imageStored,false);
    const prepared=await f.run([a("receipt","shopping.receipt.prepare",{fingerprint:"synthetic-receipt-fingerprint",fingerprintStrength:"strong",establishmentCode:"national",occurredOn:syntheticDate,currency:"DOP",subtotalMinor:3000,discountMinor:100,taxMinor:540,totalMinor:3440,paidTotalMinor:3440,sourceName:"synthetic fixture",lines:[{sourceText:"LECH ENT 1L",quantity:1,subtotalMinor:2000,discountMinor:100},{sourceText:"LECHE 1L",quantity:1,subtotalMinor:1000,discountMinor:0}]})]);
    const receiptId=prepared.receipt.results[0].entityId!,lineIds=f.sqlite.prepare("SELECT id FROM shopping_receipt_lines WHERE receipt_id=? ORDER BY line_number").all(receiptId) as Array<{id:string}>;
    const beforeAmbiguous=f.sqlite.prepare("SELECT resolution FROM shopping_receipt_lines WHERE id=?").get(lineIds[0].id)?.resolution;assert.equal(beforeAmbiguous,"pending");
    await f.run([a("resolve-one","shopping.receipt.line.resolve",{id:lineIds[0].id,productId:product,variantId:variant,presentationId:presentation}),a("resolve-two","shopping.receipt.line.resolve",{id:lineIds[1].id,productId:second,variantId:secondVariant,presentationId:secondPresentation})]);
    await f.run([a("reconcile","shopping.receipt.reconcile",{receiptId})]);const audit=f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_type='shopping_receipt' AND entity_id=? AND action='reconciled'").get(receiptId) as {metadata:string};assert.equal(JSON.parse(audit.metadata).reconciliationBasis,"header_aggregate_tax");assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_sessions WHERE status='completed'").get()?.n,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_session_items WHERE observed_text IN ('LECH ENT 1L','LECHE 1L')").get()?.n,2);
    const repeat=await f.run([a("duplicate-receipt","shopping.receipt.prepare",{fingerprint:"synthetic-receipt-fingerprint",fingerprintStrength:"strong",totalMinor:3440,lines:[]})]);assert.equal(repeat.receipt.results[0].entityId,receiptId);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_receipts").get()?.n,1);
    const spaceId=seedFinanceSpace(f.sqlite,"synthetic-owner");
    const finance=await f.run([a("account","finance.account.create",{spaceId,name:"Synthetic checking",type:"bank",bankName:"Synthetic bank",openingBalanceMinor:100000,openingBalanceDate:syntheticDate}),a("category","finance.category.create",{name:"Synthetic groceries",kind:"expense"})]);const account=finance.receipt.results[0].entityId!,category=finance.receipt.results[1].entityId!;
    const paid=await f.run([a("pay-one","finance.transaction.create",{type:"expense",accountId:account,amountMinor:2000,occurredOn:syntheticDate,categoryId:category,description:"Synthetic first card payment"}),a("pay-two","finance.transaction.create",{type:"expense",accountId:account,amountMinor:1440,occurredOn:syntheticDate,categoryId:category,description:"Synthetic second card payment"})]);const txOne=paid.receipt.results[0].entityId!,txTwo=paid.receipt.results[1].entityId!;
    await f.run([a("link-one","shopping.receipt.link_transaction",{receiptId,transactionId:txOne,amountMinor:2000}),a("link-two","shopping.receipt.link_transaction",{receiptId,transactionId:txTwo,amountMinor:1440})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id='synthetic-owner' AND type='expense'").get()?.n,2);assert.equal(f.sqlite.prepare("SELECT SUM(amount_minor) total FROM shopping_finance_links WHERE receipt_id=?").get(receiptId)?.total,3440);
    await assert.rejects(()=>f.engine.prepare([a("duplicate-link","shopping.receipt.link_transaction",{receiptId,transactionId:txOne,amountMinor:1})]));
    const view=await reads.getShoppingReconciliation({receipt_id:receiptId}) as {lines:Array<{sourceText:string}>;distributionProposal:{eligible:boolean;reason:string;lines:unknown[];createsFinanceTransaction:boolean};reconciliation:{aggregateTaxUnallocated:boolean;linkedPaidMinor:number;noMovementCreated:boolean;headerArithmeticDifferenceMinor:number}};assert.equal(view.lines[0].sourceText,"LECH ENT 1L");assert.equal(view.reconciliation.aggregateTaxUnallocated,true);assert.equal(view.reconciliation.linkedPaidMinor,3440);assert.equal(view.reconciliation.noMovementCreated,true);assert.equal(view.reconciliation.headerArithmeticDifferenceMinor,0);assert.equal(view.distributionProposal.eligible,false);assert.match(view.distributionProposal.reason,/impuesto agregado/i);

    await f.run([a("price-before-receipt","shopping.price.observe",{presentationId:presentation,establishmentCode:"national",branchId:null,observedAt:syntheticDate,shelfPriceMinor:1200,currency:"DOP",taxMinor:0,discountMinor:0,totalMinor:1200,source:"user",status:"confirmed"})]);
    const verifiedReceipt=(await f.run([a("verified-receipt","shopping.receipt.prepare",{fingerprint:"synthetic-receipt-exact-lines",fingerprintStrength:"strong",occurredOn:syntheticDate,currency:"DOP",subtotalMinor:2000,discountMinor:0,taxMinor:0,totalMinor:2000,paidTotalMinor:2000,sourceName:"verified synthetic receipt",lines:[{sourceText:"Producto uno",quantity:1,unitPriceMinor:1200,subtotalMinor:1200,discountMinor:0,taxMinor:0,totalMinor:1200},{sourceText:"Producto dos",quantity:1,unitPriceMinor:800,subtotalMinor:800,discountMinor:0,taxMinor:0,totalMinor:800}]})])).receipt.results[0].entityId!;
    const verifiedLines=f.sqlite.prepare("SELECT id FROM shopping_receipt_lines WHERE receipt_id=? ORDER BY line_number").all(verifiedReceipt) as Array<{id:string}>;
    await f.run([a("resolve-verified-one","shopping.receipt.line.resolve",{id:verifiedLines[0].id,productId:product,variantId:variant,presentationId:presentation}),a("resolve-verified-two","shopping.receipt.line.resolve",{id:verifiedLines[1].id,productId:second,variantId:secondVariant,presentationId:secondPresentation}),a("reconcile-verified","shopping.receipt.reconcile",{receiptId:verifiedReceipt})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_price_observations WHERE owner_id='synthetic-owner' AND presentation_id=? AND establishment_code='national' AND substr(observed_at,1,10)=? AND shelf_price_minor=1200 AND tax_minor=0 AND discount_minor=0 AND total_minor=1200 AND status='confirmed'").get(presentation,syntheticDate)?.n,1,"reconciliar la factura reutiliza la observación manual idéntica en vez de duplicar el precio");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_price_observations WHERE owner_id='synthetic-owner' AND presentation_id=? AND establishment_code='national' AND substr(observed_at,1,10)=? AND source='receipt'").get(presentation,syntheticDate)?.n,0);
    const verifiedExpense=(await f.run([a("verified-expense","finance.transaction.create",{type:"expense",accountId:account,amountMinor:2000,occurredOn:syntheticDate,categoryId:category,description:"Verified synthetic shopping debit"})])).receipt.results[0].entityId!;
    await f.run([a("link-verified","shopping.receipt.link_transaction",{receiptId:verifiedReceipt,transactionId:verifiedExpense,amountMinor:2000})]);
    const candidate=await reads.getShoppingReconciliation({receipt_id:verifiedReceipt}) as {distributionProposal:{eligible:boolean;transactionId:string;bankAmountMinor:number;requiresManualFinancialClassification:boolean;shoppingCategoriesUsedAsBudgetCategories:boolean;createsFinanceTransaction:boolean;lines:Array<{amountMinor:number;categoryId:string|null;conceptId:string|null}>}};
    assert.equal(candidate.distributionProposal.eligible,true);assert.equal(candidate.distributionProposal.transactionId,verifiedExpense);assert.equal(candidate.distributionProposal.bankAmountMinor,2000);assert.equal(candidate.distributionProposal.requiresManualFinancialClassification,true);assert.equal(candidate.distributionProposal.shoppingCategoriesUsedAsBudgetCategories,false);assert.equal(candidate.distributionProposal.createsFinanceTransaction,false);assert.deepEqual(candidate.distributionProposal.lines.map((line)=>line.amountMinor),[1200,800]);assert.ok(candidate.distributionProposal.lines.every((line)=>line.categoryId===null&&line.conceptId===null));
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id='synthetic-owner' AND type='expense'").get()?.n,3,"a proposal does not create a second debit");
  }finally{f.close();}
});

test("la conciliación financiera puede hacerse por separado y exige la fecha exacta de la factura",async()=>{
  const f=domainFixture();try{
    const spaceId=seedFinanceSpace(f.sqlite,"synthetic-owner");
    const created=await f.run([a("account","finance.account.create",{spaceId,name:"Synthetic receipt account",type:"bank",bankName:"Synthetic bank",openingBalanceMinor:100000,openingBalanceDate:"2026-10-01"}),a("category","finance.category.create",{name:"Synthetic groceries",kind:"expense"})]);
    const account=created.receipt.results[0].entityId!,category=created.receipt.results[1].entityId!;
    const receiptResult=await f.run([a("receipt","shopping.receipt.prepare",{fingerprint:"synthetic-pending-receipt",fingerprintStrength:"strong",establishmentCode:"national",occurredOn:syntheticDate,currency:"DOP",subtotalMinor:2000,discountMinor:0,taxMinor:360,totalMinor:2360,paidTotalMinor:2360,sourceName:"synthetic pending receipt",lines:[{sourceText:"Línea con cantidad desconocida",quantity:null,subtotalMinor:2000,taxMinor:360,totalMinor:2360}]})]);
    const receiptId=receiptResult.receipt.results[0].entityId!;
    const exact=await f.run([a("exact-expense","finance.transaction.create",{type:"expense",accountId:account,amountMinor:2360,occurredOn:syntheticDate,categoryId:category,description:"Synthetic exact receipt expense"})]);
    const wrongDate=await f.run([a("wrong-date-expense","finance.transaction.create",{type:"expense",accountId:account,amountMinor:2360,occurredOn:"2026-11-30",categoryId:category,description:"Synthetic wrong-date expense"})]);
    const exactId=exact.receipt.results[0].entityId!,wrongDateId=wrongDate.receipt.results[0].entityId!;
    await f.run([a("link-pending-receipt","shopping.receipt.link_transaction",{receiptId,transactionId:exactId,amountMinor:2360})]);
    assert.equal(f.sqlite.prepare("SELECT status FROM shopping_receipts WHERE id=?").get(receiptId)?.status,"pending","el vínculo financiero no marca conciliados los productos o importes por línea");
    assert.equal(f.sqlite.prepare("SELECT transaction_id FROM shopping_finance_links WHERE receipt_id=?").get(receiptId)?.transaction_id,exactId);
    await assert.rejects(()=>f.run([a("link-wrong-date","shopping.receipt.link_transaction",{receiptId,transactionId:wrongDateId,amountMinor:2360})]),/fecha del gasto no coincide/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id='synthetic-owner' AND type='expense'").get()?.n,2,"vincular no crea un gasto adicional");
  }finally{f.close();}
});

test("catálogo MCP rechaza escritura directa fuera de propuestas y mantiene esquemas cerrados",()=>{
  const shopping=[...actionRegistry.values()].filter((definition)=>definition.kind.startsWith("shopping."));assert.ok(shopping.length>=20);
  for(const definition of shopping){assert.equal(definition.phase,4);assert.equal(definition.inputSchema?.additionalProperties,false);assert.equal(definition.schema.safeParse({userId:"other",confirmed:true,sql:"DELETE FROM shopping_products"}).success,false);}
  assert.equal(actionRegistry.has("shopping.raw.write"),false);assert.equal(actionRegistry.has("execute_sql"),false);
});

test("la adición rápida crea una sola lista, persiste varios artículos e ignora reintentos de la misma operación",async()=>{
  const f=domainFixture();try{
    const product=(await f.run([a("quick-product","shopping.product.save",{name:"Producto rápido sintético"})])).receipt.results[0].entityId!;
    const first={draftKey:"draft-one",requestKey:"request-one",listName:"Lista rápida sintética",productId:product,requestedName:"Producto rápido sintético",quantity:1,unit:"unidad"};
    const firstResult=await f.run([a("first","shopping.list.quick_add",first)]);
    const listId=firstResult.receipt.results[0].entityId!;
    await f.run([a("second","shopping.list.quick_add",{...first,requestKey:"request-two",productId:null,requestedName:"Segundo artículo sintético"})]);
    await f.run([a("third","shopping.list.quick_add",{...first,requestKey:"request-three",productId:null,requestedName:"Tercer artículo sintético"})]);
    await f.run([a("retry-first","shopping.list.quick_add",first)]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id='synthetic-owner'").get()?.n,1,"el primer artículo crea una lista y los siguientes reutilizan su ID estable");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_list_items WHERE owner_id='synthetic-owner' AND list_id=?").get(listId)?.n,3,"la reejecución idempotente no duplica renglones");
    assert.equal(f.sqlite.prepare("SELECT planned_quantity FROM shopping_list_items WHERE owner_id='synthetic-owner' AND list_id=? AND product_id=? AND status='pending'").get(listId,product)?.planned_quantity,1);
    const reads=createMcpReadService(f.database,actor),listed=await reads.listShoppingListsAndCarts({}) as {lists:Array<{id:string;items:Array<unknown>}>};
    assert.equal(listed.lists.find((row)=>row.id===listId)?.items.length,3,"la lectura MCP coincide con lo persistido");
  }finally{f.close();}
});

test("la creación rápida revierte lista y auditoría si falla la persistencia del primer artículo",async()=>{
  const f=domainFixture();try{
    f.sqlite.exec("CREATE TRIGGER synthetic_quick_add_failure BEFORE INSERT ON shopping_list_items BEGIN SELECT RAISE(ABORT,'injected quick add failure'); END;");
    await assert.rejects(()=>f.run([a("atomic-failure","shopping.list.quick_add",{draftKey:"draft-fails",requestKey:"request-fails",listName:"Lista que debe revertirse",requestedName:"Artículo sintético"})]),/no se confirmó|injected quick add failure/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id='synthetic-owner'").get()?.n,0,"la lista no queda huérfana cuando la inserción del primer artículo falla");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id='synthetic-owner' AND action='quick_added'").get()?.n,0,"la auditoría de la operación fallida también revierte");
  }finally{f.close();}
});

test("dos reintentos concurrentes con la misma clave no crean dos listas ni dos renglones",async()=>{
  const f=domainFixture();try{
    const input={draftKey:"draft-race",requestKey:"same-request",listName:"Lista concurrente sintética",requestedName:"Artículo concurrente sintético"};
    const outcomes=await Promise.allSettled([f.run([a("race-one","shopping.list.quick_add",input)]),f.run([a("race-two","shopping.list.quick_add",input)])]);
    assert.ok(outcomes.some((result)=>result.status==="fulfilled"),"al menos un commit concurrente completa la operación");
    await f.run([a("race-retry","shopping.list.quick_add",input)]);
    const left={...input,requestKey:"left",requestedName:"Artículo izquierdo sintético"},right={...input,requestKey:"right",requestedName:"Artículo derecho sintético"};
    await Promise.allSettled([f.run([a("race-left","shopping.list.quick_add",left)]),f.run([a("race-right","shopping.list.quick_add",right)])]);
    await f.run([a("race-left-retry","shopping.list.quick_add",left)]);
    await f.run([a("race-right-retry","shopping.list.quick_add",right)]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id='synthetic-owner'").get()?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_list_items WHERE owner_id='synthetic-owner'").get()?.n,3);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id='synthetic-owner' AND action='quick_added'").get()?.n,3);
  }finally{f.close();}
});

test("la eliminación de listas vacías es R3, atómica y bloquea plantillas, referencias ajenas y sesiones",async()=>{
  const f=domainFixture();try{
    const created=await f.run([a("empty-one","shopping.list.create",{name:"Lista vacía sintética uno"}),a("empty-two","shopping.list.create",{name:"Lista vacía sintética dos"}),a("template","shopping.list.create",{name:"Plantilla sintética",isTemplate:true}),a("protected","shopping.list.create",{name:"Lista con sesión sintética"}),a("with-item","shopping.list.create",{name:"Lista con artículo sintética"})]);
    const emptyOne=created.receipt.results[0].entityId!,emptyTwo=created.receipt.results[1].entityId!,template=created.receipt.results[2].entityId!,protectedList=created.receipt.results[3].entityId!,withItem=created.receipt.results[4].entityId!;
    await f.run([a("item","shopping.list.item.add",{listId:withItem,requestedName:"Artículo que debe conservarse"})]);
    f.sqlite.prepare("INSERT INTO shopping_lists(id,owner_id,name,status,is_template,planned_for,last_used_at,created_at,updated_at) VALUES('foreign-list','different-owner','Lista ajena','open',0,NULL,NULL,?,?)").run(syntheticDate,syntheticDate);
    const session=(await f.run([a("session","shopping.session.start",{listId:protectedList,establishmentCode:"national"})])).receipt.results[0].entityId!;
    const spaceId=seedFinanceSpace(f.sqlite,"synthetic-owner");
    const financial=(await f.run([a("account","finance.account.create",{spaceId,name:"Cuenta sintética de factura",type:"bank",bankName:"Banco sintético",openingBalanceMinor:100000,openingBalanceDate:syntheticDate}),a("category","finance.category.create",{name:"Gastos de Compras sintéticos",kind:"expense"})]));
    const account=financial.receipt.results[0].entityId!,category=financial.receipt.results[1].entityId!;
    const receipt=(await f.run([a("receipt","shopping.receipt.prepare",{sessionId:session,fingerprint:"synthetic-protected-list-receipt",fingerprintStrength:"strong",establishmentCode:"national",occurredOn:syntheticDate,currency:"DOP",subtotalMinor:10000,discountMinor:0,taxMinor:0,totalMinor:10000,paidTotalMinor:10000,sourceName:"Synthetic receipt",lines:[]})])).receipt.results[0].entityId!;
    const expense=(await f.run([a("expense","finance.transaction.create",{type:"expense",accountId:account,amountMinor:10000,occurredOn:syntheticDate,categoryId:category,description:"Synthetic existing shopping expense"})])).receipt.results[0].entityId!;
    await f.run([a("link","shopping.receipt.link_transaction",{receiptId:receipt,transactionId:expense,amountMinor:10000})]);
    await assert.rejects(()=>f.run([a("blocked-batch","shopping.list.delete_empty_batch",{ids:[emptyOne,protectedList]})]),/sesión de compra asociada/i,"el lote rechaza todo si una lista tiene relaciones");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE owner_id='synthetic-owner' AND id IN (?,?)").get(emptyOne,protectedList)?.n,2,"el lote no elimina ni siquiera la lista vacía cuando otra es insegura");
    await assert.rejects(()=>f.run([a("blocked-items","shopping.list.delete_empty_batch",{ids:[emptyOne,withItem]})]),/artículos o historial de artículos/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_list_items WHERE owner_id='synthetic-owner' AND list_id=?").get(withItem)?.n,1,"la lista y el artículo existente se preservan");
    await assert.rejects(()=>f.run([a("foreign-delete","shopping.list.delete_empty",{id:"foreign-list"})]),/Una referencia no existe o no está disponible/i);
    await assert.rejects(()=>f.run([a("template-delete","shopping.list.delete_empty",{id:template})]),/plantillas se conservan/i);
    const proposal=await f.engine.prepare([a("approved-batch","shopping.list.delete_empty_batch",{ids:[emptyOne,emptyTwo]})]);
    assert.equal(proposal.payload.risk,"R3","el servidor clasifica las eliminaciones como destructivas");
    await assert.rejects(()=>f.engine.commit(proposal.proposalId,proposal.revision,proposal.digest,"without-r3"),/Se requiere aprobación humana vigente|aprobación WebAuthn|approval|required|autorización/i);
    const challenge=await f.engine.requestApproval(proposal.proposalId);await f.engine.approve(proposal.proposalId,challenge.challenge,challenge.challenge);
    await f.engine.commit(proposal.proposalId,proposal.revision,proposal.digest,"approved-r3");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE id IN (?,?)").get(emptyOne,emptyTwo)?.n,0);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id='synthetic-owner' AND entity_type='shopping_list' AND action='deleted_empty'").get()?.n,2,"cada eliminación conserva trazabilidad append-only");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_sessions WHERE id=?").get(session)?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_receipts WHERE id=?").get(receipt)?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_finance_links WHERE receipt_id=? AND transaction_id=?").get(receipt,expense)?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE id=? AND owner_id='synthetic-owner'").get(expense)?.n,1,"la operación de listas no toca Finanzas");
    await assert.rejects(()=>f.run([a("stale-delete","shopping.list.delete_empty",{id:emptyOne})]),/Una referencia no existe o no está disponible/i);
  }finally{f.close();}
});

test("lotes de 24, 25 y 40 listas vacías se preparan y ejecutan sin expandir parámetros", async () => {
  const f = domainFixture();
  try {
    for (const count of [24, 25, 40]) {
      const ids = Array.from({ length: count }, (_, i) => `synthetic-batch-${count}-${i}`);
      const insert = f.sqlite.prepare("INSERT INTO shopping_lists(id,owner_id,name,status,is_template,created_at,updated_at) VALUES(?,'synthetic-owner',?,'open',0,?,?)");
      for (const id of ids) insert.run(id, id, syntheticDate, syntheticDate);
      const proposal = await f.engine.prepare([a(`batch-${count}`, "shopping.list.delete_empty_batch", { ids })]);
      assert.equal(proposal.payload.risk, "R3");
      const challenge = await f.engine.requestApproval(proposal.proposalId);
      await f.engine.approve(proposal.proposalId, challenge.challenge, challenge.challenge);
      await f.engine.commit(proposal.proposalId, proposal.revision, proposal.digest, `batch-${count}`);
      assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_lists WHERE id IN (SELECT value FROM json_each(?))").get(JSON.stringify(ids))?.n, 0);
      assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM audit_log WHERE owner_id='synthetic-owner' AND entity_type='shopping_list' AND action='deleted_empty' AND entity_id IN (SELECT value FROM json_each(?))").get(JSON.stringify(ids))?.n, count);
    }
  } finally { f.close(); }
});
