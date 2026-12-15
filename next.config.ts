import path from "node:path";

import type { NextConfig } from "next";

const projectRoot = path.resolve(__dirname);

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
  // A package-lock.json exists in the parent directory outside this Git
  // repository. Pin the application root so Turbopack does not infer a
  // workspace root above the repository.
  outputFileTracingRoot: projectRoot,
  turbopack: {
    root: projectRoot,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

