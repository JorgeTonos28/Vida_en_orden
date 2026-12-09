import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ShoppingModule } from "../components/shopping-module.tsx";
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
