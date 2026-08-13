<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Brand

Syla has two colours and they do different jobs. Never hardcode either: use the
tokens, `text-accent` / `bg-accent` / `border-accent` / `bg-brand`.

**Navy #061A3B is the mark.** The drawn lockup and the app icon, and nothing
else. It is the oldest decision in the system and it stays. Available as
`--color-brand` for the rare surface that needs the brand blue itself.

**Indigo #5B5BD6 is the accent.** Every coloured thing in the interface: fills,
borders, focus rings, icons, chips, links.

Navy used to be both, and it could only ever be one. Against the ink we set
text in it measures **1.02:1** — the same colour to the eye — so an inline link
in navy was indistinguishable from the sentence around it, every button read as
black, and the system carried a second lifted navy purely to make interactive
text possible. Indigo is **5.10:1** on paper and **3.27:1** against ink, so one
value can be a fill and a link.

- **Fills, borders, focus rings, icons** use `accent` (#5B5BD6). White sits on
  it at 5.37:1.
- **Interactive text** uses `accent-ink` (#4A4AC9) at 6.41:1 on paper, because
  text needs more contrast than a fill does. Links are
  `text-accent-ink hover:text-accent`: they *light up* into the brand colour on
  hover. This inverts the old rule, which had links deepen, and it inverts for
  a reason — under navy the lighter value was a washed-out mid blue and
  brightening read as going away. Indigo is the brand colour itself, so
  arriving at it reads as activating.
- **Tinted surfaces** use `accent-soft` (#EDEDFA), which carries `accent` at
  4.63:1.

On a near-black ground indigo drops to 3.30:1, so dark mode and the dark band
both lift it to **#8F8FF0**, and `on-accent` flips to a dark ink because white
on a light indigo is unreadable.

The six course hues in `packages/core/src/palette.ts` are deliberately not
brand colours. They are a categorical palette whose whole job is telling
courses apart, and pulling them toward the accent would make them identical.

The six course hues in `packages/core/src/palette.ts` are deliberately not
brand colours. They are a categorical palette whose whole job is telling
courses apart, and pulling them toward navy would make them identical.
