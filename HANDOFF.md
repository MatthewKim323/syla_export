# HANDOFF

Current release state lives in `docs/LAUNCH_V1.md`. Read that first.

Syla v1 is deliberately narrow: Canvas is the academic source, ChatGPT is the
assistant surface, and Stripe owns subscription management. Claude, Gmail,
Google Drive, Google Calendar, and generated lecture notes are not part of the
public v1 promise even where experimental code remains in the repository.

The canonical public origin is `https://usesyla.app` and the support contact is
`founder@usesyla.app`.

Before release, run:

```bash
pnpm lint
pnpm typecheck
pnpm --filter web eval:ci
pnpm build
pnpm --filter web preflight --base=https://usesyla.app --i-know
```

The automated suite does not replace the real Chrome, Canvas, ChatGPT, and
Stripe walkthrough in `docs/PREFLIGHT.md`.
