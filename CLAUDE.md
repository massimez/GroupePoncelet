# CLAUDE.md — Groupe Poncelet ("Noter des cibles d'acquisition")

## Architecture & Conventions

- **Monorepo**: Bun workspaces + Turborepo (`apps/api`, `apps/web`, `apps/registry`, `packages/domain`, `packages/db`, `packages/ui`).
- **Language Policy**:
  - Code, DB columns/tables, DTOs, tests, and Conventional Commits in **English**.
  - UI copy, domain status labels (`Correspond`, `Ne correspond pas`, `Inconnu`, `Indisponible`), and `README.md` in **French**.
- **Strict TypeScript**: Zero `any`, explicit domain types, strict DTO validation in NestJS (`ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true`).
- **Pure Domain Isolation**: `packages/domain` contains the deterministic scoring engine, replay helper, and CSV parser with **zero** DB/HTTP/framework dependencies.
- **Database (`packages/db`)**: PostgreSQL + Drizzle ORM. Immutable calculation snapshots in `score_calculations` store `inputs_snapshot`, `rules_snapshot`, `criteria_results`, `score`, `completeness`, and `has_unavailable_criteria`.
- **Auth & Authorization**:
  - Better Auth backed by PostgreSQL (`emailAndPassword` + `bearer()` plugin + custom `user.entity` field `'Horus' | 'Strong'`).
  - Mounted in NestJS at `/api/auth/*` before JSON body parsing.
  - Global NestJS `AuthGuard` verifies session server-side (supports both cookies and `Authorization: Bearer <token>`) and attaches `entity` from the session.
  - Cross-entity target access always returns `403 Forbidden`.
- **Resilient External Registry (`apps/registry`)**:
  - Standalone HTTP service (`GET /registre/:siren`), supporting `?fail=true`, `x-simulate-failure: true`, and `FAILURE_RATE`.
  - `apps/api` calls it with a 2.5s timeout, fills **only empty** `effectif`/`resultat_net` fields, and marks empty registry fields `unavailable` on outage without throwing 500.
- **UI (`apps/web` + `packages/ui`)**:
  - Next.js App Router + Tailwind CSS v4 + shadcn/ui primitives copied from `e2e-ai-starter`.
  - Same-origin `/api/[...path]` proxy to `INTERNAL_API_URL` so HttpOnly session cookies work seamlessly.
