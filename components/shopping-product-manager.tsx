"use client";

import { useMemo, useState, type FormEvent } from "react";
import type { ActionFn, AppData, ShoppingRecord } from "@/lib/app-types";
import { groupShoppingProducts, normalizeShoppingText, SHOPPING_CATEGORIES, SHOPPING_UNITS } from "@/lib/shopping-catalog";

const value=(row:ShoppingRecord,key:string,fallback="")=>row[key]==null?fallback:String(row[key]);
const money=(minor:number|null)=>minor===null?"Sin precio":(minor/100).toLocaleString("es-DO",{style:"currency",currency:"DOP",minimumFractionDigits:2,maximumFractionDigits:2});
const splitTerms=(text:string)=>[...new Set(text.split(/[;,\n]/).map((term)=>term.trim()).filter(Boolean))];
const today=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Santo_Domingo",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
const priceState=(row:ShoppingRecord,currentDate:string)=>value(row,"validUntil")?(value(row,"validUntil")>=currentDate?"vigente confirmada":"desactualizada"):"histórica · vigencia no confirmada";

export function ShoppingProductManager({data,act,onShowPrices,initialProductId=""}:{data:AppData;act:ActionFn;onShowPrices:(productId:string)=>void;initialProductId?:string}){
  const [search,setSearch]=useState(""),[categoryFilter,setCategoryFilter]=useState(""),[showArchived,setShowArchived]=useState(false);
  const [productId,setProductId]=useState(initialProductId),[variantId,setVariantId]=useState(""),[presentationId,setPresentationId]=useState("");
  const [name,setName]=useState(""),[categoryId,setCategoryId]=useState(""),[notes,setNotes]=useState(""),[active,setActive]=useState(true);
  const [brandName,setBrandName]=useState(""),[variantName,setVariantName]=useState(""),[recipient,setRecipient]=useState(""),[attributes,setAttributes]=useState("{}");
  const [presentationName,setPresentationName]=useState(""),[contentQuantity,setContentQuantity]=useState(""),[contentUnit,setContentUnit]=useState(""),[unitsPerPackage,setUnitsPerPackage]=useState(""),[barcode,setBarcode]=useState("");
  const [aliases,setAliases]=useState(""),[tags,setTags]=useState(""),[preferences,setPreferences]=useState("");
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const products=data.shopping.products,variants=data.shopping.variants,presentations=data.shopping.presentations,brands=data.shopping.brands;
  const categories=useMemo(()=>{const merged=new Map(SHOPPING_CATEGORIES.map((row)=>[row.id,{...row,active:true}]));for(const row of data.shopping.categories){const id=value(row,"id");if(id)merged.set(id,{id,name:value(row,"name",id),active:Number(row.active??1)===1,reserved:SHOPPING_CATEGORIES.find((category)=>category.id===id)?.reserved===true});}return [...merged.values()];},[data.shopping.categories]);
  const selectedProduct=products.find((row)=>value(row,"id")===productId);
  const productVariants=variants.filter((row)=>value(row,"productId")===productId);
  const variantPresentations=presentations.filter((row)=>value(row,"variantId")===variantId);
  const entityType=presentationId?"presentation":variantId?"variant":"product";
  const entityId=presentationId||variantId||productId;
  const selectionKey=`${initialProductId}\u0000${productId}\u0000${variantId}\u0000${presentationId}`;
  const [previousSelection,setPreviousSelection]=useState("");
  if(previousSelection!==selectionKey){
    setPreviousSelection(selectionKey);
    setError("");
    if(!selectedProduct){setName("");setCategoryId("");setNotes("");setActive(true);setBrandName("");setVariantName("");setRecipient("");setAttributes("{}");setPresentationName("");setContentQuantity("");setContentUnit("");setUnitsPerPackage("");setBarcode("");setAliases("");setTags("");setPreferences("");}
    else{
      setName(value(selectedProduct,"name"));setCategoryId(value(selectedProduct,"categoryId"));setNotes(value(selectedProduct,"notes"));setActive(Number(selectedProduct.active??1)===1);
      const option=productVariants.find((row)=>value(row,"id")===variantId),brand=brands.find((row)=>value(row,"id")===value(option??{},"brandId"));
      const presentation=presentations.find((row)=>value(row,"id")===presentationId);
      setBrandName(value(brand??{},"name"));setVariantName(value(option??{},"name"));setRecipient(value(option??{},"recipient"));setAttributes(typeof option?.attributesJson==="string"?option.attributesJson:"{}");
      setPresentationName(value(presentation??{},"name"));setContentQuantity(value(presentation??{},"contentQuantity"));setContentUnit(value(presentation??{},"contentUnit"));setUnitsPerPackage(value(presentation??{},"unitsPerPackage"));setBarcode(value(presentation??{},"barcode"));
      const getTerms=(kind:string)=>data.shopping.termLinks.filter((link)=>value(link,"entityType")===entityType&&value(link,"entityId")===entityId).map((link)=>data.shopping.terms.find((term)=>value(term,"id")===value(link,"termId")&&value(term,"kind")===kind)).filter(Boolean).map((term)=>value(term!,"term")).join("; ");
      setAliases(getTerms("alias"));setTags(getTerms("tag"));setPreferences(getTerms("preference"));
    }
  }

  const filteredProducts=products.filter((product)=>showArchived||Number(product.active??1)===1).filter((product)=>!categoryFilter||value(product,"categoryId")==categoryFilter).filter((product)=>{
    const id=value(product,"id"),optionVariants=variants.filter((row)=>value(row,"productId")===id),entityIds=new Set([id,...optionVariants.flatMap((row)=>[value(row,"id"),value(row,"brandId"),...presentations.filter((p)=>value(p,"variantId")===value(row,"id")).map((p)=>value(p,"id"))])]),termsForProduct=data.shopping.termLinks.filter((link)=>entityIds.has(value(link,"entityId"))).map((link)=>data.shopping.terms.find((term)=>value(term,"id")===value(link,"termId"))).filter(Boolean).map((term)=>value(term!,"term"));
    const commercial=[...optionVariants.flatMap((row)=>[value(row,"name"),value(row,"recipient"),value(brands.find((brand)=>value(brand,"id")===value(row,"brandId"))??{},"name"),...presentations.filter((p)=>value(p,"variantId")===value(row,"id")).flatMap((p)=>[value(p,"name"),value(p,"contentQuantity"),value(p,"contentUnit"),value(p,"barcode")])]),...termsForProduct].join(" ");
    return !search||normalizeShoppingText(`${value(product,"name")} ${value(product,"notes")} ${commercial}`).includes(normalizeShoppingText(search));
  });
  const groups=groupShoppingProducts(filteredProducts.map((row)=>({id:value(row,"id"),name:value(row,"name"),categoryId:value(row,"categoryId")||null,active:1})),categories);
  const selectProduct=(id:string)=>{setProductId(id);setVariantId("");setPresentationId("");};

  const save=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setError("");if(!name.trim())return;
    let parsedAttributes:Record<string,unknown>;
    try{const parsed=JSON.parse(attributes||"{}");if(!parsed||Array.isArray(parsed)||typeof parsed!=="object")throw new Error();parsedAttributes=parsed as Record<string,unknown>;}catch{setError("Los atributos de la variante deben ser un objeto JSON válido.");return;}
    const hasCommercialDetails=!!(variantId||brandName.trim()||variantName.trim()||recipient.trim()||presentationId||presentationName.trim()||contentQuantity||contentUnit||unitsPerPackage||barcode);
    setBusy(true);
    try{
      const payload:Record<string,unknown>={id:productId||undefined,name:name.trim(),categoryId:categoryId||null,notes:notes.trim(),active};
      if(hasCommercialDetails)Object.assign(payload,{variantId:variantId||undefined,brandName:brandName.trim()||null,variantName:variantName.trim()||null,recipient:recipient.trim()||null,attributes:parsedAttributes,presentationId:presentationId||undefined,presentationName:presentationName.trim()||null,contentQuantity:contentQuantity===""?null:Number(contentQuantity),contentUnit:contentUnit||null,unitsPerPackage:unitsPerPackage===""?null:Number(unitsPerPackage),barcode:barcode.trim()||null});
      const saved=await act("shopping.product.save",payload);
      const savedProductId=saved?.id||productId;if(!savedProductId)throw new Error("No se recibió el identificador del producto guardado.");
      const savedVariantId=saved?.variantId||variantId,savedPresentationId=saved?.presentationId||presentationId;
      const savedEntityType=savedPresentationId?"presentation":savedVariantId?"variant":"product",savedEntityId=savedPresentationId||savedVariantId||savedProductId;
      for(const [kind,terms] of [["alias",splitTerms(aliases)],["tag",splitTerms(tags)],["preference",splitTerms(preferences)]] as const)await act("shopping.term.replace",{entityType:savedEntityType,entityId:savedEntityId,kind,terms});
      setProductId(savedProductId);setVariantId(savedVariantId||"");setPresentationId(savedPresentationId||"");
    }catch(cause){setError(cause instanceof Error?cause.message:"No se pudo guardar el producto.");}finally{setBusy(false);}
  };

  const cancelEdit=()=>{setProductId("");setVariantId("");setPresentationId("");setError("");};
  const latestPrice=(presentationIdValue:string)=>data.shopping.priceObservations.filter((row)=>value(row,"presentationId")===presentationIdValue&&value(row,"currency","DOP")==="DOP"&&value(row,"status")==="confirmed"&&value(row,"observedAt").slice(0,10)<=today()).sort((a,b)=>value(b,"observedAt").localeCompare(value(a,"observedAt")))[0];

  return <div className="shoppingProductManager">
    <div className="shoppingProductManagerIntro"><div><h3>Catálogo de productos</h3><p>Administra productos generales y sus opciones en la secuencia producto → marca o variante → presentación → historial de precios. Marca, tamaño, unidad y código de barras pueden quedar vacíos.</p></div><button type="button" className="primary" onClick={cancelEdit}>Crear producto</button></div>
    <div className="shoppingProductFilters"><label>Buscar productos, marcas o alias<input value={search} onChange={(event)=>setSearch(event.target.value)} placeholder="Nombre, marca, presentación, preferencia…"/></label><label>Categoría<select value={categoryFilter} onChange={(event)=>setCategoryFilter(event.target.value)}><option value="">Todas las categorías</option>{categories.map((row)=><option key={row.id} value={row.id}>{row.name}{!row.active?" · archivada":""}</option>)}</select></label><label className="shoppingCheck"><input type="checkbox" checked={showArchived} onChange={(event)=>setShowArchived(event.target.checked)}/> Incluir productos archivados</label></div>
    <div className="shoppingProductManagerLayout">
      <div className="shoppingManagedProducts" aria-label="Productos agrupados por categoría">{groups.length===0?<p className="shoppingEmptyHint">No hay productos que coincidan con estos filtros.</p>:groups.map((group)=><section className="shoppingManagedProductGroup" key={group.id}><h4>{group.name}<span>{group.products.length}</span></h4>{group.products.map((product)=>{const row=products.find((item)=>value(item,"id")===product.id)!;const options=variants.filter((variant)=>value(variant,"productId")===product.id);const presentationRows=presentations.filter((presentation)=>options.some((variant)=>value(variant,"id")===value(presentation,"variantId")));const latest=presentationRows.length===1?latestPrice(value(presentationRows[0],"id")):null;const branch=latest?data.shopping.branches.find((item)=>value(item,"id")===value(latest,"branchId")):undefined;const store=latest?String(data.shopping.establishments.find((item)=>value(item,"normalized")===value(latest,"establishmentCode"))?.name||({national:"Nacional",bravo:"Bravo"} as Record<string,string>)[value(latest,"establishmentCode")]||value(latest,"establishmentCode")):"";return <article key={product.id} className={`shoppingManagedProduct${productId===product.id?" selected":""}`}><div><b>{product.name}</b><small>{options.length?`${options.length} variante${options.length===1?"":"s"} · ${presentationRows.length} presentación${presentationRows.length===1?"":"es"}`:"Sin opciones comerciales registradas"}</small>{latest?<small>Última observación única: {money(Number(latest.shelfPriceMinor))} · {store}{branch?` / ${value(branch,"name")}`:" / sucursal no identificada"} · {value(latest,"observedAt").slice(0,10)} · {priceState(latest,today())}</small>:presentationRows.length>1?<small>Varios tamaños: los precios se consultan por presentación</small>:<small>No hay precio observado para una presentación específica</small>}{Number(row.active??1)!==1&&<small className="shoppingArchivedLabel">Archivado</small>}</div><div><button type="button" className="secondary" onClick={()=>onShowPrices(value(row,"id"))}>Precios</button><button type="button" className="secondary" onClick={()=>selectProduct(value(row,"id"))}>Editar</button></div></article>;})}</section>)}</div>
      <form className="shoppingProductEditor" onSubmit={save}>
        <div className="shoppingProductEditorHead"><h3>{productId?"Editar producto":"Nuevo producto"}</h3>{productId&&<button type="button" className="secondary" onClick={cancelEdit}>Nuevo</button>}</div>
        <label>Nombre del producto<input required value={name} onChange={(event)=>setName(event.target.value)} maxLength={160}/></label>
        <label>Categoría<select value={categoryId} onChange={(event)=>setCategoryId(event.target.value)}><option value="">Sin clasificar</option>{categories.map((row)=><option key={row.id} value={row.id} disabled={!row.active&&row.id!==categoryId}>{row.name}{row.reserved?" · reservada":""}{!row.active?" · archivada":""}</option>)}</select></label>
        <label>Notas<textarea value={notes} onChange={(event)=>setNotes(event.target.value)} maxLength={2000} rows={3}/></label>
        <label className="shoppingCheck"><input type="checkbox" checked={active} onChange={(event)=>setActive(event.target.checked)}/> Producto activo</label>
        <fieldset><legend>Marca y variante</legend>{productId&&<label>Variante existente<select value={variantId} onChange={(event)=>{setVariantId(event.target.value);setPresentationId("");}}><option value="">Crear variante o dejar sin variante</option>{productVariants.map((row)=>{const brand=brands.find((candidate)=>value(candidate,"id")===value(row,"brandId"));return <option key={value(row,"id")} value={value(row,"id")}>{[value(brand??{},"name"),value(row,"name"),value(row,"recipient")].filter(Boolean).join(" · ")||"Variante sin nombre"}</option>;})}</select></label>}<div className="shoppingFormGrid"><label>Marca<input value={brandName} onChange={(event)=>setBrandName(event.target.value)} placeholder="Opcional" maxLength={120}/></label><label>Variante / línea comercial<input value={variantName} onChange={(event)=>setVariantName(event.target.value)} placeholder="Sabor, color, tipo…" maxLength={160}/></label><label>Preferencia o destinatario<input value={recipient} onChange={(event)=>setRecipient(event.target.value)} placeholder="Opcional" maxLength={80}/></label><label className="shoppingWideField">Atributos adicionales (JSON)<textarea value={attributes} onChange={(event)=>setAttributes(event.target.value)} rows={2} placeholder="{}"/></label></div></fieldset>
        <fieldset><legend>Presentación</legend>{variantId&&<label>Presentación existente<select value={presentationId} onChange={(event)=>setPresentationId(event.target.value)}><option value="">Crear presentación o dejar sin definir</option>{variantPresentations.map((row)=><option key={value(row,"id")} value={value(row,"id")}>{[value(row,"name"),value(row,"contentQuantity"),value(row,"contentUnit"),Number(row.unitsPerPackage)>1?`${value(row,"unitsPerPackage")} por empaque`:""].filter(Boolean).join(" · ")||"Presentación sin medidas"}</option>)}</select></label>}<div className="shoppingFormGrid"><label>Nombre de presentación<input value={presentationName} onChange={(event)=>setPresentationName(event.target.value)} placeholder="Opcional" maxLength={160}/></label><label>Cantidad o tamaño<input type="number" min="0" step="any" value={contentQuantity} onChange={(event)=>setContentQuantity(event.target.value)} placeholder="Desconocido"/></label><label>Unidad de medida<select value={contentUnit} onChange={(event)=>setContentUnit(event.target.value)}><option value="">Desconocida</option>{SHOPPING_UNITS.map((unit)=> <option value={unit} key={unit}>{unit}</option>)}</select></label><label>Unidades por paquete<input type="number" min="0" step="any" value={unitsPerPackage} onChange={(event)=>setUnitsPerPackage(event.target.value)} placeholder="Opcional"/></label><label className="shoppingWideField">Código de barras (opcional)<input value={barcode} onChange={(event)=>setBarcode(event.target.value)} maxLength={80} placeholder="Puede quedar vacío"/></label></div></fieldset>
        <fieldset><legend>Alias, etiquetas y preferencias</legend><p>Se asocian al nivel seleccionado: producto, variante o presentación.</p><label>Alias<input value={aliases} onChange={(event)=>setAliases(event.target.value)} placeholder="Separados por punto y coma" maxLength={2000}/></label><label>Etiquetas<input value={tags} onChange={(event)=>setTags(event.target.value)} placeholder="Separadas por punto y coma" maxLength={2000}/></label><label>Preferencias<input value={preferences} onChange={(event)=>setPreferences(event.target.value)} placeholder="Separadas por punto y coma" maxLength={2000}/></label></fieldset>
        {error&&<p className="shoppingFormError" role="alert">{error}</p>}<div className="shoppingEditorActions">{productId&&<button type="button" className="secondary" onClick={()=>onShowPrices(productId)}>Ver historial de precios</button>}<button type="submit" className="primary" disabled={busy}>{busy?"Guardando…":productId?"Guardar cambios":"Crear producto"}</button></div>
      </form>
    </div>
  </div>;
}
