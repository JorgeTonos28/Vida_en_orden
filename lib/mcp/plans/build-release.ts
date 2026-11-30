declare const __MCP_BUILD_RELEASE_ID__: unknown;

export function parseMcpBuildReleaseId(value: unknown): string | null {
  return typeof value === "string" && /^[a-f0-9]{40}$/.test(value) ? value : null;
}

const injectedReleaseId =
  typeof __MCP_BUILD_RELEASE_ID__ === "undefined" ? null : __MCP_BUILD_RELEASE_ID__;

export const MCP_BUILD_RELEASE_ID = parseMcpBuildReleaseId(injectedReleaseId);
