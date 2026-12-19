import type { AppData } from "../app-types";

export type PrivacySettings = {
  appLockEnabled: boolean; financeLockEnabled: boolean; appIdleMinutes: number; financeIdleMinutes: number;
  appLockOnBackground: boolean; financeLockOnBackground: boolean;
};
export type PrivacyStatus = {
  settings: PrivacySettings; appUnlocked: boolean; financeUnlocked: boolean; appLocked: boolean; financeLocked: boolean;
  credentialCount: number; privacyReady: boolean; schemaReady: boolean; csrfToken: string;
  recoveryCodesRemaining: number;
  authenticators: Array<{ credentialId: string; nickname: string; createdAt: number; lastUsedAt: number | null }>;
};
export type PrivacyOptions = { challenge: string; publicKey: PublicKeyCredentialRequestOptionsJSON };
export type PublicKeyCredentialRequestOptionsJSON = Omit<PublicKeyCredentialRequestOptions, "challenge" | "allowCredentials"> & {
  challenge: string; allowCredentials?: Array<Omit<PublicKeyCredentialDescriptor, "id"> & { id: string }>;
};
export type PublicKeyCredentialCreationOptionsJSON = Omit<PublicKeyCredentialCreationOptions, "challenge" | "user" | "excludeCredentials"> & {
  challenge: string; user: Omit<PublicKeyCredentialUserEntity, "id"> & { id: string };
  excludeCredentials?: Array<Omit<PublicKeyCredentialDescriptor, "id"> & { id: string }>;
};
export function decodeBase64url(value: string): ArrayBuffer {
  const normalized = value.replaceAll("-", "+").replaceAll("_", "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return bytes.buffer;
}
export function encodeBase64url(value: ArrayBuffer): string {
  let binary = "";
  for (const byte of new Uint8Array(value)) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
export async function fetchPrivacyStatus(): Promise<PrivacyStatus> {
  const response = await fetch("/api/privacy", { cache: "no-store", credentials: "same-origin" });
  const result = await response.json() as PrivacyStatus & { error?: string; message?: string };
  if (!response.ok) throw new Error(result.message || result.error || "No se pudo comprobar la privacidad.");
  return result;
}
export async function privacyCommand<T = Record<string, unknown>>(csrfToken: string, body: Record<string, unknown>, options: { keepalive?: boolean } = {}): Promise<T> {
  const response = await fetch("/api/privacy", {
    method: "POST", cache: "no-store", credentials: "same-origin",
    headers: { "content-type": "application/json", "x-veo-csrf": csrfToken }, body: JSON.stringify(body), keepalive: options.keepalive,
  });
  const result = await response.json() as T & { error?: string; message?: string };
  if (!response.ok) throw new Error(result.message || result.error || "No se pudo aplicar el cambio de privacidad.");
  return result;
}
export async function fetchAppState(options: { appOpen?: boolean } = {}): Promise<AppData> {
  const response = await fetch(`/api/state${options.appOpen ? "?app_open=1" : ""}`, { cache: "no-store", credentials: "same-origin" });
  const result = await response.json() as AppData & { error?: string; message?: string };
  if (!response.ok) throw new Error(result.message || result.error || "No se pudieron cargar los datos.");
  return result;
}
function requestOptions(options: PublicKeyCredentialRequestOptionsJSON): PublicKeyCredentialRequestOptions {
  return {
    ...options, challenge: decodeBase64url(options.challenge),
    allowCredentials: options.allowCredentials?.map(item => ({ ...item, type: "public-key", id: decodeBase64url(item.id) })),
  };
}
function creationOptions(options: PublicKeyCredentialCreationOptionsJSON): PublicKeyCredentialCreationOptions {
  return {
    ...options, challenge: decodeBase64url(options.challenge), user: { ...options.user, id: decodeBase64url(options.user.id) },
    excludeCredentials: options.excludeCredentials?.map(item => ({ ...item, type: "public-key", id: decodeBase64url(item.id) })),
  };
}
function assertionProof(credential: PublicKeyCredential): Record<string, unknown> {
  const response = credential.response as AuthenticatorAssertionResponse;
  return {
    id: credential.id, rawId: encodeBase64url(credential.rawId), type: credential.type,
    response: { authenticatorData: encodeBase64url(response.authenticatorData), clientDataJSON: encodeBase64url(response.clientDataJSON), signature: encodeBase64url(response.signature), ...(response.userHandle ? { userHandle: encodeBase64url(response.userHandle) } : {}) },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}
export async function getAssertion(options: PublicKeyCredentialRequestOptionsJSON): Promise<Record<string, unknown>> {
  if (!navigator.credentials?.get) throw new Error("Este navegador no ofrece WebAuthn. Usa un dispositivo con autenticador compatible o una llave de seguridad.");
  const credential = await navigator.credentials.get({ publicKey: requestOptions(options) }) as PublicKeyCredential | null;
  if (!credential) throw new Error("La verificación no fue completada.");
  return assertionProof(credential);
}
export async function createAuthenticator(options: PublicKeyCredentialCreationOptionsJSON): Promise<Record<string, unknown>> {
  if (!navigator.credentials?.create) throw new Error("Este navegador no ofrece WebAuthn. Usa un dispositivo con autenticador compatible o una llave de seguridad.");
  const credential = await navigator.credentials.create({ publicKey: creationOptions(options) }) as PublicKeyCredential | null;
  if (!credential) throw new Error("El registro no fue completado.");
  const response = credential.response as AuthenticatorAttestationResponse;
  return {
    id: credential.id, rawId: encodeBase64url(credential.rawId), type: credential.type,
    response: { clientDataJSON: encodeBase64url(response.clientDataJSON), attestationObject: encodeBase64url(response.attestationObject), transports: response.getTransports?.() || [] },
    clientExtensionResults: credential.getClientExtensionResults(),
  };
}
