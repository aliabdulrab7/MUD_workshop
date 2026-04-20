# Frontend ↔ Backend Integration Audit

**Scope.** Every call in `client/src/api.js` cross-referenced against every
Express route mounted in `server/src/index.js`. Findings on auth header flow,
error envelope, query/body shapes, env vars and base URLs.

**Method.** Static analysis only — no runtime probes. File+line references
are absolute so you can jump straight to them.

**Legend.**

- **BROKEN** — will fail at runtime or produce a 4xx today.
- **MISMATCH** — works today but frontend and backend disagree on shape /
  semantics; latent bug.
- **DEAD CODE** — defined on one side, never used by the other.
- **WARNING** — consistency, resilience, or ergonomics issue.

---

## BROKEN

*None found.* Every frontend endpoint resolves to a matching backend route with
the same method and compatible body/query shapes. Auth header flow works,
error envelope is parsed correctly.

---

## MISMATCH

### M1 — `PATCH /orders/:id` body reaches Prisma without field filtering when `etaAt` is null
- **Frontend:** `client/src/pages/Detail.jsx:84,93` (only sends `workshopNotes` or `technicianId` — safe in practice)
- **Backend:** `server/src/routes/orders.js:367-385`, `server/src/schemas/index.js:150-155`
- **Problem:** `UpdateOrderSchema.etaAt` is `z.coerce.date().optional()` (no `.nullable()`), so if any future caller sends `etaAt: null` in a PATCH body the request will 400 even though `null` is how the frontend represents "clear the field" elsewhere. A trap for future UI wiring.

### M2 — `Detail.jsx` updates `technicianId` to `null` but schema uses `.nullable().optional()` (OK) while `UpdateUserSchema.branchId` uses `.nullish()` and `OrderListQuerySchema.technicianId` uses plain `.optional()` (rejects `null`)
- **Frontend:** `client/src/api.js:48-57` drops empty values before serialising — so `null` never reaches the query string, masking the mismatch.
- **Backend:** `server/src/schemas/index.js:40-45,103-115`
- **Problem:** Three different nullability conventions (`nullable().optional()`, `.nullish()`, plain `.optional()`) across sibling schemas for semantically similar fields. Any future client that passes `null` directly will get inconsistent behaviour.

### M3 — `api.recentMessages(take=50)` hits `GET /whatsapp` which is role-gated to ADMIN/SHOP
- **Frontend:** `client/src/topbar.jsx:19-21` calls this on every page load for every logged-in user (including WORKSHOP)
- **Backend:** `server/src/routes/whatsapp.js:29` — `requireRole('ADMIN', 'SHOP')`
- **Problem:** WORKSHOP users will receive a 403 populated into `notifErr` on every page load. The topbar error state sinks it silently (`.catch(e => setNotifErr(e.message))`) but the request itself is spurious.

### M4 — `api.branches()` hits `GET /branches` (reference) while `api.adminListBranches()` hits `GET /admin/branches`; response shapes differ
- **Frontend:** `client/src/api.js:68,108` (two different endpoints returning branches)
- **Backend:** `server/src/routes/reference.js:10-14` returns a bare array `[...]`; `server/src/routes/admin/branches.js:18-26` returns `{ items: [...] }` with `_count`.
- **Problem:** Not a bug — but future callers mixing the two will trip on array-vs-envelope differences. Worth consolidating or documenting.

### M5 — `api.scan` passes `{ note, workDone }` spread-in only when truthy; server schema is already `.optional()`
- **Frontend:** `client/src/api.js:118-127`
- **Backend:** `server/src/schemas/index.js:159-165`
- **Problem:** Mostly fine, but the intentional "omit when falsy" pattern means an empty-string `note` gets dropped on the client — visible only because Zod accepts `undefined` but rejects `""` for `.min(1)` fields. Works by luck of the same convention being applied to both `note` and `workDone`.

### M6 — `recalcPriorities()` returns `{ ok: true, recalculated: n }` but has no frontend consumer
- **Frontend:** `client/src/api.js:139` (defined, never called)
- **Backend:** `server/src/routes/orders.js:389-394`
- **Problem:** Crosses BROKEN-adjacent because both sides exist but neither side has been wired to a UI action. Marked here rather than DEAD CODE since the api.js method exists.

---

## DEAD CODE

### D1 — `POST /auth/register` defined but never called
- **Frontend:** `client/src/api.js:62` (`api.register`) — zero call sites in `client/src/**`
- **Backend:** `server/src/routes/auth.js:39-52`
- **Problem:** Unauthenticated endpoint that creates users with caller-specified role and branch. Not only dead code — see **PERMISSIONS_AUDIT.md H1**, this is a critical privilege-escalation hole. Remove it.

### D2 — `DELETE /photos/:id` defined but never called
- **Frontend:** `client/src/api.js:105` (`api.deletePhoto`) — zero call sites
- **Backend:** `server/src/routes/photos.js:52-57`
- **Problem:** Dead route. Also has no ownership check (any authenticated user can delete any photo by id) — see PERMISSIONS_AUDIT C10.

### D3 — `PATCH /orders/:id/transition` is an alias of `PATCH /orders/:id/status`, unused
- **Frontend:** `api.js` only exposes `setStatus` → `/status` path (api.js:85). No caller of `/transition`.
- **Backend:** `server/src/routes/orders.js:327-364`
- **Problem:** Second doorway to the same workflow transition logic. Widens attack surface and doubles the maintenance burden for any future auth check.

### D4 — `POST /orders/recalc-priority` defined on both sides but not wired to any UI trigger
- **Frontend:** `client/src/api.js:139` — no call site
- **Backend:** `server/src/routes/orders.js:389-394`
- **Problem:** Admin-only cron hook that's currently only reachable via curl.

### D5 — `updateDiagnosis` is wired (used) but `createDiagnosis/updateDiagnosis` + `createRepair` handle optimistic replace via different verbs
- **Frontend:** `client/src/pages/Detail.jsx:512-513`
- **Backend:** `server/src/routes/diagnosis.js:94-101`, `server/src/routes/repair.js:43-49`
- **Problem:** Not dead — called — but noted because `PUT /repair/:orderId` has no frontend call site (frontend only creates, never updates a repair report).

### D6 — `WORKFLOW_CONFIG.gates` declarative config emitted but never consumed
- **Frontend:** `client/src/pages/WorkflowMap.jsx:32` reads `/workflow` and only renders state+transition edges.
- **Backend:** `server/src/workflow.js:98-119` exports a `gates` array (diagnosis.exists, approval.APPROVED).
- **Problem:** Gate hints never surface in the UI, so operators get "Cannot start repair…" errors server-side instead of a greyed-out button client-side.

---

## WARNING

### W1 — Auth error (401) does not force a logout
- **Frontend:** `client/src/api.js:39-42` throws `ApiError(401, 'UNAUTHORIZED', …)` but nothing listens.
- **Backend:** Every route under `requireAuth` can emit this at token expiry.
- **Problem:** When the JWT (`12h` per `server/src/config.js:12`) expires, the user sees a bare error toast and stays "logged in" client-side until they manually re-auth. No global 401 → `clearToken()` hook.

### W2 — Inconsistent error consumption across pages
- **Frontend:**
  - `pages/Detail.jsx:386,517,565,602` uses `e.message` (assumes Error)
  - `pages/Orders.jsx:199,210` uses `e instanceof ApiError ? e.message : String(e)`
  - `pages/App.jsx:144,195`, `pages/Dashboard.jsx:18` use bare `catch {}` (swallow)
- **Problem:** `ApiError extends Error` so `e.message` works, but bare `catch {}` in `App.jsx` swallows loading failures — the orders list silently stays empty if the fetch fails.

### W3 — `VITE_API_URL=/api` relies on Vite / nginx proxy; `assetUrl` makes opposite assumption
- **Frontend:** `client/src/api.js:4,163-165`
- **Problem:** `API_BASE` falls back to `/api` (relative), but `assetUrl()` only rewrites photo paths when `VITE_API_URL` is an absolute URL. In `docker compose` (where `VITE_API_URL=/api`), this works because nginx serves both — but if anyone sets `VITE_API_URL=http://foo:4000` for dev, `assetUrl` prepends the origin but `API_BASE` now omits `/api` prefix, so `/auth/login` → `http://foo:4000/auth/login` while server is mounted at `/` — actually this works. Worth a code comment so it doesn't regress.

### W4 — `API_ORIGIN` is a misnomer
- **Frontend:** `client/src/api.js:5` exports `API_ORIGIN = API_BASE`, then `Monitor.jsx:2` and `ControlTower.jsx:2` use it as `${API_ORIGIN}/monitor/stream?token=…`.
- **Problem:** When `VITE_API_URL` is unset, `API_BASE = '/api'` — a path, not an origin. `EventSource('/api/monitor/stream?token=…')` is fine (same origin) but the name suggests it's an origin URL. Rename or document.

### W5 — SSE token in query string leaks to access logs
- **Frontend:** `client/src/pages/ControlTower.jsx:80-119`, `Monitor.jsx:2+` pass JWT via `?token=…`.
- **Backend:** `server/src/routes/monitor.js:120-145`; `morgan` logger mounted at `server/src/index.js:29`.
- **Problem:** EventSource can't set custom headers, so `?token=` is pragmatic — but morgan's default `combined`/`dev` formats log the full URL, including the token. Tokens persist in logs and have 12h lifetime. Consider a short-lived one-shot SSE ticket or sanitise the log format.

### W6 — `track/:orderNumber` exposes the full order history array
- **Frontend:** `client/src/pages/Track.jsx:28`
- **Backend:** `server/src/routes/orders.js:140-181`
- **Problem:** Phone and declaredValue are redacted — but the public response still includes branch info, diagnosis details (problem/solution/cost/time), items array, and full status history timestamps. Likely intentional per CLAUDE.md but worth confirming nobody else's business rules object to public exposure of service prices.

### W7 — `/orders/approve/:token` unauthenticated, returns full diagnosis
- **Frontend:** `client/src/pages/Approve.jsx:27` (public page)
- **Backend:** `server/src/routes/orders.js:189-214`
- **Problem:** Same as W6 — intentional per docs, flagged for visibility: anyone who has the token gets customer name/Ar, branch name, item list, and the entire diagnosis object (cost, time, materials). The token is 128-bit random so the risk is enumeration by leak, not guessing.

### W8 — `PATCH /orders/:id` passes `req.body` straight into Prisma `data`
- **Frontend:** `client/src/pages/Detail.jsx:84,93` only sends `{ workshopNotes }` or `{ technicianId }`
- **Backend:** `server/src/routes/orders.js:367-385`
- **Problem:** Mass-assignment is bounded by `UpdateOrderSchema` (good), but any schema expansion that adds sensitive fields (e.g., `branchId`, `customerId`, `priorityScore`) will immediately be writable with zero review. Prefer explicit `data: { technicianId, priority, workshopNotes, etaAt }` projection in the handler.

### W9 — `GET /orders` `mine=true` for WORKSHOP matches technician by name
- **Frontend:** no caller passes `mine=true` for WORKSHOP (confirmed in grep)
- **Backend:** `server/src/routes/orders.js:89-92` — `where.technician = { nameEn: req.user.name.replace(/\s*\(.*\)$/, '') }`
- **Problem:** Fragile identity: renaming the User or Technician breaks the filter. Preferably link users to technicians via FK (User.technicianId already exists per `scan.js:72`) and filter by id.

### W10 — Environment config surface
- **Backend** (`server/src/config.js`):
  - `JWT_SECRET` defaults to `'dev-only-insecure-secret'` in `req(...)` — a missing env in prod silently falls back to the dev secret. `req()` only throws when `fallback === undefined`, and here the fallback is a string.
  - `corsOrigin` defaults to `http://localhost:5173`. `corsOrigin` is comma-split; production deployments must remember to set `CORS_ORIGIN` or API will refuse the SPA.
- **Frontend** (`client/vite.config.js:10,15`, `client/.env.example:1`):
  - Dev server proxies `/api` to `process.env.VITE_API_URL || 'http://localhost:4000'`. The `.env.example` sets `VITE_API_URL=http://localhost:4000`. Using the same var for two purposes (dev proxy target AND runtime base URL) means production must override via Docker build-arg (`Dockerfile:6`) — already done in `docker-compose.yml:61`. Document the dual-use.
- **Problem:** No red flags; just worth surfacing that a production deploy of the server with no `JWT_SECRET` env set silently uses the insecure default. Add a runtime check.

---

## Summary

| Category  | Count |
|-----------|-------|
| BROKEN    | 0     |
| MISMATCH  | 6     |
| DEAD CODE | 6     |
| WARNING   | 10    |

**Top fixes to stage first, by blast radius:**

1. **D1** — delete or lock down `POST /auth/register` (also PERMISSIONS H1).
2. **D2/D3** — delete `DELETE /photos/:id` and `PATCH /orders/:id/transition`.
3. **W1** — global 401 → clearToken + redirect to login.
4. **W5** — rotate the SSE token approach (one-shot ticket) or filter it from
   morgan logs.
5. **W10** — refuse to boot with default `JWT_SECRET` in production.
