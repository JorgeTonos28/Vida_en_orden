import assert from "node:assert/strict";
import test from "node:test";
import { createMcpReadService } from "../lib/mcp/read-service.ts";
import { actionRegistry } from "../lib/mcp/plans/catalog.ts";
import { domainFixture, planAction as a, localReference as ref } from "./helpers/domain.ts";

const actor={userId:"synthetic-owner",email:"owner@example.test",fullName:"Synthetic owner"};
const syntheticDate="2026-12-01";

async function makeCatalog(f:ReturnType<typeof domainFixture>){
  const created=await f.run([
    a("milk-single","shopping.product.save",{name:"Producto lácteo",categoryId:"dairy_eggs",brandName:"Marca sintética",variantName:"Entera",presentationName:"Envase 1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1}),
    a("milk-pack","shopping.product.save",{name:"Producto lácteo",categoryId:"dairy_eggs",brandName:"Marca sintética",variantName:"Entera",presentationName:"Paquete de seis",contentQuantity:1,contentUnit:"l",unitsPerPackage:6}),
    a("deodorant-person-a","shopping.product.save",{name:"Desodorante",recipient:"Persona A"}),
    a("deodorant-person-b","shopping.product.save",{name:"Desodorante",recipient:"Persona B"}),
  ]);
  return Object.fromEntries(created.receipt.results.map((row)=>[row.actionId,row.entityId!])) as Record<string,string>;
}

test("compras persiste mediante propuestas aprobadas, normaliza catálogo y mantiene las compras owner-only",async()=>{
  const f=domainFixture();try{
    const draft=await f.engine.prepare([a("base","shopping.product.save",{name:"Producto Alfa"}),a("same","shopping.product.save",{name:"  Producto Alfa  "})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,0,"preparar una propuesta no altera catálogo productivo sintético");
    const challenge=await f.engine.requestApproval(draft.proposalId);await f.engine.approve(draft.proposalId,challenge.challenge,challenge.challenge);await f.engine.commit(draft.proposalId,draft.revision,draft.digest,"synthetic-idempotency-1");
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,1);
    const ids=await makeCatalog(f);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner' AND normalized='producto lacteo'").get()?.n,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_categories WHERE owner_id='synthetic-owner' AND id='dairy_eggs'").get()?.n,1,"la categoría elegida se registra una sola vez en el catálogo de Compras");
    await assert.rejects(()=>f.run([a("invalid-category","shopping.product.save",{name:"Producto sintético inválido",categoryId:"gastos_personales"})]),/categoría de Compras/i);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_presentations WHERE owner_id='synthetic-owner'").get()?.n,2);
    const variantA=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=? AND recipient='Persona A'").get(ids["deodorant-person-a"])?.id);
    const variantB=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=? AND recipient='Persona B'").get(ids["deodorant-person-b"])?.id);
    await f.run([a("person-a-tag","shopping.term.save",{term:"Persona A",kind:"preference",entityType:"variant",entityId:variantA}),a("person-b-tag","shopping.term.save",{term:"Persona B",kind:"preference",entityType:"variant",entityId:variantB})]);
    const reads=createMcpReadService(f.database,actor),found=await reads.searchShoppingCatalog({query:"Desodorante Persona A"}) as {candidates:Array<{recipient:string;variantId:string}>};
    assert.ok(found.candidates.some((row)=>row.recipient==="Persona A"&&row.variantId===variantA));assert.ok(!found.candidates.some((row)=>row.recipient==="Persona B"&&row.variantId===variantA));
    const categorized=await reads.searchShoppingCatalog({query:"Producto lácteo"}) as {candidates:Array<{categoryId:string|null;categoryName:string|null}>};assert.ok(categorized.candidates.some((row)=>row.categoryId==="dairy_eggs"&&row.categoryName==="Lácteos y huevos"));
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
    const main=await f.run([a("list","shopping.list.create",{name:"Lista sintética",isTemplate:true}),a("planned","shopping.list.item.add",{listId:ref("list"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Producto lácteo",quantity:2,unit:"package",establishmentCode:"national"}),a("duplicate","shopping.list.item.add",{listId:ref("list"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Producto lácteo",quantity:1,unit:"package",establishmentCode:"national"})]);
    const listId=main.receipt.results[0].entityId!,plannedId=main.receipt.results[1].entityId!;assert.equal(main.receipt.results[2].entityId,plannedId);assert.equal(f.sqlite.prepare("SELECT planned_quantity FROM shopping_list_items WHERE id=?").get(plannedId)?.planned_quantity,3);
    const session=(await f.run([a("cart","shopping.session.start",{establishmentCode:"national"}),a("item","shopping.session.item.add",{sessionId:ref("cart"),productId:milk,variantId:milkVariant,presentationId:single,requestedName:"Producto lácteo",quantity:2,unit:"package"}),a("free","shopping.session.item.add",{sessionId:ref("cart"),requestedName:"Artículo sintético fuera de catálogo",quantity:1,unit:"unit"})])).receipt;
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
    await f.run([a("substitute","shopping.session.item.update",{id:itemId,productId:null,variantId:null,presentationId:null,requestedName:"Producto lácteo",productSnapshot:"Leche de otra marca",brandSnapshot:"Marca alternativa",quantity:2,purchasedQuantity:1,status:"partial",actualSubtotalMinor:1050,actualTotalMinor:1050})]);
    const changed=f.sqlite.prepare("SELECT requested_name,product_snapshot,planned_quantity,purchased_quantity,status FROM shopping_session_items WHERE id=?").get(itemId);assert.equal(changed?.requested_name,"Producto lácteo");assert.equal(changed?.product_snapshot,"Leche de otra marca");assert.equal(changed?.planned_quantity,2);assert.equal(changed?.purchased_quantity,1);assert.equal(changed?.status,"partial");
    await f.run([a("finish","shopping.session.finish",{id:sessionId})]);assert.equal(f.sqlite.prepare("SELECT status FROM shopping_sessions WHERE id=?").get(sessionId)?.status,"completed");assert.equal(f.sqlite.prepare("SELECT status FROM shopping_list_items WHERE id=?").get(plannedId)?.status,"pending","carrito espontáneo no duplica ni altera la lista asociada");
    await f.run([a("cancel","shopping.session.cancel",{id:session.results[0].entityId!})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_finance_links").get()?.n,0);
    assert.equal(f.sqlite.prepare("SELECT name FROM shopping_lists WHERE id=?").get(listId)?.name,"Lista sintética");
  }finally{f.close();}
});

test("importación revisable desduplica sin inventar datos, conserva preferencias e impide reintentos conflictivos",async()=>{
  const f=domainFixture();try{
    const input=[{name:"Producto Alfa",sourceNames:["Producto Alfa","Producto Alfa variante"],aliases:["Producto Alfa variante"]},{name:"  producto alfa ",sourceNames:["producto alfa"],aliases:["Producto Alfa fresco"]},{name:"Desodorante",sourceNames:["Desodorante","Desodorante Persona A"],aliases:["Desodorante Persona A"],preferences:["Persona A"]},{name:"Producto Gamma",sourceNames:["Producto Gamma - Paquete de x cantidad"],aliases:["Producto Gamma - Paquete de x cantidad"],notes:"Paquete de x cantidad"}];
    const first=await f.run([a("import","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:input})]),result=first.receipt.results[0];
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,3);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_variants WHERE owner_id='synthetic-owner'").get()?.n,0);assert.equal(f.sqlite.prepare("SELECT notes FROM shopping_products WHERE normalized='producto gamma'").get()?.notes,"Paquete de x cantidad");assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_presentations WHERE owner_id='synthetic-owner'").get()?.n,0,"la nota no inventa una presentación vendible");
    const batch=f.sqlite.prepare("SELECT added_count,matched_count,duplicate_count FROM shopping_import_batches WHERE owner_id='synthetic-owner'").get() as Record<string,number>;assert.equal(batch.added_count,3);assert.equal(batch.matched_count,0);assert.equal(batch.duplicate_count,1);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_term_links l JOIN shopping_terms t ON t.id=l.term_id WHERE l.owner_id='synthetic-owner' AND t.kind='preference' AND l.entity_type='product'").get()?.n,1);
    assert.ok(Number(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_term_links l JOIN shopping_terms t ON t.id=l.term_id WHERE l.owner_id='synthetic-owner' AND t.kind='alias' AND t.term='Producto Alfa variante'").get()?.n??0)>=1,"los nombres originales alternativos se conservan como alias reutilizables");
    const repeated=await f.run([a("repeat","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:input})]);assert.equal(repeated.receipt.results[0].entityId,result.entityId);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_products WHERE owner_id='synthetic-owner'").get()?.n,3);
    await assert.rejects(()=>f.engine.prepare([a("conflict","shopping.import.commit",{sourceKey:"synthetic-list-v1",items:[{name:"Otro"}]})]),/contenido distinto/i);
    await assert.rejects(()=>f.engine.prepare([a("group","shopping.import.commit",{sourceKey:"synthetic-group",items:[{name:"Víveres"}]})]),/encabezado/i);
  }finally{f.close();}
});

test("factura abreviada conserva texto literal, deja ambigüedades pendientes, reconcilia impuestos agregados y vincula pagos existentes",async()=>{
  const f=domainFixture();try{
    const catalog=await makeCatalog(f),product=catalog["milk-single"],variant=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(product)?.id),presentation=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=? AND units_per_package=1").get(variant)?.id),second=(await f.run([a("other-product","shopping.product.save",{name:"Segundo producto lácteo",brandName:"Marca sintética",variantName:"Evaporada",presentationName:"Lata 1 L",contentQuantity:1,contentUnit:"l",unitsPerPackage:1})])).receipt.results[0].entityId!,secondVariant=String(f.sqlite.prepare("SELECT id FROM shopping_variants WHERE product_id=?").get(second)?.id),secondPresentation=String(f.sqlite.prepare("SELECT id FROM shopping_presentations WHERE variant_id=?").get(secondVariant)?.id);
    const reads=createMcpReadService(f.database,actor),candidates=await reads.findShoppingReceiptCandidates({lines:[{sourceText:"ITEM TEST A",quantity:1,subtotalMinor:2000,discountMinor:100},{sourceText:"ITEM TEST B",quantity:1,subtotalMinor:1000,discountMinor:0}],headerSubtotalMinor:3000,headerDiscountMinor:100,headerTaxMinor:540,headerTotalMinor:3440}) as {lines:Array<{sourceText:string;resolution:string;candidates:unknown[]}>;totals:{headerArithmeticDifferenceMinor:number;readyToPersist:boolean};imageStored:boolean};
    assert.equal(candidates.lines[0].sourceText,"ITEM TEST A");assert.equal(candidates.lines[0].resolution,"pending_confirmation");assert.ok(candidates.lines[0].candidates.length>=1);assert.equal(candidates.totals.headerArithmeticDifferenceMinor,0);assert.equal(candidates.totals.readyToPersist,false);assert.equal(candidates.imageStored,false);
    const prepared=await f.run([a("receipt","shopping.receipt.prepare",{fingerprint:"synthetic-receipt-fingerprint",fingerprintStrength:"strong",establishmentCode:"national",occurredOn:syntheticDate,currency:"DOP",subtotalMinor:3000,discountMinor:100,taxMinor:540,totalMinor:3440,paidTotalMinor:3440,sourceName:"synthetic fixture",lines:[{sourceText:"ITEM TEST A",quantity:1,subtotalMinor:2000,discountMinor:100},{sourceText:"ITEM TEST B",quantity:1,subtotalMinor:1000,discountMinor:0}]})]);
    const receiptId=prepared.receipt.results[0].entityId!,lineIds=f.sqlite.prepare("SELECT id FROM shopping_receipt_lines WHERE receipt_id=? ORDER BY line_number").all(receiptId) as Array<{id:string}>;
    const beforeAmbiguous=f.sqlite.prepare("SELECT resolution FROM shopping_receipt_lines WHERE id=?").get(lineIds[0].id)?.resolution;assert.equal(beforeAmbiguous,"pending");
    await f.run([a("resolve-one","shopping.receipt.line.resolve",{id:lineIds[0].id,productId:product,variantId:variant,presentationId:presentation}),a("resolve-two","shopping.receipt.line.resolve",{id:lineIds[1].id,productId:second,variantId:secondVariant,presentationId:secondPresentation})]);
    await f.run([a("reconcile","shopping.receipt.reconcile",{receiptId})]);const audit=f.sqlite.prepare("SELECT metadata FROM audit_log WHERE entity_type='shopping_receipt' AND entity_id=? AND action='reconciled'").get(receiptId) as {metadata:string};assert.equal(JSON.parse(audit.metadata).reconciliationBasis,"header_aggregate_tax");assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_sessions WHERE status='completed'").get()?.n,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_session_items WHERE observed_text IN ('ITEM TEST A','ITEM TEST B')").get()?.n,2);
    const repeat=await f.run([a("duplicate-receipt","shopping.receipt.prepare",{fingerprint:"synthetic-receipt-fingerprint",fingerprintStrength:"strong",totalMinor:3440,lines:[]})]);assert.equal(repeat.receipt.results[0].entityId,receiptId);assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM shopping_receipts").get()?.n,1);
    const finance=await f.run([a("account","finance.account.create",{name:"Synthetic checking",type:"bank",bankName:"Synthetic bank",openingBalanceMinor:100000,openingBalanceDate:syntheticDate}),a("category","finance.category.create",{name:"Synthetic groceries",kind:"expense"})]);const account=finance.receipt.results[0].entityId!,category=finance.receipt.results[1].entityId!;
    const paid=await f.run([a("pay-one","finance.transaction.create",{type:"expense",accountId:account,amountMinor:2000,occurredOn:syntheticDate,categoryId:category,description:"Synthetic first card payment"}),a("pay-two","finance.transaction.create",{type:"expense",accountId:account,amountMinor:1440,occurredOn:syntheticDate,categoryId:category,description:"Synthetic second card payment"})]);const txOne=paid.receipt.results[0].entityId!,txTwo=paid.receipt.results[1].entityId!;
    await f.run([a("link-one","shopping.receipt.link_transaction",{receiptId,transactionId:txOne,amountMinor:2000}),a("link-two","shopping.receipt.link_transaction",{receiptId,transactionId:txTwo,amountMinor:1440})]);
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM finance_transactions WHERE owner_id='synthetic-owner' AND type='expense'").get()?.n,2);assert.equal(f.sqlite.prepare("SELECT SUM(amount_minor) total FROM shopping_finance_links WHERE receipt_id=?").get(receiptId)?.total,3440);
    await assert.rejects(()=>f.engine.prepare([a("duplicate-link","shopping.receipt.link_transaction",{receiptId,transactionId:txOne,amountMinor:1})]));
    const view=await reads.getShoppingReconciliation({receipt_id:receiptId}) as {lines:Array<{sourceText:string}>;reconciliation:{aggregateTaxUnallocated:boolean;linkedPaidMinor:number;noMovementCreated:boolean;headerArithmeticDifferenceMinor:number}};assert.equal(view.lines[0].sourceText,"ITEM TEST A");assert.equal(view.reconciliation.aggregateTaxUnallocated,true);assert.equal(view.reconciliation.linkedPaidMinor,3440);assert.equal(view.reconciliation.noMovementCreated,true);assert.equal(view.reconciliation.headerArithmeticDifferenceMinor,0);
  }finally{f.close();}
});

test("catálogo MCP rechaza escritura directa fuera de propuestas y mantiene esquemas cerrados",()=>{
  const shopping=[...actionRegistry.values()].filter((definition)=>definition.kind.startsWith("shopping."));assert.ok(shopping.length>=20);
  for(const definition of shopping){assert.equal(definition.phase,4);assert.equal(definition.inputSchema?.additionalProperties,false);assert.equal(definition.schema.safeParse({userId:"other",confirmed:true,sql:"DELETE FROM shopping_products"}).success,false);}
  assert.equal(actionRegistry.has("shopping.raw.write"),false);assert.equal(actionRegistry.has("execute_sql"),false);
});
