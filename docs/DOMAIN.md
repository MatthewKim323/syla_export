# usesyla.app

`usesyla.app` is Syla's canonical origin for the landing page, dashboard, API,
OAuth endpoints, MCP endpoint, extension, web-store listing, and privacy policy.
`www.usesyla.app` redirects to the apex domain.

## Application

Vercel production must contain:

```text
NEXT_PUBLIC_SITE_URL=https://usesyla.app
```

Absolute metadata falls back to the same origin, but the environment variable
keeps previews explicit and makes the production contract visible in config.

## Extension

The development manifest also contains localhost. `apps/extension/build.sh`
removes every non-HTTPS host before packaging and pins the shipping API to:

```text
https://usesyla.app
```

The Chrome Web Store homepage and privacy-policy fields use the same origin.

## Support

Product, privacy, billing, and store-review contact:

```text
founder@usesyla.app
```

Do not introduce a dashboard subdomain. One origin keeps cookies, OAuth
redirects, MCP URLs, extension permissions, and user-facing links aligned.
