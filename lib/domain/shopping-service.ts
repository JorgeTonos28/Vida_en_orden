import { domainDatabase, domainNow, isProposalDomainExecution, type DomainDatabase } from "./context.ts";
import { DomainReferenceError, DomainValidationError } from "./errors.ts";
import { fuzzyShoppingScore, normalizeShoppingText, estimateShoppingLine, SHOPPING_CATEGORIES } from "../shopping-catalog.ts";
import { isShoppingSchemaReady, SHOPPING_TABLES } from "../shopping-schema.ts";

type Row = Record<string, unknown>;
const db = domainDatabase;
const uid = () => crypto.randomUUID();
const stamp = domainNow;
async function stableShoppingId(namespace: string, ...parts: string[]) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([namespace, ...parts])));
  const hex = [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${namespace}_${hex}`;
}
const str = (value: unknown, label: string, max = 300, required = false) => {
  const result = String(value ?? "").trim();
  if (required && !result) throw new DomainValidationError("required", `${label} es obligatorio.`);
  if (result.length > max) throw new DomainValidationError("invalid_input", `${label} excede el límite permitido.`);
  return result;
};
const nullableText = (value: unknown, label: string, max = 120) => {
  if (value === null || value === undefined || value === "") return null;
  return str(value, label, max);
};
const shoppingDate = (value: unknown, label: string) => {
  const result = nullableText(value, label, 10);
  if (result === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(result) || Number.isNaN(Date.parse(`${result}T12:00:00Z`)) || new Date(`${result}T12:00:00Z`).toISOString().slice(0, 10) !== result) throw new DomainValidationError("invalid_date", `${label} debe ser una fecha válida.`);
  return result;
};
const nullableNumber = (value: unknown, label: string, max = 1_000_000_000_000) => {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > max) throw new DomainValidationError("invalid_input", `${label} debe ser un número no negativo.`);
  return n;
};
const oneOf = (value: unknown, allowed: readonly string[], label: string) => {
  const v = String(value ?? "");
  if (!allowed.includes(v)) throw new DomainValidationError("invalid_input", `${label} no es válido.`);
  return v;
};
async function mustOwn(table: string, id: string, ownerId: string) {
  const row = await db().prepare(`SELECT id FROM ${table} WHERE id=? AND owner_id=?`).bind(id, ownerId).first<Row>();
  if (!row) throw new DomainReferenceError("Una referencia no existe en el catálogo privado.");
}
async function validateSelection(database: DomainDatabase, ownerId: string, productId: string | null, variantId: string | null, presentationId: string | null) {
  let resolvedProductId = productId;
  if (variantId) {
    const variant = await database.prepare("SELECT product_id FROM shopping_variants WHERE id=? AND owner_id=?").bind(variantId, ownerId).first<Row>();
    if (!variant || (resolvedProductId && String(variant.product_id) !== resolvedProductId)) throw new DomainReferenceError("La variante no corresponde al producto seleccionado.");
    resolvedProductId ??= String(variant.product_id);
  }
  if (presentationId) {
    const presentation = await database.prepare("SELECT variant_id FROM shopping_presentations WHERE id=? AND owner_id=?").bind(presentationId, ownerId).first<Row>();
    if (!presentation || (variantId && String(presentation.variant_id) !== variantId)) throw new DomainReferenceError("La presentación no corresponde a la variante seleccionada.");
    const parentVariantId = String(presentation.variant_id);
    const variant = await database.prepare("SELECT product_id FROM shopping_variants WHERE id=? AND owner_id=?").bind(parentVariantId, ownerId).first<Row>();
    if (!variant || (resolvedProductId && String(variant.product_id) !== resolvedProductId)) throw new DomainReferenceError("La presentación no corresponde al producto seleccionado.");
    resolvedProductId ??= String(variant.product_id);
  }
  if (resolvedProductId) await mustOwn("shopping_products", resolvedProductId, ownerId);
  return resolvedProductId;
}
async function validateBranch(database: DomainDatabase, ownerId: string, establishmentCode: string | null, branchId: string | null) {
  if (!branchId) return;
  if (!establishmentCode) throw new DomainValidationError("branch_establishment_mismatch","Selecciona el establecimiento para identificar una sucursal.");
  const branch = await database.prepare("SELECT establishment_code FROM shopping_branches WHERE id=? AND owner_id=? AND active=1").bind(branchId, ownerId).first<Row>();
  if (!branch || (establishmentCode && String(branch.establishment_code) !== establishmentCode)) throw new DomainReferenceError("La sucursal no existe para el establecimiento indicado.");
}
async function effectiveTaxRule(database: DomainDatabase, ownerId: string, ids: { productId: string | null; variantId: string | null; presentationId: string | null }, date: string) {
  const targets=[ids.presentationId?{type:"presentation",id:ids.presentationId,rank:1}:null,ids.variantId?{type:"variant",id:ids.variantId,rank:2}:null,ids.productId?{type:"product",id:ids.productId,rank:3}:null].filter((x):x is {type:string;id:string;rank:number}=>x!==null);
  for(const target of targets){const row=await database.prepare("SELECT treatment,rate_bps,source,confirmed,effective_from,effective_to FROM shopping_tax_rules WHERE owner_id=? AND target_type=? AND target_id=? AND effective_from<=? AND (effective_to IS NULL OR effective_to>=?) ORDER BY effective_from DESC,created_at DESC LIMIT 1").bind(ownerId,target.type,target.id,date,date).first<Row>();if(row)return row;}
  return null;
}
async function audit(ownerId: string, entityType: string, entityId: string, action: string, metadata: unknown, at: string) {
  return db().prepare("INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES (?,?,?,?,?,?,?)")
    .bind(uid(), ownerId, entityType, entityId, action, JSON.stringify(metadata), at);
}
const asList = (value: unknown): Row[] => Array.isArray(value) ? value.filter((r): r is Row => !!r && typeof r === "object" && !Array.isArray(r)) : [];
const money = (value: unknown, label: string) => value == null || value === "" ? null : Math.round(nullableNumber(value, label)!);

export async function shoppingStateFor(ownerId: string) {
  const database = db();
  const empty = Object.fromEntries(SHOPPING_TABLES.map(table => [table.replace("shopping_", "").replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), []]));
  if (!(await isShoppingSchemaReady(database))) return { available: false, ...empty };
  const tables = SHOPPING_TABLES;
  const rows = await database.batch(tables.map((table) => database.prepare(`SELECT * FROM ${table} WHERE owner_id=? ORDER BY created_at DESC LIMIT 5000`).bind(ownerId)));
  const camel = (row: Row) => Object.fromEntries(Object.entries(row).map(([key, value]) => [key.replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase()), value]));
  const result: Record<string, unknown> = {};
  for (let i = 0; i < tables.length; i++) {
    const key = tables[i].replace("shopping_", "").replace(/_([a-z])/g, (_m, c: string) => c.toUpperCase());
    result[key] = (rows[i].results ?? []).map((row) => camel(row as Row));
  }
  return { available: true, ...result };
}

export async function shoppingAction(ownerId: string, body: Record<string, unknown>) {
  const database = db(), action = String(body.action || ""), at = stamp();
  if (!isProposalDomainExecution() && !(await isShoppingSchemaReady(database))) throw new DomainValidationError("shopping_schema_not_ready", "Compras aún no está disponible en esta instalación.");
  const insert = (table: string, fields: Record<string, unknown>) => {
    const entries = Object.entries(fields);
    return database.prepare(`INSERT INTO ${table} (${entries.map(([k]) => k).join(",")}) VALUES (${entries.map(() => "?").join(",")})`).bind(...entries.map(([,v]) => v));
  };
  const product = (id: string) => mustOwn("shopping_products", id, ownerId);
  const list = (id: string) => mustOwn("shopping_lists", id, ownerId);
  const session = (id: string) => mustOwn("shopping_sessions", id, ownerId);

  if (action === "shopping.category.save") {
    const requestedId=nullableText(body.id,"Categoría",160),name=str(body.name,"Nombre de categoría",120,true),normalized=normalizeShoppingText(name);
    if(!normalized)throw new DomainValidationError("invalid_shopping_category","El nombre de categoría debe contener letras o números.");
    const byId=requestedId?await database.prepare("SELECT id FROM shopping_categories WHERE owner_id=? AND id=?").bind(ownerId,requestedId).first<Row>():null;
    const byName=await database.prepare("SELECT id FROM shopping_categories WHERE owner_id=? AND normalized=?").bind(ownerId,normalized).first<Row>();
    if(byName&&(!requestedId||String(byName.id)!==requestedId))throw new DomainValidationError("duplicate_shopping_category","Ya existe una categoría de Compras con ese nombre normalizado.");
    const definition=requestedId?SHOPPING_CATEGORIES.find((item)=>item.id===requestedId):undefined;
    const builtInName=SHOPPING_CATEGORIES.find((item)=>normalizeShoppingText(item.name)===normalized);
    if(builtInName&&builtInName.id!==requestedId)throw new DomainValidationError("duplicate_shopping_category","Ese nombre ya pertenece a una categoría predefinida de Compras.");
    if(requestedId&&!byId&&!definition)throw new DomainReferenceError("La categoría seleccionada no existe en el catálogo privado.");
    const id=byId?String(byId.id):requestedId??uid(),active=body.active===false?0:1;
    if(definition?.reserved&&active===0)throw new DomainValidationError("reserved_shopping_category","No se puede archivar una categoría reservada.");
    const statement=byId
      ?database.prepare("UPDATE shopping_categories SET name=?,normalized=?,active=?,updated_at=? WHERE owner_id=? AND id=?").bind(name,normalized,active,at,ownerId,id)
      :insert("shopping_categories",{id,owner_id:ownerId,name,normalized,active,created_at:at,updated_at:at});
    await database.batch([statement,await audit(ownerId,"shopping_category",id,byId?(active?"updated":"archived"):"created",{name,active,reserved:definition?.reserved===true},at)]);
    return{id,active:active===1};
  }

  if (action === "shopping.product.categorize") {
    const productId=str(body.productId,"Producto",160,true),categoryId=nullableText(body.categoryId,"Categoría",80);
    const row=await database.prepare("SELECT id,category_id FROM shopping_products WHERE owner_id=? AND id=?").bind(ownerId,productId).first<Row>();
    if(!row)throw new DomainReferenceError("El producto no existe en el catálogo privado.");
    const statements=[];
    if(categoryId){
      const category=await database.prepare("SELECT id,active FROM shopping_categories WHERE owner_id=? AND id=?").bind(ownerId,categoryId).first<Row>();
      const definition=SHOPPING_CATEGORIES.find((item)=>item.id===categoryId);
      if(!category&&!definition)throw new DomainReferenceError("La categoría seleccionada no existe en el catálogo de Compras.");
      if(category&&Number(category.active)!==1&&String(row.category_id??"")!==categoryId)throw new DomainValidationError("shopping_category_archived","No se pueden asignar productos a una categoría archivada.");
      if(!category&&definition)statements.push(insert("shopping_categories",{id:definition.id,owner_id:ownerId,name:definition.name,normalized:normalizeShoppingText(definition.name),active:1,created_at:at,updated_at:at}));
    }
    statements.push(database.prepare("UPDATE shopping_products SET category_id=?,updated_at=? WHERE owner_id=? AND id=?").bind(categoryId,at,ownerId,productId));
    statements.push(await audit(ownerId,"shopping_product",productId,"category_reviewed",{previousCategoryId:row.category_id??null,categoryId},at));
    await database.batch(statements);
    return{id:productId,categoryId};
  }

  if (action === "shopping.product.save") {
    const requestedId = nullableText(body.id, "Producto", 160) ?? uid();
    const name = str(body.name, "Nombre del producto", 160, true), normalized = normalizeShoppingText(name);
    const byId = await database.prepare("SELECT id,category_id FROM shopping_products WHERE owner_id=? AND id=?").bind(ownerId, requestedId).first<Row>();
    const byName = await database.prepare("SELECT id,category_id FROM shopping_products WHERE owner_id=? AND normalized=?").bind(ownerId, normalized).first<Row>();
    if (byId && byName && String(byId.id) !== String(byName.id)) throw new DomainValidationError("duplicate_product_name", "Ya existe otro producto con ese nombre normalizado; revisa el catálogo antes de renombrarlo.");
    const existing = byId ?? byName;
    const productId = existing ? String(existing.id) : requestedId;
    const categoryId = body.categoryId===undefined?(existing?.category_id==null?null:String(existing.category_id)):nullableText(body.categoryId, "Categoría", 80);
    const statements = [existing
      ? database.prepare("UPDATE shopping_products SET name=?,normalized=?,category_id=?,notes=?,active=?,updated_at=? WHERE id=? AND owner_id=?").bind(name, normalized, categoryId, str(body.notes, "Notas", 2000), body.active === false ? 0 : 1, at, productId, ownerId)
      : insert("shopping_products", { id: productId, owner_id: ownerId, name, normalized, category_id: categoryId, notes: str(body.notes, "Notas", 2000), active: body.active === false ? 0 : 1, created_at: at, updated_at: at })];
    if(categoryId){const stored=await database.prepare("SELECT id,active FROM shopping_categories WHERE owner_id=? AND id=?").bind(ownerId,categoryId).first<Row>(),category=SHOPPING_CATEGORIES.find((item)=>item.id===categoryId);if(!stored&&!category)throw new DomainValidationError("invalid_shopping_category","La categoría de Compras no existe en el catálogo del propietario.");if(stored&&Number(stored.active)!==1&&String(existing?.category_id??"")!==categoryId)throw new DomainValidationError("shopping_category_archived","No se puede asignar un producto a una categoría archivada.");if(!stored&&category)statements.push(insert("shopping_categories",{id:category.id,owner_id:ownerId,name:category.name,normalized:normalizeShoppingText(category.name),active:1,created_at:at,updated_at:at}));}
    let variantId: string | null = null, presentationId: string | null = null;
    const brandName = nullableText(body.brandName, "Marca", 120), variantName = nullableText(body.variantName, "Variante", 160), recipient = nullableText(body.recipient, "Preferencia personal", 80);
    const hasPresentation = body.presentationId || body.presentationName || body.contentQuantity != null || body.unitsPerPackage != null || body.contentUnit || body.barcode;
    if (brandName || variantName || recipient || hasPresentation) {
      let brandId: string | null = null;
      if (brandName) {
        const normalizedBrand = normalizeShoppingText(brandName), found = await database.prepare("SELECT id FROM shopping_brands WHERE owner_id=? AND normalized=?").bind(ownerId, normalizedBrand).first<Row>();
        brandId = found ? String(found.id) : uid();
        if (!found) statements.push(insert("shopping_brands", { id: brandId, owner_id: ownerId, name: brandName, normalized: normalizedBrand, notes: "", created_at: at, updated_at: at }));
      }
      const vName = variantName;
      const requestedVariantId=nullableText(body.variantId,"Variante",160);
      const byVariantId=requestedVariantId?await database.prepare("SELECT * FROM shopping_variants WHERE owner_id=? AND id=?").bind(ownerId,requestedVariantId).first<Row>():null;
      if(byVariantId&&String(byVariantId.product_id)!==productId)throw new DomainReferenceError("La variante seleccionada no pertenece al producto.");
      if(!brandName&&byVariantId)brandId=byVariantId.brand_id==null?null:String(byVariantId.brand_id);
      const resolvedVariantName=body.variantName===undefined&&byVariantId?(byVariantId.name==null?null:String(byVariantId.name)):vName;
      const resolvedRecipient=body.recipient===undefined&&byVariantId?(byVariantId.recipient==null?null:String(byVariantId.recipient)):recipient;
      const foundVariant = byVariantId ?? await database.prepare("SELECT id,product_id FROM shopping_variants WHERE owner_id=? AND product_id=? AND brand_id IS ? AND name IS ? AND recipient IS ?").bind(ownerId, productId, brandId, vName, recipient).first<Row>();
      variantId = foundVariant ? String(foundVariant.id) : requestedVariantId ?? uid();
      const resolvedAttributes=body.attributes===undefined&&byVariantId?String(byVariantId.attributes_json??"{}"):JSON.stringify(body.attributes??{});
      if (foundVariant) statements.push(database.prepare("UPDATE shopping_variants SET brand_id=?,name=?,recipient=?,attributes_json=?,updated_at=? WHERE id=? AND owner_id=?").bind(brandId,resolvedVariantName,resolvedRecipient,resolvedAttributes,at,variantId,ownerId));
      else statements.push(insert("shopping_variants", { id: variantId, owner_id: ownerId, product_id: productId, brand_id: brandId, name: vName, recipient, attributes_json: JSON.stringify(body.attributes ?? {}), created_at: at, updated_at: at }));
      const presentationName = nullableText(body.presentationName, "Presentación", 160);
      if (hasPresentation) {
        const contentQuantity = nullableNumber(body.contentQuantity, "Contenido"), unitsPerPackage = nullableNumber(body.unitsPerPackage, "Unidades por empaque");
        const contentUnit = nullableText(body.contentUnit, "Unidad", 30), barcode = nullableText(body.barcode, "Código de barras", 80);
        const pName = presentationName ?? "";
        const pNormalized = normalizeShoppingText([pName, contentQuantity, contentUnit, unitsPerPackage].filter((x) => x != null && x !== "").join(" "));
        const requestedPresentationId=nullableText(body.presentationId,"Presentación",160);
        const byPresentationId=requestedPresentationId?await database.prepare("SELECT * FROM shopping_presentations WHERE owner_id=? AND id=?").bind(ownerId,requestedPresentationId).first<Row>():null;
        if(byPresentationId&&String(byPresentationId.variant_id)!==variantId)throw new DomainReferenceError("La presentación seleccionada no pertenece a la variante.");
        const foundPresentation = byPresentationId ?? await database.prepare("SELECT id,variant_id FROM shopping_presentations WHERE owner_id=? AND variant_id=? AND normalized=?").bind(ownerId, variantId, pNormalized).first<Row>();
        presentationId = foundPresentation ? String(foundPresentation.id) : requestedPresentationId ?? uid();
        const resolvedName=body.presentationName===undefined&&byPresentationId?byPresentationId.name:pName||null,resolvedContent=body.contentQuantity===undefined&&byPresentationId?byPresentationId.content_quantity:contentQuantity,resolvedUnit=body.contentUnit===undefined&&byPresentationId?byPresentationId.content_unit:contentUnit,resolvedUnits=body.unitsPerPackage===undefined&&byPresentationId?byPresentationId.units_per_package:unitsPerPackage,resolvedBarcode=body.barcode===undefined&&byPresentationId?byPresentationId.barcode:barcode,resolvedNormalized=normalizeShoppingText([resolvedName,resolvedContent,resolvedUnit,resolvedUnits].filter((x)=>x!=null&&x!=="").join(" "));
        if(foundPresentation)statements.push(database.prepare("UPDATE shopping_presentations SET name=?,content_quantity=?,content_unit=?,units_per_package=?,barcode=?,normalized=?,updated_at=? WHERE id=? AND owner_id=?").bind(resolvedName,resolvedContent,resolvedUnit,resolvedUnits,resolvedBarcode,resolvedNormalized,at,presentationId,ownerId));
        else statements.push(insert("shopping_presentations", { id: presentationId, owner_id: ownerId, variant_id: variantId, name: pName || null, content_quantity: contentQuantity, content_unit: contentUnit, units_per_package: unitsPerPackage, barcode, normalized: pNormalized, created_at: at, updated_at: at }));
      }
    }
    statements.push(await audit(ownerId, "shopping_product", productId, existing ? "updated" : "created", { name, catalogChanged: true }, at));
    await database.batch(statements);
    return { id: productId, variantId, presentationId };
  }

  if (action === "shopping.term.save") {
    const term = str(body.term, "Etiqueta", 80, true), kind = oneOf(body.kind, ["alias","tag","preference"], "Tipo de etiqueta"), normalized = normalizeShoppingText(term);
    const found = await database.prepare("SELECT id FROM shopping_terms WHERE owner_id=? AND kind=? AND normalized=?").bind(ownerId, kind, normalized).first<Row>();
    const termId = found ? String(found.id) : uid();
    const entityType = oneOf(body.entityType, ["product","brand","variant","presentation"], "Nivel de etiqueta"), entityId = str(body.entityId, "Elemento", 160, true);
    const table = ({ product:"shopping_products", brand:"shopping_brands", variant:"shopping_variants", presentation:"shopping_presentations" } as Record<string,string>)[entityType];
    if(!table)throw new DomainValidationError("invalid_input","El nivel de etiqueta no es válido.");
    await mustOwn(table, entityId, ownerId);
    const linked = await database.prepare("SELECT id FROM shopping_term_links WHERE owner_id=? AND term_id=? AND entity_type=? AND entity_id=?").bind(ownerId,termId,entityType,entityId).first<Row>();
    if(linked)return{id:termId,alreadyLinked:true};
    const statements = [];
    if (!found) statements.push(insert("shopping_terms", { id: termId, owner_id: ownerId, kind, term, normalized, created_at: at, updated_at: at }));
    statements.push(insert("shopping_term_links", { id: uid(), owner_id: ownerId, term_id: termId, entity_type: entityType, entity_id: entityId, created_at: at }));
    statements.push(await audit(ownerId, "shopping_term", termId, "linked", { entityType, entityId }, at));
    await database.batch(statements); return { id: termId };
  }

  if (action === "shopping.term.replace") {
    const entityType=oneOf(body.entityType,["product","brand","variant","presentation"],"Nivel de etiqueta"),entityId=str(body.entityId,"Elemento",160,true),kind=oneOf(body.kind,["alias","tag","preference"],"Tipo de etiqueta"),table=({product:"shopping_products",brand:"shopping_brands",variant:"shopping_variants",presentation:"shopping_presentations"} as Record<string,string>)[entityType];if(!table)throw new DomainValidationError("invalid_input","El nivel de etiqueta no es válido.");await mustOwn(table,entityId,ownerId);
    const raw=Array.isArray(body.terms)?body.terms.slice(0,30):[],normalizedTerms=[...new Map(raw.map((term)=>{const text=str(term,"Etiqueta",80,true);return[normalizeShoppingText(text),text] as const;})).values()];
    const existing=await database.prepare("SELECT t.term FROM shopping_terms t JOIN shopping_term_links l ON l.owner_id=t.owner_id AND l.term_id=t.id WHERE t.owner_id=? AND t.kind=? AND l.entity_type=? AND l.entity_id=? ORDER BY t.term").bind(ownerId,kind,entityType,entityId).all<Row>();
    const statements=[database.prepare("DELETE FROM shopping_term_links WHERE owner_id=? AND entity_type=? AND entity_id=? AND term_id IN (SELECT id FROM shopping_terms WHERE owner_id=? AND kind=?)").bind(ownerId,entityType,entityId,ownerId,kind)];
    for(const term of normalizedTerms){const normalized=normalizeShoppingText(term),found=await database.prepare("SELECT id FROM shopping_terms WHERE owner_id=? AND kind=? AND normalized=?").bind(ownerId,kind,normalized).first<Row>(),termId=found?String(found.id):uid();if(!found)statements.push(insert("shopping_terms",{id:termId,owner_id:ownerId,kind,term,normalized,created_at:at,updated_at:at}));statements.push(insert("shopping_term_links",{id:uid(),owner_id:ownerId,term_id:termId,entity_type:entityType,entity_id:entityId,created_at:at}));}
    statements.push(await audit(ownerId,"shopping_term_links",entityId,"replaced",{entityType,kind,removed:existing.results?.map((row)=>String(row.term))??[],added:normalizedTerms},at));await database.batch(statements);return{entityId,kind,terms:normalizedTerms};
  }

  if (action === "shopping.list.create") {
    const id = uid(), name = str(body.name, "Nombre de lista", 120, true), isTemplate = body.isTemplate === true ? 1 : 0, plannedFor = shoppingDate(body.plannedFor, "Fecha prevista de compra");
    await database.batch([insert("shopping_lists", { id, owner_id: ownerId, name, status: "open", is_template: isTemplate, planned_for: plannedFor, last_used_at: null, created_at: at, updated_at: at }), await audit(ownerId, "shopping_list", id, isTemplate ? "template_created" : "created", { plannedFor }, at)]);
    return { id };
  }

  if (action === "shopping.list.update") {
    const id = str(body.id, "Lista", 160, true); await list(id);
    const plannedFor = shoppingDate(body.plannedFor, "Fecha prevista de compra");
    await database.batch([database.prepare("UPDATE shopping_lists SET planned_for=?,updated_at=? WHERE id=? AND owner_id=?").bind(plannedFor, at, id, ownerId), await audit(ownerId, "shopping_list", id, "planned_date_changed", { plannedFor }, at)]);
    return { id, plannedFor };
  }

  if (action === "shopping.list.copy") {
    const sourceId = str(body.sourceId, "Lista de origen", 160, true); await list(sourceId);
    const source = await database.prepare("SELECT name FROM shopping_lists WHERE id=? AND owner_id=?").bind(sourceId, ownerId).first<Row>();
    const name = str(body.name || `${String(source?.name || "Lista")} · copia`, "Nombre de lista", 120, true), id = uid();
    const rows = await database.prepare("SELECT * FROM shopping_list_items WHERE owner_id=? AND list_id=? ORDER BY order_index,created_at").bind(ownerId, sourceId).all<Row>();
    const statements = [insert("shopping_lists", { id, owner_id: ownerId, name, status: "open", is_template: body.isTemplate === true ? 1 : 0, last_used_at: null, created_at: at, updated_at: at })];
    for (const row of rows.results ?? []) statements.push(insert("shopping_list_items", { id: uid(), owner_id: ownerId, list_id: id, product_id: row.product_id, variant_id: row.variant_id, presentation_id: row.presentation_id, requested_name: row.requested_name, planned_quantity: row.planned_quantity, unit: row.unit, establishment_code: row.establishment_code, branch_id: row.branch_id, status: "pending", note: row.note, order_index: row.order_index, created_at: at, updated_at: at }));
    statements.push(await audit(ownerId, "shopping_list", id, "copied", { sourceId, itemCount: rows.results?.length ?? 0 }, at)); await database.batch(statements); return { id, copiedItems: rows.results?.length ?? 0 };
  }

  if (action === "shopping.list.quick_add") {
    const requestedListId = nullableText(body.listId, "Lista", 160);
    const draftKey = requestedListId ? null : str(body.draftKey, "Borrador rápido", 120, true);
    const requestKey = str(body.requestKey, "Identificador de operación", 120, true);
    const productId = nullableText(body.productId, "Producto", 160), variantId = nullableText(body.variantId, "Variante", 160), presentationId = nullableText(body.presentationId, "Presentación", 160);
    if (productId) await product(productId);
    const resolvedProductId = await validateSelection(database, ownerId, productId, variantId, presentationId);
    const establishmentCode = nullableText(body.establishmentCode, "Establecimiento", 80), branchId = nullableText(body.branchId, "Sucursal", 160);
    await validateBranch(database, ownerId, establishmentCode, branchId);
    const requestedName = str(body.requestedName || body.productName, "Artículo", 160, !resolvedProductId);
    const quantity = nullableNumber(body.quantity, "Cantidad"), unit = nullableText(body.unit, "Unidad", 30), note = str(body.note, "Nota", 1000);
    const listName = str(body.listName || `Lista de compras ${at.slice(0, 10)}`, "Nombre de lista", 120, true);
    const plannedFor = shoppingDate(body.plannedFor, "Fecha prevista de compra");
    const listId = requestedListId ?? await stableShoppingId("shopping-quick-list-v1", ownerId, draftKey!);
    const itemId = await stableShoppingId("shopping-quick-item-v1", ownerId, listId, requestKey);
    const prior = await database.prepare("SELECT list_id,product_id,variant_id,presentation_id,requested_name,planned_quantity,unit,establishment_code,branch_id,note FROM shopping_list_items WHERE id=? AND owner_id=?").bind(itemId, ownerId).first<Row>();
    if (prior) {
      const same = String(prior.list_id)===listId&&String(prior.product_id??"")===(resolvedProductId??"")&&String(prior.variant_id??"")===(variantId??"")&&String(prior.presentation_id??"")===(presentationId??"")&&String(prior.requested_name)===requestedName&&(prior.planned_quantity==null?null:Number(prior.planned_quantity))===quantity&&String(prior.unit??"")===(unit??"")&&String(prior.establishment_code??"")===(establishmentCode??"")&&String(prior.branch_id??"")===(branchId??"")&&String(prior.note??"")===note;
      if (!same) throw new DomainValidationError("quick_add_idempotency_conflict", "El identificador de operación ya existe con datos diferentes.");
      return { id: listId, duplicate: true };
    }
    if (requestedListId) await list(listId);
    else {
      const occupied = await database.prepare("SELECT owner_id FROM shopping_lists WHERE id=?").bind(listId).first<Row>();
      if (occupied && String(occupied.owner_id) !== ownerId) throw new DomainReferenceError("Una referencia no existe en el catálogo privado.");
    }
    const statements = [
      ...(requestedListId ? [] : [database.prepare("INSERT OR IGNORE INTO shopping_lists(id,owner_id,name,status,is_template,planned_for,last_used_at,created_at,updated_at) VALUES(?,?,?,'open',0,?,NULL,?,?)")
        .bind(listId, ownerId, listName, plannedFor, at, at)]),
    ];
    statements.push(database.prepare("INSERT OR IGNORE INTO shopping_list_items(id,owner_id,list_id,product_id,variant_id,presentation_id,requested_name,planned_quantity,unit,establishment_code,branch_id,status,note,order_index,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,'pending',?,0,?,?)")
      .bind(itemId, ownerId, listId, resolvedProductId, variantId, presentationId, requestedName, quantity, unit, establishmentCode, branchId, note, at, at));
    const auditId = await stableShoppingId("shopping-quick-audit-v1", ownerId, listId, requestKey);
    statements.push(database.prepare("INSERT OR IGNORE INTO audit_log(id,owner_id,entity_type,entity_id,action,metadata,occurred_at) VALUES(?,?, 'shopping_list_item',?,'quick_added',?,?)")
      .bind(auditId, ownerId, itemId, JSON.stringify({ listId, requestKey }), at));
    const batchResults = await database.batch(statements);
    const itemInsertIndex = requestedListId ? 0 : 1;
    const savedItem = await database.prepare("SELECT list_id,product_id,variant_id,presentation_id,requested_name,planned_quantity,unit,establishment_code,branch_id,note FROM shopping_list_items WHERE id=? AND owner_id=?").bind(itemId, ownerId).first<Row>();
    const same = !!savedItem&&String(savedItem.list_id)===listId&&String(savedItem.product_id??"")===(resolvedProductId??"")&&String(savedItem.variant_id??"")===(variantId??"")&&String(savedItem.presentation_id??"")===(presentationId??"")&&String(savedItem.requested_name)===requestedName&&(savedItem.planned_quantity==null?null:Number(savedItem.planned_quantity))===quantity&&String(savedItem.unit??"")===(unit??"")&&String(savedItem.establishment_code??"")===(establishmentCode??"")&&String(savedItem.branch_id??"")===(branchId??"")&&String(savedItem.note??"")===note;
    if (!same) throw new DomainValidationError("quick_add_idempotency_conflict", "El identificador de operación ya existe con datos diferentes.");
    return { id: listId, duplicate: Number(batchResults[itemInsertIndex]?.meta?.changes ?? 0) === 0 };
  }

  if (action === "shopping.list.delete_empty" || action === "shopping.list.delete_empty_batch") {
    const rawIds = action === "shopping.list.delete_empty" ? [body.id] : Array.isArray(body.ids) ? body.ids : [];
    if (!rawIds.length || rawIds.length > 40) throw new DomainValidationError("invalid_list_deletion", "Indica entre 1 y 40 listas para eliminar.");
    const ids = rawIds.map((raw) => str(raw, "Lista", 160, true));
    if (new Set(ids).size !== ids.length) throw new DomainValidationError("duplicate_list_reference", "La propuesta contiene una lista repetida.");
    const placeholders = ids.map(() => "?").join(",");
    const selected = await database.prepare(`SELECT id,name,is_template,status FROM shopping_lists WHERE owner_id=? AND id IN (${placeholders})`).bind(ownerId, ...ids).all<Row>();
    if ((selected.results ?? []).length !== ids.length) throw new DomainReferenceError("Una o más listas no existen en el catálogo privado.");
    if ((selected.results ?? []).some((row) => Number(row.is_template) === 1)) throw new DomainValidationError("template_deletion_blocked", "Las plantillas se conservan; solo se pueden eliminar listas vacías que no sean plantillas.");
    const items = await database.prepare(`SELECT id FROM shopping_list_items WHERE list_id IN (${placeholders}) LIMIT 1`).bind(...ids).first<Row>();
    if (items) throw new DomainValidationError("list_has_items", "La eliminación se bloqueó porque al menos una lista conserva artículos o historial de artículos.");
    const sessions = await database.prepare(`SELECT id FROM shopping_sessions WHERE list_id IN (${placeholders}) LIMIT 1`).bind(...ids).first<Row>();
    if (sessions) throw new DomainValidationError("list_has_sessions", "La eliminación se bloqueó porque al menos una lista tiene una sesión de compra asociada.");
    const idsJson = JSON.stringify(ids);
    const safe = `(SELECT COUNT(*) FROM shopping_lists WHERE owner_id=? AND id IN (SELECT value FROM json_each(?)) AND is_template=0)=? AND NOT EXISTS (SELECT 1 FROM shopping_list_items WHERE list_id IN (SELECT value FROM json_each(?))) AND NOT EXISTS (SELECT 1 FROM shopping_sessions WHERE list_id IN (SELECT value FROM json_each(?)))`;
    const safeBindings = [ownerId, idsJson, ids.length, idsJson, idsJson];
    const statements = [];
    for (const row of selected.results ?? []) {
      const id = String(row.id);
      statements.push(database.prepare(`INSERT INTO audit_log (id,owner_id,entity_type,entity_id,action,metadata,occurred_at) SELECT ?,?, 'shopping_list',?,'deleted_empty',?,? WHERE EXISTS (SELECT 1 FROM shopping_lists WHERE id=? AND owner_id=? AND is_template=0) AND ${safe}`)
        .bind(uid(), ownerId, id, JSON.stringify({ name: String(row.name), isTemplate: false }), at, id, ownerId, ...safeBindings));
    }
    statements.push(database.prepare(`DELETE FROM shopping_lists WHERE owner_id=? AND id IN (SELECT value FROM json_each(?)) AND is_template=0 AND ${safe}`)
      .bind(ownerId, idsJson, ...safeBindings));
    const results = await database.batch(statements);
    const deletedCount = Number(results[results.length - 1]?.meta?.changes ?? 0);
    if (deletedCount !== ids.length) throw new DomainValidationError("list_changed_before_deletion", "Una lista cambió o recibió relaciones antes de eliminarse; no se aplicó la propuesta.");
    return { id: ids[0], deletedCount: ids.length };
  }

  if (action === "shopping.list.item.add") {
    const listId = str(body.listId, "Lista", 160, true); await list(listId);
    const productId = nullableText(body.productId, "Producto", 160), variantId = nullableText(body.variantId, "Variante", 160), presentationId = nullableText(body.presentationId, "Presentación", 160);
    if (productId) await product(productId);
    const resolvedProductId = await validateSelection(database, ownerId, productId, variantId, presentationId);
    const establishmentCode = nullableText(body.establishmentCode,"Establecimiento",80), branchId = nullableText(body.branchId,"Sucursal",160);
    await validateBranch(database,ownerId,establishmentCode,branchId);
    const requestedName = str(body.requestedName || body.productName, "Artículo", 160, !productId);
    const quantity = nullableNumber(body.quantity, "Cantidad");
    const found = resolvedProductId ? await database.prepare("SELECT id FROM shopping_list_items WHERE owner_id=? AND list_id=? AND product_id=? AND COALESCE(variant_id,'')=COALESCE(?,'') AND COALESCE(presentation_id,'')=COALESCE(?,'') AND status IN ('pending','partial')").bind(ownerId,listId,resolvedProductId,variantId,presentationId).first<Row>() : null;
    if (found) {
      const existing = await database.prepare("SELECT planned_quantity FROM shopping_list_items WHERE owner_id=? AND id=?").bind(ownerId,found.id).first<Row>();
      const existingQuantity=existing?.planned_quantity==null?null:Number(existing.planned_quantity), merged=existingQuantity===null?quantity:quantity===null?existingQuantity:existingQuantity+quantity;
      await database.batch([database.prepare("UPDATE shopping_list_items SET planned_quantity=?,updated_at=? WHERE owner_id=? AND id=?").bind(merged,at,ownerId,found.id),await audit(ownerId,"shopping_list_item",String(found.id),"duplicate_merged",{addedQuantity:quantity,resultingQuantity:merged},at)]);
      return { id: String(found.id), duplicateMerged: true };
    }
    const id=uid(), statements=[insert("shopping_list_items", { id, owner_id:ownerId,list_id:listId,product_id:resolvedProductId,variant_id:variantId,presentation_id:presentationId,requested_name:requestedName,planned_quantity:quantity,unit:nullableText(body.unit,"Unidad",30),establishment_code:establishmentCode,branch_id:branchId,status:"pending",note:str(body.note,"Nota",1000),order_index:Number(body.orderIndex)||0,created_at:at,updated_at:at }), await audit(ownerId,"shopping_list_item",id,"added",{listId,requestedName},at)];
    await database.batch(statements); return { id };
  }

  if (action === "shopping.list.item.update") {
    const id = str(body.id,"Artículo",160,true); const row=await database.prepare("SELECT * FROM shopping_list_items WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>(); if(!row)throw new DomainReferenceError("El artículo no existe en esta lista.");
    const status = body.status === undefined ? String(row.status) : oneOf(body.status,["pending","partial","purchased","unavailable","omitted"],"Estado");
    const variantId=body.variantId===undefined?row.variant_id as string|null:nullableText(body.variantId,"Variante",160),presentationId=body.presentationId===undefined?row.presentation_id as string|null:nullableText(body.presentationId,"Presentación",160);
    await validateSelection(database,ownerId,row.product_id==null?null:String(row.product_id),variantId,presentationId);
    const establishmentCode=body.establishmentCode===undefined?row.establishment_code as string|null:nullableText(body.establishmentCode,"Establecimiento",80),branchId=body.branchId===undefined?row.branch_id as string|null:nullableText(body.branchId,"Sucursal",160);await validateBranch(database,ownerId,establishmentCode,branchId);
    await database.batch([database.prepare("UPDATE shopping_list_items SET planned_quantity=?,status=?,variant_id=?,presentation_id=?,establishment_code=?,branch_id=?,note=?,updated_at=? WHERE id=? AND owner_id=?").bind(body.quantity===undefined?row.planned_quantity:nullableNumber(body.quantity,"Cantidad"),status,variantId,presentationId,establishmentCode,branchId,body.note===undefined?row.note:str(body.note,"Nota",1000),at,id,ownerId),await audit(ownerId,"shopping_list_item",id,"updated",{status},at)]); return { id };
  }

  if (action === "shopping.session.start") {
    const listId=nullableText(body.listId,"Lista",160); if(listId)await list(listId);
    const id=uid(),establishmentCode=nullableText(body.establishmentCode,"Establecimiento",80),branchId=nullableText(body.branchId,"Sucursal",160);
    await validateBranch(database,ownerId,establishmentCode,branchId);
    const statements=[insert("shopping_sessions",{id,owner_id:ownerId,list_id:listId,status:"active",establishment_code:establishmentCode,branch_id:branchId,started_at:at,completed_at:null,notes:str(body.notes,"Notas",1000),created_at:at,updated_at:at}),...(listId?[database.prepare("UPDATE shopping_lists SET last_used_at=?,updated_at=? WHERE owner_id=? AND id=?").bind(at,at,ownerId,listId)]:[]),await audit(ownerId,"shopping_session",id,listId?"started_from_list":"spontaneous_started",{listId},at)];
    if(listId){
      const items=await database.prepare("SELECT li.*,p.name product_name,b.name brand_name,v.name variant_name,v.recipient,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package FROM shopping_list_items li LEFT JOIN shopping_products p ON p.owner_id=li.owner_id AND p.id=li.product_id LEFT JOIN shopping_variants v ON v.owner_id=li.owner_id AND v.id=li.variant_id LEFT JOIN shopping_brands b ON b.owner_id=li.owner_id AND b.id=v.brand_id LEFT JOIN shopping_presentations pr ON pr.owner_id=li.owner_id AND pr.id=li.presentation_id WHERE li.owner_id=? AND li.list_id=? AND li.status IN ('pending','partial') ORDER BY li.order_index,li.created_at").bind(ownerId,listId).all<Row>();
      for(const item of items.results??[]){const lineStore=establishmentCode??(item.establishment_code==null?null:String(item.establishment_code)),lineBranch=branchId??(establishmentCode&&item.establishment_code&&establishmentCode!==String(item.establishment_code)?null:item.branch_id==null?null:String(item.branch_id));await validateBranch(database,ownerId,lineStore,lineBranch);const taxRule=await effectiveTaxRule(database,ownerId,{productId:item.product_id==null?null:String(item.product_id),variantId:item.variant_id==null?null:String(item.variant_id),presentationId:item.presentation_id==null?null:String(item.presentation_id)},at.slice(0,10));statements.push(insert("shopping_session_items",{id:uid(),owner_id:ownerId,session_id:id,list_item_id:item.id,product_id:item.product_id,variant_id:item.variant_id,presentation_id:item.presentation_id,requested_name:item.requested_name,observed_text:"",product_snapshot:String(item.product_name??item.requested_name),brand_snapshot:String(item.brand_name??""),variant_snapshot:String(item.variant_name??""),recipient_snapshot:String(item.recipient??""),presentation_snapshot:String(item.presentation_name??(item.content_quantity!=null?`${item.content_quantity} ${item.content_unit??""} ${Number(item.units_per_package)>1?`× ${item.units_per_package}`:""}`:"")),planned_quantity:item.planned_quantity,purchased_quantity:null,unit:item.unit,status:"pending",establishment_code:lineStore,branch_id:lineBranch,aisle_id:null,shelf_price_minor:null,currency:"DOP",tax_treatment:taxRule?.treatment??null,tax_rate_bps:taxRule?.rate_bps??null,tax_minor:null,discount_minor:null,total_estimate_minor:null,actual_subtotal_minor:null,actual_discount_minor:null,actual_tax_minor:null,actual_total_minor:null,note:item.note,created_at:at,updated_at:at}));}
    }
    await database.batch(statements); return { id };
  }

  if (action === "shopping.session.update") {
    const id=str(body.id,"Compra",160,true);await session(id);const prior=await database.prepare("SELECT * FROM shopping_sessions WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();
    const establishmentCode=body.establishmentCode===undefined?prior?.establishment_code as string|null:nullableText(body.establishmentCode,"Establecimiento",80),branchId=body.branchId===undefined?prior?.branch_id as string|null:nullableText(body.branchId,"Sucursal",160);
    await validateBranch(database,ownerId,establishmentCode,branchId);
    const storeChanged=String(prior?.establishment_code??"")!==String(establishmentCode??"")||String(prior?.branch_id??"")!==String(branchId??"");
    const statements=[database.prepare("UPDATE shopping_sessions SET establishment_code=?,branch_id=?,updated_at=? WHERE id=? AND owner_id=?").bind(establishmentCode,branchId,at,id,ownerId)];
    if(storeChanged)statements.push(database.prepare("UPDATE shopping_session_items SET establishment_code=?,branch_id=?,aisle_id=NULL,shelf_price_minor=NULL,discount_minor=NULL,tax_minor=NULL,total_estimate_minor=NULL,updated_at=? WHERE owner_id=? AND session_id=? AND status IN ('pending','partial','unavailable','omitted')").bind(establishmentCode,branchId,at,ownerId,id));
    statements.push(await audit(ownerId,"shopping_session",id,"store_changed",{establishmentCode,branchId,pendingLinesMoved:true,oldStore:String(prior?.establishment_code??""),oldBranch:String(prior?.branch_id??""),previousPriceEstimatesCleared:storeChanged},at));await database.batch(statements);return{id};
  }

  if (action === "shopping.session.item.add") {
    const sessionId=str(body.sessionId,"Compra",160,true);await session(sessionId);
    const productId=nullableText(body.productId,"Producto",160),variantId=nullableText(body.variantId,"Variante",160),presentationId=nullableText(body.presentationId,"Presentación",160),listItemId=nullableText(body.listItemId,"Artículo planificado",160);
    const resolvedProductId=await validateSelection(database,ownerId,productId,variantId,presentationId);if(listItemId){const planned=await database.prepare("SELECT list_id,product_id FROM shopping_list_items WHERE id=? AND owner_id=?").bind(listItemId,ownerId).first<Row>();if(!planned)throw new DomainReferenceError("El artículo planificado no existe.");const parent=await database.prepare("SELECT list_id FROM shopping_sessions WHERE id=? AND owner_id=?").bind(sessionId,ownerId).first<Row>();if(!parent||String(parent.list_id??"")!==String(planned.list_id))throw new DomainReferenceError("El artículo planificado no pertenece a la lista de esta compra.");}
    const sessionRow=await database.prepare("SELECT establishment_code,branch_id FROM shopping_sessions WHERE id=? AND owner_id=?").bind(sessionId,ownerId).first<Row>(),store=body.establishmentCode===undefined?(sessionRow?.establishment_code==null?null:String(sessionRow.establishment_code)):nullableText(body.establishmentCode,"Establecimiento",80),branch=body.branchId===undefined?(sessionRow?.branch_id==null?null:String(sessionRow.branch_id)):nullableText(body.branchId,"Sucursal",160);await validateBranch(database,ownerId,store,branch);
    const requestedName=str(body.requestedName||body.productName,"Artículo",160,!productId),quantity=nullableNumber(body.quantity,"Cantidad");
    const taxRule=await effectiveTaxRule(database,ownerId,{productId:resolvedProductId??null,variantId,presentationId},at.slice(0,10));
    const id=uid();await database.batch([insert("shopping_session_items",{id,owner_id:ownerId,session_id:sessionId,list_item_id:listItemId,product_id:resolvedProductId,variant_id:variantId,presentation_id:presentationId,requested_name:requestedName,observed_text:str(body.observedText,"Texto observado",200),product_snapshot:requestedName,brand_snapshot:str(body.brandSnapshot,"Marca",120),variant_snapshot:str(body.variantSnapshot,"Variante",160),recipient_snapshot:str(body.recipientSnapshot,"Destinatario",80),presentation_snapshot:str(body.presentationSnapshot,"Presentación",160),planned_quantity:quantity,purchased_quantity:null,unit:nullableText(body.unit,"Unidad",30),status:"pending",establishment_code:store,branch_id:branch,aisle_id:null,shelf_price_minor:null,currency:"DOP",tax_treatment:taxRule?.treatment??null,tax_rate_bps:taxRule?.rate_bps??null,tax_minor:null,discount_minor:null,total_estimate_minor:null,actual_subtotal_minor:null,actual_discount_minor:null,actual_tax_minor:null,actual_total_minor:null,note:str(body.note,"Nota",1000),created_at:at,updated_at:at}),await audit(ownerId,"shopping_session_item",id,"added",{sessionId,requestedName},at)]);return{id};
  }

  if (action === "shopping.session.item.update") {
    const id=str(body.id,"Artículo",160,true),item=await database.prepare("SELECT * FROM shopping_session_items WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();if(!item)throw new DomainReferenceError("El artículo no existe en esta compra.");
    const productId=body.productId===undefined?item.product_id:nullableText(body.productId,"Producto",160),variantId=body.variantId===undefined?item.variant_id:nullableText(body.variantId,"Variante",160),presentationId=body.presentationId===undefined?item.presentation_id:nullableText(body.presentationId,"Presentación",160);
    const resolvedProductId=await validateSelection(database,ownerId,productId==null?null:String(productId),variantId==null?null:String(variantId),presentationId==null?null:String(presentationId));
    const status=body.status===undefined?String(item.status):oneOf(body.status,["pending","purchased","partial","unavailable","omitted"],"Estado");
    const quantity=body.purchasedQuantity===undefined?item.purchased_quantity:nullableNumber(body.purchasedQuantity,"Cantidad comprada");
    const shelf=body.shelfPriceMinor===undefined?item.shelf_price_minor:money(body.shelfPriceMinor,"Precio de góndola"),discount=body.discountMinor===undefined?item.discount_minor:money(body.discountMinor,"Descuento");
    let taxTreatment=body.taxTreatment===undefined?(item.tax_treatment==null?null:String(item.tax_treatment)):nullableText(body.taxTreatment,"Tratamiento fiscal",30),taxRate=body.taxRateBps===undefined?(item.tax_rate_bps==null?null:Number(item.tax_rate_bps)):nullableNumber(body.taxRateBps,"Tasa fiscal",100000);
    const taxMinor=body.taxMinor===undefined?(item.tax_minor==null?null:Number(item.tax_minor)):money(body.taxMinor,"Impuesto");
    let taxConfirmed=body.taxConfirmed===true&&!!str(body.taxSource,"Fuente tributaria",300);if(body.taxConfirmed===true&&!taxConfirmed)throw new DomainValidationError("tax_evidence_required","Confirma el tratamiento tributario e indica la fuente o evidencia.");
    if(taxConfirmed&&(taxTreatment==="unknown"||!taxTreatment))throw new DomainValidationError("tax_evidence_required","Selecciona una exención o un tratamiento tributario antes de confirmarlo.");
    const rule=await effectiveTaxRule(database,ownerId,{productId:resolvedProductId??null,variantId:variantId==null?null:String(variantId),presentationId:presentationId==null?null:String(presentationId)},at.slice(0,10));
    if(body.taxTreatment===undefined&&taxTreatment==null&&rule){taxTreatment=String(rule.treatment);taxRate=rule.rate_bps==null?null:Number(rule.rate_bps);taxConfirmed=Number(rule.confirmed)===1;}
    else if(!taxConfirmed&&rule&&taxTreatment===String(rule.treatment)&&(taxRate==null&&rule.rate_bps==null||Number(taxRate)===Number(rule.rate_bps)))taxConfirmed=Number(rule.confirmed)===1;
    const estimate=estimateShoppingLine({quantity:body.quantity===undefined?(item.planned_quantity as number|null):nullableNumber(body.quantity,"Cantidad prevista"),shelfPriceMinor:shelf as number|null,discountMinor:discount as number|null,taxTreatment:taxTreatment as string|null,taxRateBps:taxRate as number|null,taxMinor:taxMinor as number|null,taxConfirmed});
    const store=body.establishmentCode===undefined?item.establishment_code as string|null:nullableText(body.establishmentCode,"Establecimiento",80),branch=body.branchId===undefined?item.branch_id as string|null:nullableText(body.branchId,"Sucursal",160),aisleId=body.aisleId===undefined?(item.aisle_id==null?null:String(item.aisle_id)):nullableText(body.aisleId,"Pasillo",160);await validateBranch(database,ownerId,store,branch);
    if(aisleId){const aisle=await database.prepare("SELECT branch_id FROM shopping_aisles WHERE id=? AND owner_id=? AND active=1").bind(aisleId,ownerId).first<Row>();if(!aisle||!branch||String(aisle.branch_id)!==branch)throw new DomainReferenceError("El pasillo no pertenece a la sucursal seleccionada.");}
    const statements=[database.prepare("UPDATE shopping_session_items SET product_id=?,variant_id=?,presentation_id=?,requested_name=?,observed_text=?,product_snapshot=?,brand_snapshot=?,variant_snapshot=?,recipient_snapshot=?,presentation_snapshot=?,planned_quantity=?,purchased_quantity=?,unit=?,status=?,establishment_code=?,branch_id=?,aisle_id=?,shelf_price_minor=?,tax_treatment=?,tax_rate_bps=?,tax_minor=?,discount_minor=?,total_estimate_minor=?,actual_subtotal_minor=?,actual_discount_minor=?,actual_tax_minor=?,actual_total_minor=?,note=?,updated_at=? WHERE id=? AND owner_id=?").bind(resolvedProductId,variantId,presentationId,body.requestedName===undefined?item.requested_name:str(body.requestedName,"Artículo",160,true),body.observedText===undefined?item.observed_text:str(body.observedText,"Texto observado",200),body.productSnapshot===undefined?item.product_snapshot:str(body.productSnapshot,"Nombre",160),body.brandSnapshot===undefined?item.brand_snapshot:str(body.brandSnapshot,"Marca",120),body.variantSnapshot===undefined?item.variant_snapshot:str(body.variantSnapshot,"Variante",160),body.recipientSnapshot===undefined?item.recipient_snapshot:str(body.recipientSnapshot,"Destinatario",80),body.presentationSnapshot===undefined?item.presentation_snapshot:str(body.presentationSnapshot,"Presentación",160),body.quantity===undefined?item.planned_quantity:nullableNumber(body.quantity,"Cantidad prevista"),quantity,body.unit===undefined?item.unit:nullableText(body.unit,"Unidad",30),status,store,branch,aisleId,shelf,taxTreatment,taxRate,taxMinor,discount,estimate.totalMinor,body.actualSubtotalMinor===undefined?item.actual_subtotal_minor:money(body.actualSubtotalMinor,"Subtotal real"),body.actualDiscountMinor===undefined?item.actual_discount_minor:money(body.actualDiscountMinor,"Descuento real"),body.actualTaxMinor===undefined?item.actual_tax_minor:money(body.actualTaxMinor,"Impuesto real"),body.actualTotalMinor===undefined?item.actual_total_minor:money(body.actualTotalMinor,"Total real"),body.note===undefined?item.note:str(body.note,"Nota",1000),at,id,ownerId),await audit(ownerId,"shopping_session_item",id,"updated",{status,estimatedTotalMinor:estimate.totalMinor,complete:estimate.complete},at)];
    if(taxConfirmed&&body.taxConfirmed===true){const targetType=presentationId?"presentation":variantId?"variant":"product",targetId=presentationId?String(presentationId):variantId?String(variantId):resolvedProductId;if(!targetId)throw new DomainValidationError("tax_evidence_required","Asocia un producto antes de confirmar su tratamiento tributario.");statements.push(insert("shopping_tax_rules",{id:uid(),owner_id:ownerId,target_type:targetType,target_id:targetId,treatment:taxTreatment,rate_bps:taxRate,confirmed:1,effective_from:at.slice(0,10),effective_to:null,source:str(body.taxSource,"Fuente tributaria",300,true),notes:"Confirmado desde una línea de compra",created_at:at}));}
    const priceContextChanged=Number(item.shelf_price_minor??-1)!==Number(shelf??-1)||Number(item.discount_minor??-1)!==Number(discount??-1)||Number(item.tax_minor??-1)!==Number(taxMinor??-1)||String(item.tax_treatment??"")!==String(taxTreatment??"")||Number(item.tax_rate_bps??-1)!==Number(taxRate??-1)||String(item.presentation_id??"")!==String(presentationId??"")||String(item.establishment_code??"")!==String(store??"")||String(item.branch_id??"")!==String(branch??"");
    const plannedForObservation=body.quantity===undefined?(item.planned_quantity==null?null:Number(item.planned_quantity)):nullableNumber(body.quantity,"Cantidad prevista"),perUnit=(amount:number|null)=>amount===null||plannedForObservation===null||plannedForObservation<=0?null:Math.round(amount/plannedForObservation);
    if(shelf!==null&&presentationId&&store&&priceContextChanged)statements.push(insert("shopping_price_observations",{id:uid(),owner_id:ownerId,presentation_id:presentationId,establishment_code:store,branch_id:branch,observed_at:at,shelf_price_minor:shelf,currency:"DOP",tax_treatment:taxTreatment,tax_rate_bps:taxRate,tax_minor:perUnit(estimate.taxMinor),discount_minor:discount,total_minor:perUnit(estimate.totalMinor),promotion:"",conditions:"",source:"user",status:"confirmed",valid_until:null,created_at:at}));
    await database.batch(statements);return{id,estimate};
  }

  if (action === "shopping.session.finish" || action === "shopping.session.cancel") {
    const id=str(body.id,"Compra",160,true);await session(id);const status=action.endsWith("finish")?"completed":"cancelled";
    const items=await database.prepare("SELECT list_item_id,status FROM shopping_session_items WHERE owner_id=? AND session_id=? AND list_item_id IS NOT NULL").bind(ownerId,id).all<Row>();
    const statements=[database.prepare("UPDATE shopping_sessions SET status=?,completed_at=?,updated_at=? WHERE id=? AND owner_id=?").bind(status,at,at,id,ownerId)];
    if(status==="completed")for(const item of items.results??[])if(["purchased","partial","unavailable","omitted"].includes(String(item.status)))statements.push(database.prepare("UPDATE shopping_list_items SET status=?,updated_at=? WHERE id=? AND owner_id=?").bind(item.status,at,item.list_item_id,ownerId));
    statements.push(await audit(ownerId,"shopping_session",id,status,{},at));await database.batch(statements);return{id,status};
  }

  if (action === "shopping.price.observe") {
    const presentationId=str(body.presentationId,"Presentación",160,true);await mustOwn("shopping_presentations",presentationId,ownerId);
    const price=money(body.shelfPriceMinor,"Precio de góndola"), taxTreatment=nullableText(body.taxTreatment,"Tratamiento fiscal",30), taxRateBps=nullableNumber(body.taxRateBps,"Tasa fiscal",100000), taxMinor=money(body.taxMinor,"Impuesto"), discount=money(body.discountMinor,"Descuento");
    if(price===null)throw new DomainValidationError("price_required","Una observación de precio debe incluir un importe; si se desconoce, no registres una observación.");
    const store=str(body.establishmentCode,"Establecimiento",80,true),branch=nullableText(body.branchId,"Sucursal",160);await validateBranch(database,ownerId,store,branch);
    const id=uid();await database.batch([insert("shopping_price_observations",{id,owner_id:ownerId,presentation_id:presentationId,establishment_code:store,branch_id:branch,observed_at:str(body.observedAt||at,"Fecha de observación",40),shelf_price_minor:price,currency:str(body.currency||"DOP","Moneda",3,true),tax_treatment:taxTreatment,tax_rate_bps:taxRateBps,tax_minor:taxMinor,discount_minor:discount,total_minor:money(body.totalMinor,"Total"),promotion:str(body.promotion,"Promoción",500),conditions:str(body.conditions,"Condiciones",1000),source:oneOf(body.source??"user",["user","receipt","mcp","import"],"Fuente"),status:oneOf(body.status??"confirmed",["confirmed","unconfirmed","superseded"],"Estado"),valid_until:nullableText(body.validUntil,"Vigencia",40),created_at:at}),await audit(ownerId,"shopping_price_observation",id,"recorded",{presentationId,establishmentCode:store,shelfPriceMinor:price},at)]);return{id};
  }

  if (action === "shopping.tax_rule.save") {
    const targetType=oneOf(body.targetType,["product","variant","presentation"],"Nivel tributario"),targetId=str(body.targetId,"Producto o presentación",160,true),table=({product:"shopping_products",variant:"shopping_variants",presentation:"shopping_presentations"} as Record<string,string>)[targetType];if(!table)throw new DomainValidationError("invalid_input","El nivel tributario no es válido.");await mustOwn(table,targetId,ownerId);
    const treatment=oneOf(body.treatment,["unknown","exempt","exclusive","included"],"Tratamiento tributario"),rate=treatment==="unknown"||treatment==="exempt"?null:nullableNumber(body.rateBps,"Tasa tributaria",100000),confirmed=body.confirmed===true?1:0;
    if(confirmed===1&&treatment==="unknown")throw new DomainValidationError("tax_evidence_required","Un tratamiento desconocido no puede marcarse como confirmado.");
    if(treatment!=="unknown"&&treatment!=="exempt"&&rate===null)throw new DomainValidationError("missing_tax_rate","La tasa debe indicarse; una tasa no confirmada no se estima.");
    const source=str(body.source,"Fuente",300,confirmed===1);if(confirmed===1&&!source)throw new DomainValidationError("tax_evidence_required","Una regla confirmada necesita fuente o evidencia.");
    const effectiveFrom=str(body.effectiveFrom||at.slice(0,10),"Desde",10),effectiveTo=nullableText(body.effectiveTo,"Hasta",10),notes=str(body.notes,"Notas",1000),prior=await database.prepare("SELECT * FROM shopping_tax_rules WHERE owner_id=? AND target_type=? AND target_id=? AND effective_from=? ORDER BY created_at DESC LIMIT 1").bind(ownerId,targetType,targetId,effectiveFrom).first<Row>(),id=prior?String(prior.id):uid(),write=prior?database.prepare("UPDATE shopping_tax_rules SET treatment=?,rate_bps=?,confirmed=?,effective_to=?,source=?,notes=?,created_at=? WHERE owner_id=? AND id=?").bind(treatment,rate,confirmed,effectiveTo,source,notes,at,ownerId,id):insert("shopping_tax_rules",{id,owner_id:ownerId,target_type:targetType,target_id:targetId,treatment,rate_bps:rate,confirmed,effective_from:effectiveFrom,effective_to:effectiveTo,source,notes,created_at:at});
    await database.batch([write,await audit(ownerId,"shopping_tax_rule",id,prior?"corrected":"created",{targetType,targetId,effectiveFrom,treatment,rateBps:rate,confirmed:confirmed===1,previous:prior?{treatment:prior.treatment,rateBps:prior.rate_bps,confirmed:Number(prior.confirmed)===1,source:prior.source}:null},at)]);return{id,corrected:!!prior};
  }

  if (action === "shopping.establishment.save") {
    const name=str(body.name,"Establecimiento",120,true),kind=oneOf(body.kind,["supermarket","pharmacy","hardware","clothing","pet_store","electronics","other"],"Tipo de establecimiento"),normalized=normalizeShoppingText(name);
    if(["national","nacional","bravo"].includes(normalized))throw new DomainValidationError("reserved_establishment","Nacional y Bravo ya están registrados con códigos estables.");
    const prior=await database.prepare("SELECT id FROM shopping_establishments WHERE owner_id=? AND normalized=?").bind(ownerId,normalized).first<Row>(),id=prior?String(prior.id):uid();
    const statement=prior?database.prepare("UPDATE shopping_establishments SET name=?,kind=?,active=?,updated_at=? WHERE id=? AND owner_id=?").bind(name,kind,body.active===false?0:1,at,id,ownerId):insert("shopping_establishments",{id,owner_id:ownerId,name,kind,normalized,active:body.active===false?0:1,created_at:at,updated_at:at});
    await database.batch([statement,await audit(ownerId,"shopping_establishment",id,"saved",{name,kind},at)]);return{id};
  }

  if (action === "shopping.branch.save") {
    const id=nullableText(body.id,"Sucursal",160)??uid(),establishment=str(body.establishmentCode,"Establecimiento",80,true),name=str(body.name,"Nombre de sucursal",160,true);
    if(!["national","bravo"].includes(establishment)){const store=await database.prepare("SELECT id FROM shopping_establishments WHERE owner_id=? AND normalized=? AND active=1").bind(ownerId,establishment).first<Row>();if(!store)throw new DomainReferenceError("El establecimiento no existe en el catálogo privado.");}
    const prior=await database.prepare("SELECT id FROM shopping_branches WHERE owner_id=? AND id=?").bind(ownerId,id).first<Row>();
    const fields={establishment_code:establishment,name,address:nullableText(body.address,"Dirección",300),opening_hours_json:JSON.stringify(body.openingHours??{}),special_hours_json:JSON.stringify(body.specialHours??[]),notes:str(body.notes,"Notas",2000),confirmation_status:body.confirmed===true?"confirmed":"unconfirmed",source:str(body.source,"Fuente",300),active:body.active===false?0:1};
    const statement=prior?database.prepare("UPDATE shopping_branches SET establishment_code=?,name=?,address=?,opening_hours_json=?,special_hours_json=?,notes=?,confirmation_status=?,source=?,active=?,updated_at=? WHERE owner_id=? AND id=?").bind(fields.establishment_code,fields.name,fields.address,fields.opening_hours_json,fields.special_hours_json,fields.notes,fields.confirmation_status,fields.source,fields.active,at,ownerId,id):insert("shopping_branches",{id,owner_id:ownerId,...fields,created_at:at,updated_at:at});
    await database.batch([statement,await audit(ownerId,"shopping_branch",id,"saved",{establishment,name},at)]);return{id};
  }

  if (action === "shopping.aisle.save") {
    const branchId=str(body.branchId,"Sucursal",160,true);await mustOwn("shopping_branches",branchId,ownerId);const id=nullableText(body.id,"Zona",160)??uid(),name=str(body.name,"Zona o pasillo",120,true);
    const prior=await database.prepare("SELECT id FROM shopping_aisles WHERE owner_id=? AND id=?").bind(ownerId,id).first<Row>(),orderIndex=Number(body.orderIndex)||0,notes=str(body.notes,"Notas",1000),active=body.active===false?0:1;
    const statement=prior?database.prepare("UPDATE shopping_aisles SET branch_id=?,name=?,order_index=?,notes=?,active=?,updated_at=? WHERE id=? AND owner_id=?").bind(branchId,name,orderIndex,notes,active,at,id,ownerId):insert("shopping_aisles",{id,owner_id:ownerId,branch_id:branchId,name,order_index:orderIndex,notes,active,created_at:at,updated_at:at});
    await database.batch([statement,await audit(ownerId,"shopping_aisle",id,"saved",{branchId,name},at)]);return{id};
  }

  if (action === "shopping.location.save") {
    const entityType=oneOf(body.entityType,["product","variant","presentation"],"Nivel del producto"),entityId=str(body.entityId,"Producto",160,true),branchId=str(body.branchId,"Sucursal",160,true),aisleId=nullableText(body.aisleId,"Zona",160);const table=({product:"shopping_products",variant:"shopping_variants",presentation:"shopping_presentations"} as Record<string,string>)[entityType];if(!table)throw new DomainValidationError("invalid_input","El nivel de ubicación no es válido.");await mustOwn(table,entityId,ownerId);await mustOwn("shopping_branches",branchId,ownerId);if(aisleId){const aisle=await database.prepare("SELECT branch_id FROM shopping_aisles WHERE id=? AND owner_id=?").bind(aisleId,ownerId).first<Row>();if(!aisle||String(aisle.branch_id)!==branchId)throw new DomainReferenceError("El pasillo no pertenece a la sucursal indicada.");}
    const prior=await database.prepare("SELECT id FROM shopping_locations WHERE owner_id=? AND entity_type=? AND entity_id=? AND branch_id=?").bind(ownerId,entityType,entityId,branchId).first<Row>(),id=prior?String(prior.id):uid();
    const statement=prior?database.prepare("UPDATE shopping_locations SET aisle_id=?,notes=?,updated_at=? WHERE owner_id=? AND id=?").bind(aisleId,str(body.notes,"Notas",1000),at,ownerId,id):insert("shopping_locations",{id,owner_id:ownerId,entity_type:entityType,entity_id:entityId,branch_id:branchId,aisle_id:aisleId,notes:str(body.notes,"Notas",1000),created_at:at,updated_at:at});await database.batch([statement,await audit(ownerId,"shopping_location",id,"saved",{entityType,entityId,branchId,aisleId},at)]);return{id};
  }

  if (action === "shopping.receipt.prepare") {
    const fingerprint=str(body.fingerprint,"Huella de factura",128,true),existing=await database.prepare("SELECT id FROM shopping_receipts WHERE owner_id=? AND fingerprint=?").bind(ownerId,fingerprint).first<Row>();if(existing)return{id:String(existing.id),duplicate:true};
    const sessionId=nullableText(body.sessionId,"Compra",160);if(sessionId)await session(sessionId);const id=uid(),lines=asList(body.lines);if(lines.length>200)throw new DomainValidationError("invalid_input","La factura supera el límite de líneas permitido.");
    const establishmentCode=nullableText(body.establishmentCode,"Establecimiento",80),branchId=nullableText(body.branchId,"Sucursal",160);await validateBranch(database,ownerId,establishmentCode,branchId);
    const statements=[insert("shopping_receipts",{id,owner_id:ownerId,session_id:sessionId,establishment_code:establishmentCode,branch_id:branchId,invoice_id:nullableText(body.invoiceId,"Número de factura",100),fingerprint,fingerprint_strength:oneOf(body.fingerprintStrength??"weak",["weak","medium","strong"],"Fuerza de huella"),status:"pending",occurred_on:nullableText(body.occurredOn,"Fecha",10),currency:str(body.currency||"DOP","Moneda",3,true),subtotal_minor:money(body.subtotalMinor,"Subtotal"),discount_minor:money(body.discountMinor,"Descuento"),tax_minor:money(body.taxMinor,"Impuestos"),total_minor:money(body.totalMinor,"Total facturado"),paid_total_minor:money(body.paidTotalMinor,"Total pagado"),source_name:str(body.sourceName,"Origen",120),created_at:at,updated_at:at})];
    for(const [index,line] of lines.entries()){const sourceText=str(line.sourceText,"Texto original",300,true),lineId=uid(),candidateIds=Array.isArray(line.candidateProductIds)?[...new Set(line.candidateProductIds.filter((x):x is string=>typeof x==="string"))].slice(0,10):[];for(const candidateId of candidateIds)await product(candidateId);statements.push(insert("shopping_receipt_lines",{id:lineId,owner_id:ownerId,receipt_id:id,session_item_id:null,line_number:index+1,source_text:sourceText,candidate_product_ids_json:JSON.stringify(candidateIds),confidence:oneOf(line.confidence??"none",["none","low","medium","high"],"Confianza"),matched_product_id:null,matched_variant_id:null,matched_presentation_id:null,resolution:"pending",quantity:nullableNumber(line.quantity,"Cantidad"),unit_price_minor:money(line.unitPriceMinor,"Precio unitario"),subtotal_minor:money(line.subtotalMinor,"Subtotal de línea"),discount_minor:money(line.discountMinor,"Descuento de línea"),tax_minor:money(line.taxMinor,"Impuesto de línea"),total_minor:money(line.totalMinor,"Total de línea"),created_at:at,updated_at:at}));}
    statements.push(await audit(ownerId,"shopping_receipt",id,"prepared",{lineCount:lines.length,sourceName:body.sourceName},at));await database.batch(statements);return{id,duplicate:false,lineCount:lines.length};
  }

  if (action === "shopping.receipt.line.resolve") {
    const id=str(body.id,"Línea",160,true),line=await database.prepare("SELECT * FROM shopping_receipt_lines WHERE id=? AND owner_id=?").bind(id,ownerId).first<Row>();if(!line)throw new DomainReferenceError("La línea no existe.");
    const productId=nullableText(body.productId,"Producto",160),requestedVariantId=nullableText(body.variantId,"Variante",160),presentationId=nullableText(body.presentationId,"Presentación",160),sessionItemId=nullableText(body.sessionItemId,"Artículo de compra",160);let variantId=requestedVariantId;
    if(presentationId&&!variantId){const presentation=await database.prepare("SELECT variant_id FROM shopping_presentations WHERE owner_id=? AND id=?").bind(ownerId,presentationId).first<Row>();if(!presentation)throw new DomainReferenceError("La presentación no existe en el catálogo privado.");variantId=String(presentation.variant_id);}
    const resolvedProductId=await validateSelection(database,ownerId,productId,variantId,presentationId);
    if(!productId||!presentationId)throw new DomainValidationError("ambiguous_match","Para confirmar una línea de factura se requiere producto y presentación comercial inequívocos.");
    let parentSessionId:string|null=null;const receipt=await database.prepare("SELECT session_id FROM shopping_receipts WHERE id=? AND owner_id=?").bind(line.receipt_id,ownerId).first<Row>();parentSessionId=receipt?.session_id==null?null:String(receipt.session_id);
    if(sessionItemId){const target=await database.prepare("SELECT session_id FROM shopping_session_items WHERE id=? AND owner_id=?").bind(sessionItemId,ownerId).first<Row>();if(!target||!parentSessionId||String(target.session_id)!==parentSessionId)throw new DomainReferenceError("El artículo seleccionado no pertenece a la compra de esta factura.");}
    await database.batch([database.prepare("UPDATE shopping_receipt_lines SET matched_product_id=?,matched_variant_id=?,matched_presentation_id=?,session_item_id=?,resolution='confirmed',confidence='high',updated_at=? WHERE id=? AND owner_id=?").bind(resolvedProductId,variantId,presentationId,sessionItemId,at,id,ownerId),await audit(ownerId,"shopping_receipt_line",id,"resolved",{productId:resolvedProductId,variantId,presentationId,sessionItemId,sourceText:line.source_text},at)]);return{id,resolution:"confirmed"};
  }

  if (action === "shopping.receipt.reconcile") {
    const receiptId=str(body.receiptId,"Factura",160,true),receipt=await database.prepare("SELECT * FROM shopping_receipts WHERE id=? AND owner_id=?").bind(receiptId,ownerId).first<Row>();if(!receipt)throw new DomainReferenceError("La factura no existe.");if(receipt.status==="reconciled")return{id:receiptId,duplicate:true,status:"reconciled"};
    const result=await database.prepare("SELECT * FROM shopping_receipt_lines WHERE receipt_id=? AND owner_id=? ORDER BY line_number").bind(receiptId,ownerId).all<Row>(),lines=result.results??[];if(!lines.length)throw new DomainValidationError("reconciliation_lines_required","La factura no contiene líneas para conciliar.");
    if(receipt.total_minor==null||lines.some((line)=>line.resolution!=="confirmed"||!line.matched_product_id||!line.matched_variant_id||!line.matched_presentation_id||line.quantity==null||Number(line.quantity)<=0))throw new DomainValidationError("reconciliation_incomplete","Confirma producto, variante, presentación y cantidad para cada línea antes de conciliar.");
    const tolerance=lines.length,headerTotal=Number(receipt.total_minor),allLineTotals=lines.every((line)=>line.total_minor!=null),hasHeaderBreakdown=receipt.subtotal_minor!=null&&receipt.discount_minor!=null&&receipt.tax_minor!=null,allLineBases=lines.every((line)=>line.subtotal_minor!=null&&line.discount_minor!=null);
    let reconciliationBasis:"line_totals"|"header_aggregate_tax",lineTotal:number,roundingDifference:number;
    if(allLineTotals){
      reconciliationBasis="line_totals";lineTotal=lines.reduce((sum,line)=>sum+Number(line.total_minor),0);roundingDifference=headerTotal-lineTotal;
      if(Math.abs(roundingDifference)>tolerance)throw new DomainValidationError("receipt_total_mismatch","La suma de líneas no coincide con el total facturado dentro de la tolerancia de redondeo.");
      if(hasHeaderBreakdown&&Math.abs(Number(receipt.subtotal_minor)-Number(receipt.discount_minor)+Number(receipt.tax_minor)-headerTotal)>tolerance)throw new DomainValidationError("receipt_header_mismatch","El subtotal, descuentos e impuestos del encabezado no concilian con el total de la factura.");
    }else if(hasHeaderBreakdown&&allLineBases){
      reconciliationBasis="header_aggregate_tax";const lineSubtotal=lines.reduce((sum,line)=>sum+Number(line.subtotal_minor),0),lineDiscount=lines.reduce((sum,line)=>sum+Number(line.discount_minor),0);lineTotal=headerTotal;roundingDifference=0;
      if(Math.abs(lineSubtotal-Number(receipt.subtotal_minor))>tolerance||Math.abs(lineDiscount-Number(receipt.discount_minor))>tolerance||Math.abs(Number(receipt.subtotal_minor)-Number(receipt.discount_minor)+Number(receipt.tax_minor)-headerTotal)>tolerance)throw new DomainValidationError("receipt_header_mismatch","Las líneas y los totales agregados de subtotal, descuento, impuesto y factura no concilian.");
    }else throw new DomainValidationError("reconciliation_incomplete","Completa los totales de las líneas o concilia el subtotal, descuento e impuesto agregados sin distribuirlos arbitrariamente.");
    let sessionId=receipt.session_id==null?null:String(receipt.session_id);if(sessionId)await session(sessionId);else sessionId=uid();
    const statements=[];const usedSessionItems=new Set<string>();
    if(receipt.session_id==null){statements.push(insert("shopping_sessions",{id:sessionId,owner_id:ownerId,list_id:null,status:"completed",establishment_code:receipt.establishment_code,branch_id:receipt.branch_id,started_at:receipt.occurred_on?`${receipt.occurred_on}T12:00:00.000Z`:at,completed_at:at,notes:"Compra importada de factura conciliada",created_at:at,updated_at:at}));statements.push(await audit(ownerId,"shopping_session",sessionId,"created_from_receipt",{receiptId},at));}
    for(const line of lines){
      const productId=String(line.matched_product_id),variantId=String(line.matched_variant_id),presentationId=String(line.matched_presentation_id);
      const catalog=await database.prepare("SELECT p.name product_name,b.name brand_name,v.name variant_name,v.recipient,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package FROM shopping_presentations pr JOIN shopping_variants v ON v.owner_id=pr.owner_id AND v.id=pr.variant_id JOIN shopping_products p ON p.owner_id=v.owner_id AND p.id=v.product_id LEFT JOIN shopping_brands b ON b.owner_id=v.owner_id AND b.id=v.brand_id WHERE pr.id=? AND pr.owner_id=?").bind(presentationId,ownerId).first<Row>();if(!catalog)throw new DomainReferenceError("La presentación confirmada ya no existe.");
      let sessionItemId=line.session_item_id==null?null:String(line.session_item_id);
      if(sessionItemId&&usedSessionItems.has(sessionItemId))throw new DomainValidationError("session_item_reused","Un artículo de la compra no puede conciliar dos líneas distintas de la misma factura.");
      if(!sessionItemId){const matches=await database.prepare("SELECT id FROM shopping_session_items WHERE owner_id=? AND session_id=? AND presentation_id=? AND id NOT IN (SELECT session_item_id FROM shopping_receipt_lines WHERE owner_id=? AND receipt_id=? AND session_item_id IS NOT NULL) ORDER BY created_at LIMIT 2").bind(ownerId,sessionId,presentationId,ownerId,receiptId).all<Row>();if((matches.results??[]).length>1)throw new DomainValidationError("session_line_ambiguous","La factura contiene una presentación que coincide con más de un artículo de la compra. Asocia la línea manualmente antes de conciliar.");if(matches.results?.length===1)sessionItemId=String(matches.results[0].id);}
      if(sessionItemId){const sessionLine=await database.prepare("SELECT id FROM shopping_session_items WHERE owner_id=? AND session_id=? AND id=?").bind(ownerId,sessionId,sessionItemId).first<Row>();if(!sessionLine)throw new DomainReferenceError("El artículo seleccionado no pertenece a esta compra.");usedSessionItems.add(sessionItemId);statements.push(database.prepare("UPDATE shopping_session_items SET product_id=?,variant_id=?,presentation_id=?,requested_name=?,observed_text=?,product_snapshot=?,brand_snapshot=?,variant_snapshot=?,recipient_snapshot=?,presentation_snapshot=?,purchased_quantity=?,status='purchased',actual_subtotal_minor=?,actual_discount_minor=?,actual_tax_minor=?,actual_total_minor=?,updated_at=? WHERE id=? AND owner_id=? AND session_id=?").bind(productId,variantId,presentationId,catalog.product_name,line.source_text,catalog.product_name,catalog.brand_name??"",catalog.variant_name??"",catalog.recipient??"",catalog.presentation_name??"",line.quantity,line.subtotal_minor,line.discount_minor,line.tax_minor,line.total_minor,at,sessionItemId,ownerId,sessionId));}
      else {const lineId=uid();statements.push(insert("shopping_session_items",{id:lineId,owner_id:ownerId,session_id:sessionId,list_item_id:null,product_id:productId,variant_id:variantId,presentation_id:presentationId,requested_name:String(catalog.product_name),observed_text:String(line.source_text),product_snapshot:String(catalog.product_name),brand_snapshot:String(catalog.brand_name??""),variant_snapshot:String(catalog.variant_name??""),recipient_snapshot:String(catalog.recipient??""),presentation_snapshot:String(catalog.presentation_name??""),planned_quantity:null,purchased_quantity:line.quantity,unit:null,status:"purchased",establishment_code:receipt.establishment_code,branch_id:receipt.branch_id,aisle_id:null,shelf_price_minor:line.unit_price_minor,currency:receipt.currency,tax_treatment:null,tax_rate_bps:null,tax_minor:null,discount_minor:null,total_estimate_minor:null,actual_subtotal_minor:line.subtotal_minor,actual_discount_minor:line.discount_minor,actual_tax_minor:line.tax_minor,actual_total_minor:line.total_minor,note:"Artículo agregado desde factura conciliada",created_at:at,updated_at:at}));}
      const quantity=Number(line.quantity),unitAmount=(value:unknown)=>value==null?null:Math.round(Number(value)/quantity);
      if(receipt.establishment_code&&receipt.occurred_on&&line.unit_price_minor!=null){
        const observationId=uid(),observedAt=`${receipt.occurred_on}T12:00:00.000Z`,shelfPrice=Number(line.unit_price_minor),taxMinor=unitAmount(line.tax_minor),discountMinor=unitAmount(line.discount_minor),totalMinor=unitAmount(line.total_minor);
        statements.push(database.prepare("INSERT INTO shopping_price_observations (id,owner_id,presentation_id,establishment_code,branch_id,observed_at,shelf_price_minor,currency,tax_treatment,tax_rate_bps,tax_minor,discount_minor,total_minor,promotion,conditions,source,status,valid_until,created_at) SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM shopping_price_observations WHERE owner_id=? AND presentation_id=? AND establishment_code=? AND branch_id IS ? AND substr(observed_at,1,10)=? AND shelf_price_minor=? AND currency=? AND tax_minor IS ? AND discount_minor IS ? AND total_minor IS ? AND status='confirmed')").bind(observationId,ownerId,presentationId,String(receipt.establishment_code),receipt.branch_id??null,observedAt,shelfPrice,String(receipt.currency),null,null,taxMinor,discountMinor,totalMinor,"",`Factura ${receipt.invoice_id??receiptId}; texto original: ${line.source_text}`,"receipt","confirmed",null,at,ownerId,presentationId,String(receipt.establishment_code),receipt.branch_id??null,String(receipt.occurred_on),shelfPrice,String(receipt.currency),taxMinor,discountMinor,totalMinor));
      }
    }
    statements.push(database.prepare("UPDATE shopping_receipts SET session_id=?,status='reconciled',updated_at=? WHERE id=? AND owner_id=?").bind(sessionId,at,receiptId,ownerId),await audit(ownerId,"shopping_receipt",receiptId,"reconciled",{lineCount:lines.length,receiptTotalMinor:headerTotal,lineTotalMinor:lineTotal,roundingDifferenceMinor:roundingDifference,reconciliationBasis,aggregateTaxUnallocated:reconciliationBasis==="header_aggregate_tax",sessionId,financeMovementCreated:false},at));await database.batch(statements);return{id:receiptId,status:"reconciled",sessionId,lineCount:lines.length,lineTotalMinor:lineTotal,roundingDifferenceMinor:roundingDifference,reconciliationBasis,aggregateTaxUnallocated:reconciliationBasis==="header_aggregate_tax"};
  }

  if (action === "shopping.receipt.link_transaction") {
    const receiptId=str(body.receiptId,"Factura",160,true),transactionId=str(body.transactionId,"Movimiento",160,true),receipt=await database.prepare("SELECT occurred_on,total_minor,currency FROM shopping_receipts WHERE id=? AND owner_id=?").bind(receiptId,ownerId).first<Row>();if(!receipt)throw new DomainReferenceError("La factura no existe.");if(!receipt.occurred_on||receipt.total_minor==null||Number(receipt.total_minor)<=0)throw new DomainValidationError("receipt_financial_reference_incomplete","La factura necesita fecha y total confirmados para vincular un gasto.");
    const tx=await database.prepare("SELECT t.id,t.type,t.status,t.amount_minor,t.occurred_on,t.voided_at,a.currency account_currency FROM finance_transactions t JOIN finance_accounts a ON a.id=t.account_id AND a.owner_id=t.owner_id WHERE t.id=? AND t.owner_id=?").bind(transactionId,ownerId).first<Row>();if(!tx||tx.type!=="expense"||tx.status!=="confirmed"||tx.voided_at)throw new DomainReferenceError("Solo se puede vincular un gasto confirmado y vigente del propietario.");if(String(tx.occurred_on)!==String(receipt.occurred_on))throw new DomainValidationError("transaction_date_mismatch","La fecha del gasto no coincide con la fecha de la factura.");if(String(tx.account_currency).toUpperCase()!==String(receipt.currency).toUpperCase())throw new DomainValidationError("currency_mismatch","La moneda de la cuenta no coincide con la moneda de la factura.");
    const duplicate=await database.prepare("SELECT id FROM shopping_finance_links WHERE owner_id=? AND transaction_id=?").bind(ownerId,transactionId).first<Row>();if(duplicate)throw new DomainValidationError("transaction_already_linked","Este movimiento ya está conciliado con una compra.");
    const linked=await database.prepare("SELECT COALESCE(SUM(amount_minor),0) total FROM shopping_finance_links WHERE owner_id=? AND receipt_id=?").bind(ownerId,receiptId).first<Row>();
    const amount=money(body.amountMinor,"Importe conciliado");if(amount===null||amount<=0||amount>Number(tx.amount_minor)||receipt?.total_minor==null||Number(linked?.total??0)+amount>Number(receipt.total_minor))throw new DomainValidationError("invalid_reconciliation_amount","El importe conciliado debe ser positivo, no superar el gasto confirmado ni exceder el total de la factura.");
    const id=uid();await database.batch([insert("shopping_finance_links",{id,owner_id:ownerId,receipt_id:receiptId,transaction_id:transactionId,amount_minor:amount,created_at:at}),await audit(ownerId,"shopping_finance_link",id,"linked_existing_expense",{receiptId,transactionId,amountMinor:amount,doesNotCreateMovement:true},at)]);return{id,transactionId,amountMinor:amount};
  }

  if (action === "shopping.import.commit") {
    const sourceKey=str(body.sourceKey,"Clave idempotente",120,true),lines=asList(body.items);if(lines.length>20)throw new DomainValidationError("invalid_input","La importación por propuesta admite hasta 20 productos base por lote; usa los lotes del resumen para respetar los límites de seguridad.");
    const normalizedInput=lines.map((line)=>({name:str(line.name,"Nombre original",160,true),sourceNames:Array.isArray(line.sourceNames)?[...new Set(line.sourceNames.map((x)=>str(x,"Nombre de origen",160,true)))].sort():[],aliases:Array.isArray(line.aliases)?[...new Set(line.aliases.map((x)=>str(x,"Alias de origen",160,true)))].sort():[],preferences:Array.isArray(line.preferences)?[...new Set(line.preferences.map((x)=>str(x,"Preferencia",80,true)))].sort():[],notes:str(line.notes,"Notas de importación",1000),variants:Array.isArray(line.variants)?line.variants.map((v)=>({name:str(v.name,"Variante",160,true),attributes:v.attributes&&typeof v.attributes==="object"&&!Array.isArray(v.attributes)?Object.fromEntries(Object.entries(v.attributes as Record<string,unknown>).map(([key,value])=>[str(key,"Atributo",60,true),str(value,"Valor del atributo",120,true)] as [string,string]).sort(([a],[b])=>a.localeCompare(b))):{}})).sort((a,b)=>normalizeShoppingText(a.name).localeCompare(normalizeShoppingText(b.name))):[]}));
    const sourceText=JSON.stringify(normalizedInput),hashBytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(sourceText)),inputHash=[...new Uint8Array(hashBytes)].map(x=>x.toString(16).padStart(2,"0")).join("");
    const existing=await database.prepare("SELECT * FROM shopping_import_batches WHERE owner_id=? AND source_key=?").bind(ownerId,sourceKey).first<Row>();if(existing){if(String(existing.input_hash)!==inputHash)throw new DomainValidationError("idempotency_key_conflict","La clave de importación ya existe con contenido distinto.");return{id:String(existing.id),duplicate:true,added:Number(existing.added_count),matched:Number(existing.matched_count),possibleDuplicates:Number(existing.duplicate_count)};}
    let added=0,matched=0,possibleDuplicates=0,createdVariants=0;const statements=[];const grouped=new Map<string,{name:string;aliases:Set<string>;preferences:Set<string>;notes:Set<string>;variants:Map<string,{name:string;attributes:Record<string,string>}>}>();
    for(const line of normalizedInput){const key=normalizeShoppingText(line.name),sourceAliases=line.sourceNames.filter((sourceName)=>sourceName!==line.name),prior=grouped.get(key);if(prior){possibleDuplicates++;for(const alias of [...line.aliases,...sourceAliases])prior.aliases.add(alias);for(const preference of line.preferences)prior.preferences.add(preference);if(line.notes)prior.notes.add(line.notes);for(const variant of line.variants)prior.variants.set(normalizeShoppingText(variant.name),variant);continue;}grouped.set(key,{name:line.name,aliases:new Set([...line.aliases,...sourceAliases]),preferences:new Set(line.preferences),notes:new Set(line.notes?[line.notes]:[]),variants:new Map(line.variants.map((variant)=>[normalizeShoppingText(variant.name),variant]))});}
    const linkTerm=async(entityType:"product"|"variant",entityId:string,kind:"alias"|"preference",term:string)=>{const normalized=normalizeShoppingText(term);if(!normalized)return;const found=await database.prepare("SELECT id FROM shopping_terms WHERE owner_id=? AND kind=? AND normalized=?").bind(ownerId,kind,normalized).first<Row>(),termId=found?String(found.id):uid();if(!found)statements.push(insert("shopping_terms",{id:termId,owner_id:ownerId,kind,term,normalized,created_at:at,updated_at:at}));const linked=await database.prepare("SELECT id FROM shopping_term_links WHERE owner_id=? AND term_id=? AND entity_type=? AND entity_id=?").bind(ownerId,termId,entityType,entityId).first<Row>();if(!linked)statements.push(insert("shopping_term_links",{id:uid(),owner_id:ownerId,term_id:termId,entity_type:entityType,entity_id:entityId,created_at:at}));};
    for(const entry of grouped.values()){
      if(normalizeShoppingText(entry.name)==="viveres")throw new DomainValidationError("import_group_not_product","«Víveres» es un encabezado; revisa y confirma sus productos componentes antes de importar.");
      const normalized=normalizeShoppingText(entry.name),found=await database.prepare("SELECT id FROM shopping_products WHERE owner_id=? AND normalized=?").bind(ownerId,normalized).first<Row>(),productId=found?String(found.id):uid();
      if(found)matched++;else{statements.push(insert("shopping_products",{id:productId,owner_id:ownerId,name:entry.name,normalized,category_id:null,notes:entry.notes.size?[...entry.notes].join("; "):"Importado sin especificaciones confirmadas",active:1,created_at:at,updated_at:at}));added++;}
      for(const alias of entry.aliases)await linkTerm("product",productId,"alias",alias);for(const preference of entry.preferences)await linkTerm("product",productId,"preference",preference);
      for(const variant of entry.variants.values()){
        const foundVariant=await database.prepare("SELECT id FROM shopping_variants WHERE owner_id=? AND product_id=? AND brand_id IS NULL AND name=? AND recipient IS NULL").bind(ownerId,productId,variant.name).first<Row>(),variantId=foundVariant?String(foundVariant.id):uid();
        if(!foundVariant){statements.push(insert("shopping_variants",{id:variantId,owner_id:ownerId,product_id:productId,brand_id:null,name:variant.name,recipient:null,attributes_json:JSON.stringify(variant.attributes),created_at:at,updated_at:at}));createdVariants++;}
      }
    }
    const batchId=uid();statements.push(insert("shopping_import_batches",{id:batchId,owner_id:ownerId,source_key:sourceKey,input_hash:inputHash,added_count:added,matched_count:matched,duplicate_count:possibleDuplicates,created_at:at}),await audit(ownerId,"shopping_import_batch",batchId,"imported",{sourceKey,inputHash,added,matched,possibleDuplicates,createdVariants,sourceLineCount:normalizedInput.length},at));await database.batch(statements);return{id:batchId,duplicate:false,added,matched,possibleDuplicates,createdVariants};
  }

  throw new DomainValidationError("unknown_shopping_action","Operación de compras no reconocida.");
}

export async function searchShoppingCandidates(database: { prepare: (sql:string)=>D1PreparedStatement }, ownerId: string, query: string) {
  const q=str(query,"Búsqueda",200,true),rows=await database.prepare("SELECT p.id product_id,p.name product_name,v.id variant_id,v.name variant_name,v.recipient,v.brand_id,b.name brand_name,pr.id presentation_id,pr.name presentation_name,pr.content_quantity,pr.content_unit,pr.units_per_package FROM shopping_products p LEFT JOIN shopping_variants v ON v.product_id=p.id AND v.owner_id=p.owner_id LEFT JOIN shopping_brands b ON b.id=v.brand_id AND b.owner_id=v.owner_id LEFT JOIN shopping_presentations pr ON pr.variant_id=v.id AND pr.owner_id=v.owner_id WHERE p.owner_id=? AND p.active=1 ORDER BY p.name LIMIT 500").bind(ownerId).all<Row>();
  const terms=await database.prepare("SELECT t.term,l.entity_type,l.entity_id FROM shopping_terms t JOIN shopping_term_links l ON l.term_id=t.id AND l.owner_id=t.owner_id WHERE t.owner_id=? ORDER BY t.term LIMIT 1000").bind(ownerId).all<Row>();
  const aliases=new Map<string,string[]>();for(const term of terms.results??[]){const key=`${term.entity_type}:${term.entity_id}`;aliases.set(key,[...(aliases.get(key)??[]),String(term.term)]);}
  const candidates=(rows.results??[]).map((row)=>{const names=[row.product_name,row.brand_name,row.variant_name,row.recipient,row.presentation_name,...(aliases.get(`product:${row.product_id}`)??[]),...(row.brand_id?aliases.get(`brand:${row.brand_id}`)??[]:[]),...(row.variant_id?aliases.get(`variant:${row.variant_id}`)??[]:[]),...(row.presentation_id?aliases.get(`presentation:${row.presentation_id}`)??[]:[])].filter(Boolean).map(String);const score=Math.max(fuzzyShoppingScore(q,names.join(" ")),...names.map((name)=>fuzzyShoppingScore(q,name)),0);return{...row,candidateLabels:names,score};}).filter((row)=>row.score>=0.3).sort((a,b)=>b.score-a.score).slice(0,15);
  return{query:q,candidates,requiresConfirmation:true};
}
