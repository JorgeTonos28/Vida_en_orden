/** Resolve the private Sites identity at runtime; never bundle hosting.json into Worker code. */
export function runtimeSiteProjectId(environment: { MCP_SITE_PROJECT_ID?: unknown }): string {
  const projectId = typeof environment.MCP_SITE_PROJECT_ID === "string"
    ? environment.MCP_SITE_PROJECT_ID
    : "";
  if (!/^appgprj_[A-Za-z0-9_-]{20,100}$/.test(projectId)) {
    throw new Error("The private Site project identity is unavailable or invalid.");
  }
  return projectId;
}
