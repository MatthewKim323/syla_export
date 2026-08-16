CONTRIBUTING

Welcome — this monorepo uses pnpm and Node >= 22. Follow these quick checks before contributing.

Quick start

- Install: pnpm install
- Dev (web): pnpm dev
- Build (web): pnpm build
- Lint: pnpm lint
- Typecheck: pnpm typecheck

Repository sanity checks (before a release or a PR):

- pnpm lint
- pnpm typecheck
- pnpm --filter web eval:ci
- pnpm build
- pnpm --filter web preflight --base=https://usesyla.app --i-know

Testing

- The repo uses Node's built-in test runner for lightweight unit tests (Node >=22).
- Example: node --test packages/core/test/plans.test.ts
- Add new tests under the relevant package's test/ directory.

Notes for web contributors

- Read apps/web/AGENTS.md before editing server/Next code. This Next build is atypical; follow the "nextjs-agent-rules" block there and consult node_modules/next/dist/docs/ resolved from apps/web when in doubt.
- Brand colours and tokens are enforced: never hardcode brand colours. Use tokens like text-accent, bg-accent, border-accent, bg-brand.

Pre-commit / CI

- Commits should pass lint and typecheck locally. The main CI runs the web eval suite (pnpm --filter web eval:ci) and the preflight checks listed above.

Adding new packages

- Use pnpm workspace conventions. Add package.json with "type": "module" for ESM packages.
- Add package scripts where appropriate and document how to run package-local checks in this file.

Writing tests

- Prefer small, focused unit tests that do not require network access. For logic that touches external systems, either mock the network or write an integration in apps/web/evals.
- Keep tests deterministic. The repo has several eval scripts (apps/web/evals) used for larger, deterministic checks — run them with the eval:* scripts.

Documentation

- Author high-level design notes in docs/ and keep CHANGELOG entries in docs/LAUNCH_V1.md as the source of truth for release state.
- See HANDOFF.md for release checklist and contact founder@usesyla.app for handoff questions.

If you're unsure about style or convention, open a draft PR and ask for a quick review.
