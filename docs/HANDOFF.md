# Handoff

**Status:** phase 1 is complete and merged (PR #1). Production on Vercel serves `main` at https://usetrustguard.vercel.app. The scanning part of phase 2 is on the `phase-2` branch: built and tested, not reviewed, merged or deployed. It was made by combining this project with a standalone link checker.

**Maintainers:** Aniruddha More (lead: backend, infra, security, CI, deploy) and Yash More (UI, design, extension). Each also takes some tasks in the other's area.

## Done in phase 1
- Monorepo with `packages/core`, `packages/db` and `apps/web`
- Database schema and migrations on Supabase, row level security on every table
- GitHub and Google sign-in, connect or disconnect either from Settings
- Orgs, roles, invite links, org switching, API tokens (session-only account routes), rate limiting, intel cache
- Settings page, error page with sign-out
- CI, deployment on Vercel, `docs/architecture.md`, `docs/deployment.md`, `docs/environment.md`
- Independent review of the whole branch; all 15 bugs found during the phase (#2 to #16) fixed and closed with tests

## Built on 2026-12-24
- `packages/core`: link checks, page checks, scoring version 1, confidence, page report schema
- `packages/db`: pg-boss queue, scan storage, hourly tidy job. No new migration: phase 1 already had the tables
- `apps/worker`, `apps/checker`, `apps/proxy` and `compose.yaml`
- `apps/web`: scan form, investigation list, live report page, three API routes, and the X-ray redesign of every screen (`docs/design.md`)
- Next.js 16.4.0 to 16.4.6 and zod to 4.6.7, both security fixes.

Not checked yet: Supabase (tested on a local Postgres 16), ARM images, any real public website.

## Still open from phase 0
- P0.08 Oracle Cloud Always Free account and ARM VM (the analysis worker runs there)
- P0.11 VirusTotal, Google Safe Browsing and URLhaus API keys
- P0.13 Microsoft Partner Center account for Edge Add-ons (free; needed by phase 7, but it's a phase 0 item)

## Notes for the next session
- Work in plan order; finish each phase to 100% before writing the next phase's plan.
- Commit approval is suspended; commit and push as each task passes. Split authorship per task with `git ca` (Aniruddha) and `git cy` (Yash).
- Every PR and issue gets labels, assignees, a reviewer and the phase milestone.
- Status items P2.36 and P7.28 check that the worker and extension use the shared types in `core`.

## Next step
Merge and deploy the dependency updates, set up the Oracle VM, then add the rest of phase 2: VirusTotal, Safe Browsing, URLhaus and domain age. Each one is a new source in `apps/worker/src/investigate.ts`.
