---
name: poncelet-scoring-workflow
description: Maintain Groupe Poncelet acquisition scoring when changing criteria or weights, CSV imports, registry enrichment, historical replay, tenant-scoped API operations, or the persisted scoring schema.
---

# Groupe Poncelet scoring workflow

- Keep score computation in `packages/domain/src/scoring.ts` pure and deterministic. Replay historical calculations from their saved inputs, rules, and weights. Changes to current criteria belong in a new calculation and must preserve replay of existing snapshots.
- Preserve the distinction between missing data and registry unavailability. An unknown SIREN is a lookup miss. A timeout or registry failure can mark missing enrichable fields unavailable. Enrichment fills only missing employee counts and net income, preserving existing values and their provenance. Start with `apps/api/src/modules/targets/targets.service.ts` and `apps/api/src/modules/registry/registry-client.service.ts`.
- Scope target reads, writes, imports, and calculation replays using the entity on the authenticated server-side user. Preserve the API's cross-entity 403 behavior. Use the existing transaction pattern when a target update and its calculation snapshot need to be committed together.
- For persisted schema changes, start in `packages/db/src/schema`. Generate a versioned migration with `bun run db:generate` and inspect the SQL and metadata under `packages/db/migrations`.
- When an endpoint or DTO changes the API contract, run `bun run api:generate` to refresh the checked-in OpenAPI document and web client types. Verify the API document with `bun run api:check`.
- Run `bun run --cwd packages/domain test` for scoring or CSV changes. For changes that affect persistence, entity boundaries, enrichment, or replay, use `apps/api/test/api.e2e.test.ts` to identify relevant regression coverage and run `bun run --cwd apps/api test` against a development PostgreSQL database.
