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

/** Bind authorization to the actual installation, including outside Sites. */
export function runtimeInstallationId(environment: { MCP_SITE_PROJECT_ID?: unknown; VEO_INSTALLATION_ID?: unknown }): string {
  if (environment.VEO_INSTALLATION_ID !== undefined) {
    if (environment.MCP_SITE_PROJECT_ID !== undefined || typeof environment.VEO_INSTALLATION_ID !== "string" ||
        !/^veo_[a-f0-9]{32}$/.test(environment.VEO_INSTALLATION_ID)) {
      throw new Error("The private installation identity is unavailable or invalid.");
    }
    return environment.VEO_INSTALLATION_ID;
  }
  return runtimeSiteProjectId(environment);
}
