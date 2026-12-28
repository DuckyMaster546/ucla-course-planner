import type { NextConfig } from "next";
import path from "node:path";

const nextConfig: NextConfig = {
  transpilePackages: ["@ucla-course-planner/core"],
  webpack: (config) => {
    // packages/mcp-server uses NodeNext-style "./x.js" specifiers for .ts files.
    config.resolve.extensionAlias = {
      ...(config.resolve.extensionAlias ?? {}),
      ".js": [".ts", ".tsx", ".js"],
    };
    return config;
  },
  // Monorepo: trace files from the repo root so the MCP route's catalog JSON
  // (read from data/ucla at runtime) ships with the serverless function.
  outputFileTracingRoot: path.join(__dirname, "../.."),
  outputFileTracingIncludes: {
    "/mcp": ["../../data/ucla/**/*.json"],
  },
  async headers() {
    return [
      {
        // The service worker must never be served stale, or clients would
        // keep running an old caching strategy after a deploy.
        source: "/sw.js",
        headers: [
          { key: "Content-Type", value: "application/javascript; charset=utf-8" },
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
          { key: "Service-Worker-Allowed", value: "/" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          { key: "Content-Type", value: "application/manifest+json; charset=utf-8" },
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
    ];
  },
};

export default nextConfig;
