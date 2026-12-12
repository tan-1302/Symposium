import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  // The repository keeps its own AGENTS.md; stop `next dev`/`next build` from
  // appending generated agent sections to it.
  agentRules: false,
  experimental: {
    agentUpgrade: false,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
