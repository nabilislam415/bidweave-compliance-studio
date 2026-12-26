# Bidweave
Evidence-backed grant, RFP and tender response workspace.

## Application
TanStack Start + TypeScript, Lovable Cloud native anonymous sessions, relational records and private originals, and the typed Lovable AI Gateway SDK. All twelve deliverable pages and `/` are public. Real working records require a silently initialized native guest session.

## Start
`bun install` then `bun run dev`. Cloud public configuration is supplied by the connected project. AI uses the managed server secret; no user API keys are required.

## Verification
`bun run test --maxWorkers=2`. The platform records typecheck status. See `verification.md` for executed browser checks and explicit limits.

## Sources
The complete unchanged supplied prompt is served at `/executed-prompt.md` and displayed at `/prompt`. Applied schema migrations are under `drizzle/migrations`. Never edit generated schema, types, or migration history by hand.

## Truthful boundaries
No sample business records, fake AI outputs, fake submissions or fabricated outcomes are seeded. See `verification.md` for what was checked, what was not, and the unsupported scope.

## Database checks
`nix shell nixpkgs#postgresql nixpkgs#util-linux -c db/tests/run-local.sh` runs the approval, sharing and amendment rules in a throwaway database. Its final "ROLLED BACK" message is the report.
