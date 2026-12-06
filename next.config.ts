import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Lets the Playwright run use its own build dir next to a running `next dev`.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  /* config options here */
  experimental: {
    agentFeedback: true,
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
