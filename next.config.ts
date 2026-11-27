import type { NextConfig } from "next";

const exporting = process.env.WITNESS_EXPORT === "1";
const basePath = process.env.WITNESS_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  ...(exporting ? { output: "export" as const, trailingSlash: true } : {}),
  ...(basePath ? { basePath } : {}),
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  allowedDevOrigins: ["127.0.0.1"],
  cacheComponents: !exporting,
  partialPrefetching: !exporting,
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
