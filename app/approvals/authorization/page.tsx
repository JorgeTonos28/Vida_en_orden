"use client";
import { useEffect, useState } from "react";
import type { PublicKeyCredentialRequestOptionsJSON } from "@simplewebauthn/server";
import Link from "next/link";

const decode=(value:string)=>Uint8Array.from(atob(value.replaceAll("-","+").replaceAll("_","/")),character=>character.charCodeAt(0));
const encode=(value:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(value))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
type Authorization={authorizationId:string;authorizedAt:number;expiresAt:number;riskScope:string[];revoked:boolean}|null;
type State={maintenancePaused?:boolean;owner:string;csrfToken:string;productionConfigured:boolean;businessWritesGateEnabled:boolean;productionExecutionGateEnabled:boolean;releaseMatches:boolean;productionExecutionReady:boolean;authorizationCanBeRenewed:boolean;renewalRequired:boolean;businessWritesEnabled:boolean;temporaryAuthorizationActive:boolean;credentialConfigured:boolean;authorization:Authorization;durationMs:number};
type Challenge={publicKey:PublicKeyCredentialRequestOptionsJSON;scope:string[];durationMs:number};

export default function TemporaryAuthorizationPage(){
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("Cargando sesión del propietario…");
 useEffect(()=>{let cancelled=false;fetch("/api/mcp/authorization",{credentials:"same-origin",cache:"no-store"}).then(async response=>{const data=await response.json() as State&{message?:string};if(!response.ok)throw Error(data.message||"No disponible");if(!cancelled){setState(data);setMessage(!data.productionExecutionReady?"La configuración productiva no está lista para este release.":data.renewalRequired?"Se requiere una autorización WebAuthn nueva para el release actual.":"La autorización WebAuthn vigente está ligada al release actual.");}}).catch(error=>{if(!cancelled)setMessage(error instanceof Error?error.message:"No disponible");});return()=>{cancelled=true;};},[]);
 async function post<T>(body:unknown):Promise<T>{if(!state)throw Error("Sesión no cargada.");const response=await fetch("/api/mcp/authorization",{method:"POST",credentials:"same-origin",headers:{"content-type":"application/json","x-veo-csrf":state.csrfToken},body:JSON.stringify(body)});const data=await response.json() as T&{message?:string};if(!response.ok)throw Error(data.message||"No se actualizó la autorización.");return data;}
 async function authorize(){setBusy(true);setMessage("");try{if(!state?.authorizationCanBeRenewed||!state.credentialConfigured||!navigator.credentials)throw Error("La configuración productiva actual no permite iniciar WebAuthn o falta la credencial confiable.");const challenge=await post<Challenge>({action:"challenge"});const options=challenge.publicKey;const publicKey:PublicKeyCredentialRequestOptions={challenge:decode(options.challenge),rpId:options.rpId,timeout:options.timeout,userVerification:options.userVerification as UserVerificationRequirement,allowCredentials:options.allowCredentials?.map(credential=>({id:decode(credential.id),type:"public-key",transports:credential.transports as AuthenticatorTransport[]|undefined}))};const credential=await navigator.credentials.get({publicKey}) as PublicKeyCredential|null;if(!credential)throw Error("El autenticador no devolvió una firma.");const response=credential.response as AuthenticatorAssertionResponse;const proof={id:credential.id,rawId:encode(credential.rawId),type:credential.type,response:{authenticatorData:encode(response.authenticatorData),clientDataJSON:encode(response.clientDataJSON),signature:encode(response.signature),...(response.userHandle?{userHandle:encode(response.userHandle)}:{})},clientExtensionResults:credential.getClientExtensionResults()};const result=await post<{authorization:Authorization;temporaryAuthorizationActive:boolean;renewalRequired:boolean;productionExecutionReady:boolean;businessWritesEnabled:boolean}>({action:"grant",challenge:options.challenge,proof});setState({...state,authorization:result.authorization,temporaryAuthorizationActive:result.temporaryAuthorizationActive,renewalRequired:result.renewalRequired,productionExecutionReady:result.productionExecutionReady,businessWritesEnabled:result.businessWritesEnabled});setMessage("Autorización ligada al release actual, limitada a R1/R2 por cinco días. R3 mantiene WebAuthn individual por propuesta.");}catch(error){setMessage(error instanceof Error?error.message:"No se emitió la autorización.");}finally{setBusy(false);}}
 async function revoke(){if(!state?.authorization)return;setBusy(true);try{const result=await post<{temporaryAuthorizationActive:boolean;renewalRequired:boolean;businessWritesEnabled:boolean}>({action:"revoke",authorizationId:state.authorization.authorizationId});setState({...state,authorization:null,temporaryAuthorizationActive:result.temporaryAuthorizationActive,renewalRequired:result.renewalRequired,businessWritesEnabled:result.businessWritesEnabled});setMessage("Autorización revocada.");}catch(error){setMessage(error instanceof Error?error.message:"No se revocó.");}finally{setBusy(false);}}
 const expires=state?.authorization?.expiresAt;
 return <main className="mx-auto max-w-2xl space-y-5 p-6">
  <Link href="/" className="authorizationBack">Volver al resumen</Link>
  <h1 className="text-2xl font-semibold">Autorización temporal de Vida en Orden</h1>
  <p>Sesión autenticada: {state?.owner||"pendiente"}</p>
  <p>R1/R2 utilizan WebAuthn durante cinco días exactos. R3 requiere WebAuthn para cada propuesta dentro de su ventana de 60 segundos. El ejecutor revalida propietario, instalación, origen, release, catálogo, alcance y caducidad.</p>
  <section className="space-y-2 rounded border p-4" aria-label="Estado de autorización">
   <h2 className="font-semibold">Configuración global</h2>
   {state?.maintenancePaused&&<p>Modo mantenimiento. Puede renovar R1/R2; las escrituras de negocio siguen suspendidas.</p>}
   <p>Compuerta de escrituras de negocio: {state?.businessWritesGateEnabled?"abierta":"cerrada"}</p>
   <p>Compuerta de ejecución productiva: {state?.productionExecutionGateEnabled?"abierta":"cerrada"}</p>
   <p>El pin corresponde al release de este build: {state?.releaseMatches?"sí":"no"}</p>
   <p>Configuración lista para ejecutar: {state?.productionExecutionReady?"sí":"no"}</p>
  </section>
  <section className="space-y-2 rounded border p-4" aria-label="Autorización WebAuthn actual">
   <h2 className="font-semibold">Autorización R1/R2</h2>
   <p>Grant válido para el release actual: {state?.temporaryAuthorizationActive?"sí":"no"}</p>
   <p>Necesita renovar WebAuthn: {state?.renewalRequired?"sí":"no"}</p>
   <p>Escrituras R1/R2 disponibles ahora: {state?.businessWritesEnabled?"sí":"no"}</p>
   {expires&&<p>Vence: {new Date(expires).toLocaleString("es-DO")}</p>}
  </section>
  <p>R3 conserva aprobación WebAuthn individual por propuesta; el grant R1/R2 no autoriza una operación R3. La aprobación no se entrega al modelo como token.</p>
  <p role="status" aria-live="polite">{message}</p>
  <div className="flex gap-3">
   <button className="rounded bg-blue-700 px-4 py-2 text-white disabled:opacity-50" disabled={busy||!state?.authorizationCanBeRenewed||!state.credentialConfigured} onClick={authorize}>{busy?"Esperando autenticador…":state?.temporaryAuthorizationActive?"Renovar autorización por cinco días":"Autorizar R1/R2 durante cinco días"}</button>
   {!state?.maintenancePaused&&state?.temporaryAuthorizationActive&&state.authorization&&<button className="rounded border px-4 py-2 disabled:opacity-50" disabled={busy} onClick={revoke}>Revocar autorización</button>}
  </div>
 </main>;
}
