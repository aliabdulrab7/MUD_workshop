# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

Workbench is a full-stack ops system for a multi-branch jewelry repair workshop. It converts a
Claude Design UI prototype into a production app. See `README.md` for the feature tour, demo
credentials, and full REST reference — this file captures what isn't obvious from reading one file.

## Repo layout

No root `package.json` — each workspace runs on its own:

- `client/` — React 18 + Vite SPA
- `server/` — Express REST API (ESM, `node --watch`)
- `database/` — bare package (`{"type":"module"}`) holding `prisma/schema.prisma`, migrations,
  and `seed.js`. **Has no `node_modules` of its own** — the seed script imports `@prisma/client`
  and `bcryptjs` from `server/node_modules`. For local dev a symlink is required:
  `ln -sfn ../server/node_modules database/node_modules`. Docker avoids this since the seed
  container mounts `server/node_modules`.
- `docker/` — `nginx.conf` for the SPA container (SPA fallback + `/api` proxy).
- `docker-compose.yml` at root orchestrates db + server + seed + client.

Prisma always reads `--schema=../database/prisma/schema.prisma`; the schema path lives in the
server's `package.json` `prisma` field as well.

## Common commands

Run from the relevant subdirectory:

```bash
# Server (cd server)
npm run dev                 # watch mode on :4000
npm run prisma:migrate:dev  # create + apply a migration
npm run prisma:reset        # drop + recreate + reseed (destructive)
npm run seed                # load demo data (23 orders)

# Client (cd client)
npm run dev                 # Vite on :5173 (proxies /api → :4000)
npm run build

# Full stack
docker compose up --build   # db + server + seed + client behind nginx :8080
```

There is no test runner wired up in either workspace.

## Architecture — what ties files together

### Workflow state machine is the hub

`server/src/workflow.js` exports `TRANSITIONS`, `canTransition`, `nextStatus`, and
`assertTransition`. It is the **single source of truth** for:

1. Which status edges are legal (forward-only, except `QUALITY_CHECK → IN_REPAIR` rework).
2. Role gating on terminal states — `WORKSHOP` cannot set `DELIVERED` or `CLOSED`.
3. The invariant that `IN_REPAIR` requires a diagnosis report.

`orders.js`, `diagnosis.js`, and `repair.js` all route through `assertTransition` — don't
bypass it when adding new transitions or auto-advancements.

### Diagnosis / repair auto-advance

- `POST /diagnosis` auto-advances `RECEIVED` or `INSPECTION` → `WAITING_APPROVAL`.
- `POST /repair` auto-advances `IN_REPAIR` → `QUALITY_CHECK`.

These are intentional side effects; the state machine rules still apply.

### Order number format

`WB-YYYYMMDD-NNNN`, scoped per day, derived from the max existing number that day
(`server/src/lib/orderNumber.js`). Not UUID-backed — don't use it as a primary key.

### Customer deduplication

`POST /orders` reuses an existing `Customer` when `phone` matches, updating `name`/`nameAr` in
place (see `routes/orders.js`). Creating a "new" customer with a known phone edits the
existing record.

### Public tracking is intentionally redacted

`GET /orders/track/:orderNumber` is unauthenticated and strips `phone` and `declaredValue`
from the response. Don't widen that response shape.

### Photo rules

`AFTER_FINAL` photos are rejected server-side until a `RepairReport` exists for the order —
enforced in the `/photos` route. `server/uploads/` is served at `/uploads/*` (git-ignored
except for `.gitkeep`).

### Client API layer

`client/src/api.js` is the only module that talks to `/api`. It:

- reads the JWT from `localStorage` (`wb:token`)
- throws `ApiError` built from the server's `{ error: { code, message, details } }` envelope
- normalizes paging aliases (`limit → take`, `offset → skip`) and drops empty values from
  query strings (the server's Zod schemas reject empty strings)
- exposes `assetUrl(path)` — when `VITE_API_URL` is an absolute origin it prefixes photo
  paths so images load from the API host in dev; in prod the path stays server-relative and
  nginx serves `/uploads/` directly.

### Zod schema gotcha

Server Zod schemas use `.optional()`, which accepts `undefined` but **rejects `null`**. When
constructing request bodies on the client, omit empty fields or pass `undefined` — don't
default to `null`, or you'll get a `400` on valid-looking payloads.

### Roles

`SHOP`, `WORKSHOP`, `ADMIN`. Enforced by `requireRole` middleware and inside `workflow.js`.
`SHOP` users may have a `branchId`; the `mine=true` list filter maps that to a branch
filter, and for `WORKSHOP` users it matches by technician name (derived from `user.name`).

### Preserved UI

The frontend layout and styling come from a Claude Design prototype and are preserved
pixel-for-pixel — only data, workflow, and persistence were added. Avoid restyling or
refactoring visual components; add behaviour by wiring existing elements to `api.js`.

### Auth routing quirk

`/track/:orderNumber` is matched on the client before the auth gate, so public tracking
renders without a token. Don't move the route inside the authenticated shell.

SECURITY RULES — non-negotiable

1. No route may accept role or branchId from the request body under
   any circumstance. Role/branch come from req.user (the JWT),
   period.

2. No handler may pass req.body directly into Prisma. Always project
   the exact fields: data: { field1, field2, field3 }.

3. Every route that touches tenant data must go through the
   branch-scoping middleware and use the scoped query helper.
   If you're writing a raw Prisma query without branch filtering,
   stop and ask.

4. Public (unauthenticated) endpoints are listed explicitly in
   docs/public-endpoints.md. Adding a new one requires updating
   that file AND flagging it in the PR description.
