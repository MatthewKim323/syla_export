import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // @syla/core ships TypeScript source rather than a build artifact, so the
  // extension and the server stay on one definition of the academic model
  // without a build step between them.
  transpilePackages: ["@syla/core"],
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
          /*
           * Two content-security policies, on purpose.
           *
           * The enforced one carries only directives that cannot break a Next
           * app: no plugins, no rebasing, no framing, forms post home. The
           * aspirational one — scripts and styles from self — runs report-only,
           * because the App Router injects inline bootstrap scripts that need
           * nonce plumbing before it can be enforced. Violations land at
           * /api/csp-report, so the day that work happens it starts from data
           * rather than from hope.
           */
          {
            key: "Content-Security-Policy",
            value:
              "object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
          },
          { key: "Reporting-Endpoints", value: 'csp="/api/csp-report"' },
          {
            key: "Content-Security-Policy-Report-Only",
            value:
              "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
              "img-src 'self' data: blob:; font-src 'self' data:; " +
              "connect-src 'self' https://*.supabase.co; frame-src 'none'; " +
              "report-uri /api/csp-report; report-to csp",
          },
        ],
      },
    ];
  },
};

export default nextConfig;
