<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Brand

Syla's colour is navy **#061A3B**. It is the one fixed point in the design
system and everything else is derived from it. Never introduce another brand
blue, and never hardcode it: use `--color-accent`, or `text-accent` /
`bg-accent` / `border-accent`.

It cannot do every job. Measured against the ink we set text in, navy is
**1.07:1** — the same colour to the eye. So:

- **Fills, borders, focus rings, icons, marks** use `accent`, the navy itself.
- **Anything that must read as interactive text** (inline links, hover states)
  uses `accent-ink` (#1B4A8F), a lifted navy at 2.13:1 against ink. Links are
  `text-accent-ink hover:text-accent`: the hover *deepens* into the brand.
  Writing it the other way round makes a link get lighter on hover, which
  reads as going away.
- **Tinted surfaces** use `accent-soft` (#E2E9F4), which carries `accent-ink`
  at 9.3:1.

On dark grounds the navy disappears, so the ChatGPT widget's dark theme keeps
a lifted tone (#86A9E8) rather than inheriting the brand.

The six course hues in `packages/core/src/palette.ts` are deliberately not
brand colours. They are a categorical palette whose whole job is telling
courses apart, and pulling them toward navy would make them identical.
