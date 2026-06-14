# UrbanProps

A full-stack sports analytics and player props platform for NBA, NFL, MLB, and WNBA. Users get a dark-themed dashboard, sortable/filterable player tables, an over/under probability engine, trend charts, and Clerk authentication.

## Run & Operate

- `pnpm --filter @workspace/api-server run dev` — run the API server (port 8080, proxied at `/api`)
- `pnpm --filter @workspace/urbanprops run dev` — run the frontend (Vite)
- `pnpm run typecheck` — full typecheck across all packages
- `pnpm run build` — typecheck + build all packages
- `pnpm --filter @workspace/api-spec run codegen` — regenerate API hooks and Zod schemas from the OpenAPI spec
- `pnpm --filter @workspace/db run push` — push DB schema changes (dev only)
- Required env: `DATABASE_URL`, `SESSION_SECRET`, `CLERK_SECRET_KEY`, `CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PUBLISHABLE_KEY`, `VITE_CLERK_PROXY_URL`

## Stack

- pnpm workspaces, Node.js 24, TypeScript 5.9
- Frontend: React 19, Vite, Wouter routing, TanStack Query, shadcn/ui, Recharts, Tailwind CSS v4
- Auth: Replit-managed Clerk (`@clerk/react`, `@clerk/express`, dark theme)
- API: Express 5 + OpenAPI spec → Orval codegen → React Query hooks + Zod schemas
- DB: PostgreSQL + Drizzle ORM (`@workspace/db`)
- Validation: Zod (`zod/v4`), `drizzle-zod`
- Build: esbuild (CJS bundle for server)

## Where things live

- `lib/api-spec/openapi.yaml` — source of truth for API contract (17 endpoints)
- `lib/api-client-react/src/generated/` — generated React Query hooks (from Orval)
- `lib/api-zod/src/generated/api.ts` — generated Zod validation schemas (from Orval)
- `lib/db/src/schema/` — Drizzle schema: players, games, playerGameLogs, propLines, savedPlayers
- `artifacts/api-server/src/routes/` — Express route handlers (players, games, propLines, dashboard, savedPlayers)
- `artifacts/api-server/src/lib/probEngine.ts` — over/under probability engine (normal CDF + hit rate calc)
- `artifacts/api-server/src/middlewares/clerkProxyMiddleware.ts` — Clerk proxy for dev/prod
- `artifacts/urbanprops/src/pages/` — React pages: home, dashboard, players, player-detail, props, saved, not-found

## Architecture decisions

- Contract-first: OpenAPI spec → Orval codegen → all client hooks and server Zod schemas; never hand-write them
- Clerk runs through a proxy middleware on the API server so dev and prod URLs both work
- Probability engine uses normal CDF approximation over the last 20 game logs per player/stat; stored on prop_lines table with L5/L10/L20 hit rates
- DB tables are all in `@workspace/db` lib; after schema changes always run `pnpm run typecheck:libs` before leaf artifact checks
- `@workspace/db` exports tables, types, and insert schemas — routes import directly from it

## Product

- **Landing page** — public marketing page with CTA to sign up
- **Dashboard** — summary cards (players, props, games, high-confidence count), top props feed, hot players list
- **Players** — sortable/filterable table across NBA/NFL/MLB/WNBA with per-sport stat columns
- **Player Detail** — prop line cards with probability bars and L5/L10/L20 hit rates, game log table, recharts trend overlay vs line
- **Prop Lines** — all active props with over/under probability bars, filterable by sport and stat type
- **Saved Players** — watchlist with save/unsave from player detail, persisted per Clerk user ID

## Seeded data (dev)

- 24 players: 8 NBA, 4 WNBA, 6 NFL, 6 MLB
- 17 games across all four sports
- 8 game logs per player (192 total)
- 34 prop lines with calculated over probabilities, hit rates, and confidence ratings

## User preferences

_Populate as you build — explicit user instructions worth remembering across sessions._

## Gotchas

- After any schema change to `lib/db`, run `pnpm run typecheck:libs` first — stale declarations cause TS2305 errors in API server routes
- Orval codegen: endpoints with BOTH path params AND query params can cause TS2308 name collisions — prefer path params for filters that narrow a resource, query params for optional pagination/filtering on list endpoints only
- `@clerk/react` peer deps warn about React 19.1.0 (expects specific minor versions) — safe to ignore, works fine
- Clerk proxy middleware must be registered BEFORE `clerkMiddleware()` in app.ts

## Pointers

- See the `pnpm-workspace` skill for workspace structure, TypeScript setup, and package details
- See the `clerk-auth` skill for Replit-managed Clerk setup details
