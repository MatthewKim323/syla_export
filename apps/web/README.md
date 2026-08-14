# web

Syla's control plane, MCP server, and ingestion API. One Next.js app on
Vercel; `docs/PLAN.md` at the repo root explains why each plane exists and
`apps/web/AGENTS.md` carries the brand rules.

```bash
pnpm dev                # local server against .env.local
pnpm build && pnpm start
pnpm lint
pnpm eval:ci            # offline suite, runs in CI
pnpm eval               # live retrieval eval vs committed baseline
pnpm eval:ablation      # what each retrieval stage is worth
pnpm loadtest           # concurrent-traffic lab against a local prod build
pnpm preflight -- --base=https://usesyla.app --i-know   # 52 release checks
```

The eval and preflight suites are the contract: `evals/README.md` describes
the retrieval lab, `docs/RETRIEVAL_AUDIT.md` the measurements, and
`docs/LOADTEST.md` the load findings. Change retrieval and the baseline gate
will tell you what you did.
