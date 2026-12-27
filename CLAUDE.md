# CLAUDE.md — website

_Last verified: 2026-12-25._

The HardMagic marketing site (hardmagic.com): a static Astro 7 site in TypeScript, plus the Azure service that delivers its briefs.
HardMagic product, lab unit, commander `cmd-hardmagic`, epic `HardMagic&13` (`orbital.yaml`). The default branch is `demo`, not `main`.

## Build, test, run, ship
- Install: `npm ci` (Node and npm floors are in `package.json` `engines`). Run: `npm run dev`. Build: `npm run build`.
- Quick checks: `npm run check`, `npm run typecheck:ts7`, `npm test`. Release and brief PDF tests: `npm run test:release`.
- Full gate: `npm run verify` (types, tests, build, every `audit:*` script, then Playwright `npm run test:browser`).
- Pipeline: this repo's own, not launch-sequence. `.gitlab-ci.yml` includes `.gitlab/ci/brief-delivery.yml` and `.gitlab/ci/site-release.yml`; stages validate, plan, deploy.
- Ship: branch `agent/<session>/<topic>`, Draft MR into `demo`, green pipeline, then `hyperharness ship --no-wait`. Never push to `demo`.

## Deploy
Not on the cluster: no Argo CD app, no namespace.
- Demo: the `pages` job on `demo` publishes to GitLab Pages, base path `/hardmagic`, noindex, behind OpenZiti.
- Public site: a pipeline on `demo` with `RUN_PUBLIC_RELEASE` set to `candidate` or `publish` releases to `gh-pages` and mirrors it to GitHub Pages. The gates are in `docs/go-live-plan.md`. Never push or force `gh-pages` by hand.
- Brief delivery (Azure, Bicep and a Function): `infra/brief-delivery/`. Read its `README.md` and `OPERATIONS.md` before touching it; deploys need two-person approval.

## Layout
- `src/` pages, components and content; `public/` static files; `scripts/` audits and media tools; `tests/` Vitest and Playwright (`tests/e2e`).
- `docs/` holds the route, link, CTA and media ledgers. The audit scripts read or write them, so commit them with the change that moves them.

## Traps
- CI builds need `HARDMAGIC_DEPLOY_TARGET` (`local`, `demo` or `public`); it decides base path and indexing.
- `tests/deployment/repo-weight.test.ts` caps file size and total tree size and refuses a `screenshots/` folder. Compress media first.
- `tests/deployment/ci-config.test.ts` checks the pipeline files; a blocking manual job fails it.
- The Playwright image in CI and `@playwright/test` in `package.json` must be the same version.
- The content security policy in `public/_headers` allows few outside hosts: Cloudflare Turnstile and Insights, the briefs host, and the consent-gated YouTube frame. A new one is blocked until added there; `npm run audit:security` checks the policy.

## Decisions and policy
- No ADRs live here. launch-sequence ADR 0016 governs `orbital.yaml`; only the storage steward edits its `protection:`.
- Secret names only, never values, in files, logs or notes.
- Fleet standards: `~/.claude/CLAUDE.md` (source FocusApiary/dotfiles-base). Ownership: hypervoid/hyperharness `src/hyperharness/prompts/ownership.md`. Pointed to, not copied.
