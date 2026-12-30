import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  ...(process.env.VEO_NODE_POC === "1" || process.env.VEO_NODE_BUILD === "1" ? {
    experimental: { cpus: 2 },
    webpack(config, { webpack }) {
      config.plugins.push(new webpack.NormalModuleReplacementPlugin(
        /^cloudflare:workers$/,
        path.resolve(process.cwd(), "platform/node/workers-env.ts"),
      ));
      // A local experiment never inherits a production release authorization.
      config.plugins.push(new webpack.DefinePlugin({ __MCP_BUILD_RELEASE_ID__: "null" }));
      return config;
    },
  } : {}),
};

export default nextConfig;
