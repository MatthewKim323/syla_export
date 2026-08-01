import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @syla/core ships TypeScript source rather than a build artifact, so the
  // extension and the server stay on one definition of the academic model
  // without a build step between them.
  transpilePackages: ["@syla/core"],
};

export default nextConfig;
