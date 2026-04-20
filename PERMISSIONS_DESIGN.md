# Unified Permission Layer — Design

Proposal to close every CRITICAL and HIGH finding from `PERMISSIONS_AUDIT.md`
with one coherent model: a **request scope**, an **auto-scoped query layer**,
an **ownership helper**, and a **shared role→capability table** used by
both backend and frontend.

> This document is design-only. No code has been written. Review before
> implementation.

---

## 0 · Design principles

1. **One source of truth.** Today the permission model is split across
   `middleware/auth.js`, `workflow.js`, and inline `req.user.branchId` checks
   inside `routes/orders.js`. We collapse to one `shared/permissions.js` +
   two middlewares + one helper.
2. **Trust only the token.** Branch identity comes from `req.user.branchId`
   (set by `requireAuth` after JWT + DB round-trip). Body / params / query
   are untrusted for scope purposes.
3. **Fail closed.** A SHOP user whose token has no branchId is treated as
   scoped to "no branch" — every scoped query returns empty, every scoped
   write is rejected. Today's code is permissive in this case.
4. **Make the wrong thing hard to write.** A handler that forgets to scope
   should either not compile (lint / types) or be obviously flagged in
   review. We get this with a single-entry Prisma wrapper.
5. **No behavioural regression for legitimate users.** SHOP users never see
   cross-branch orders in the UI today (the list endpoint already scopes),
   so locking down the other endpoints doesn't take anything away from
   anyone who isn't exploiting a hole.

---

## 1 · Request scope middleware

New middleware mounted **immediately after `requireAuth`** on every
authenticated route:

```
app.use('/orders', requireAuth, attachScope, orderRoutes);
```

### `attachScope(req, _res, next)`

Derives a frozen `req.scope` object from `req.user`:

```js
req.scope = {
  userId:            req.user.id,
  role:              req.user.role,               // 'ADMIN' | 'WORKSHOP' | 'SHOP'
  branchId:          req.user.branchId ?? null,
  crossBranch:       req.user.role === 'ADMIN' || req.user.role === 'WORKSHOP',
  // Convenience derivations used by handlers:
  canSeeAllBranches: same as crossBranch,
  branchFilter:      crossBranch ? null : { branchId: req.user.branchId },
};
Object.freeze(req.scope);
```

### Rules

- `SHOP` with `branchId: null` (misconfigured user) → `attachScope` throws
  `Forbidden('User has no branch scope')`. Fail closed.
- `WORKSHOP` and `ADMIN` get `crossBranch: true` → auto-inject is a no-op.
- `branchId` **must never** be read from `req.body`, `req.query`, or
  `req.params` inside a handler. Lint rule proposal below enforces this.

### Why the second freeze

Freezing prevents a handler from mutating the scope to escalate mid-request
(defense against future bugs, not a real attack today).

---

## 2 · Auto-scoped Prisma client

Prisma supports per-request client extensions via `$extends({ query: … })`.
We use this to inject the branch filter into every scoped model's `find*`,
`update*`, `delete*`, and `aggregate` calls.

### `prismaFor(scope)` factory

```js
// Pseudocode, not final API.
export function prismaFor(scope) {
  if (scope.crossBranch) return prisma;          // admin/workshop = passthrough
  return prisma.$extends({
    query: {
      order: {
        // Read: inject where.branchId
        async findMany({ args, query }) {
          args.where = andScope(args.where, scope);
          return query(args);
        },
        async findUnique({ args, query }) {       // upgrades to findFirst to allow AND
          return prisma.order.findFirst({ where: andScope(args.where, scope) });
        },
        // Write: same pattern for update / updateMany / delete / deleteMany
        async update({ args, query }) {
          await assertOrderInScope(prisma, scope, args.where);
          return query(args);
        },
        …
      },
      photo:        viaOrder(scope),
      diagnosisReport: viaOrder(scope),
      repairReport:    viaOrder(scope),
      whatsappMessage: viaOrder(scope),
      orderHistory:    viaOrder(scope),
      orderItem:       viaOrder(scope),
      service:         viaOrder(scope),
    },
  });
}
```

Handlers do:

```js
const db = prismaFor(req.scope);
await db.order.findUnique({ where: { id } });  // auto-scoped
```

Every existing handler that reaches for `prisma` is migrated to `req.db`
(set by a tiny middleware that calls `prismaFor` once per request and
caches it on `req`).

### Scoped models

| Model              | How it's scoped                       | Notes                                  |
|--------------------|---------------------------------------|----------------------------------------|
| `Order`            | direct (`branchId`)                   | primary pivot                          |
| `OrderHistory`     | indirect (`order.branchId`)           | relation filter                        |
| `OrderItem`        | indirect (`order.branchId`)           |                                        |
| `Service`          | indirect (`order.branchId`)           |                                        |
| `Photo`            | indirect (`order.branchId`)           |                                        |
| `DiagnosisReport`  | indirect (`order.branchId`)           |                                        |
| `RepairReport`     | indirect (`order.branchId`)           |                                        |
| `WhatsappMessage`  | indirect (`order.branchId`)           |                                        |

### Non-scoped models

| Model        | Reason                                                    |
|--------------|-----------------------------------------------------------|
| `User`       | admin-only endpoints (`requireRole('ADMIN')`)             |
| `Branch`     | admin-only                                                |
| `Customer`   | shared across branches by design (phone dedup in intake)  |
| `Technician` | central workshop resource                                 |

`Customer` leakage is bounded: the only place a SHOP user sees a `Customer`
today is via an `Order` they already own (and the public tracking endpoint
redacts phone/declaredValue). After auto-scoping, a SHOP user can't reach a
`Customer` except through an in-scope order.

### Tradeoffs with Prisma extensions

- **Pro.** One wrapper, consistent enforcement, handlers stay ergonomic.
- **Con.** `findUnique` has to upgrade to `findFirst` (Prisma doesn't
  allow extra filters on unique queries). Negligible perf impact.
- **Con.** Raw SQL (`$queryRaw`) is *not* scoped automatically — flag with
  a lint rule or wrap in a banned-import check.
- **Con.** `$transaction` inside an extended client retains the extension;
  that's what we want but worth testing.

### Rejected alternative

A plain helper `scopedWhere(scope, model) → where clause` that handlers
import explicitly. Cleaner mechanically but requires every future handler
author to remember to call it. The extension approach is more opinionated
and makes omission visible (the handler has to reach for raw `prisma` to
bypass, which is grep-auditable).

---

## 3 · Ownership-check helper

For endpoints keyed by a non-Order id (e.g. `DELETE /photos/:id`) we can't
rely on auto-scoping alone because the first DB read is on the child
record. Two variants:

### `requireOrderAccess(orderIdFrom)` — middleware factory

```js
requireOrderAccess('params.orderId')
requireOrderAccess('body.orderId')
```

Returns a middleware that:

1. Extracts the order id per `orderIdFrom`.
2. `SELECT id, branchId FROM Order WHERE id = $1`.
3. If not found → `NotFound`.
4. If `!scope.crossBranch && order.branchId !== scope.branchId` → `Forbidden`.
5. Attaches `req.order = { id, branchId }` for the handler.

Usage:

```js
r.post('/photos',
  requireAuth, attachScope,
  upload.single('file'),
  requireOrderAccess('body.orderId'),
  async (req, res, next) => { … });

r.get('/photos/:orderId', requireAuth, attachScope,
  requireOrderAccess('params.orderId'),
  async (req, res, next) => { … });
```

### `requirePhotoAccess` — resource-to-order resolver

For `DELETE /photos/:id` and similar, a thin helper that loads the photo
first, looks up `photo.order.branchId`, then applies the same check.

```js
r.delete('/photos/:id',
  requireAuth, attachScope,
  requireResourceAccess({ model: 'photo', idFrom: 'params.id' }),
  handler);
```

`requireResourceAccess` is a generalisation — we map each scoped model to
its "how do I reach the owning order" path (`photo → photo.order.branchId`)
in one config table.

### Why keep ownership helpers when we have auto-scoping?

Auto-scoping silently filters — `findUnique` on an out-of-scope id returns
`null`, which a handler might misread as "not found" and return 404 to the
attacker. The ownership helper returns **403 with a clear error**, which is:
(a) correct semantics, (b) easier to grep for in logs, (c) blocks a whole
class of bugs where a handler conditionally skips the scoped query.

Rule of thumb:

- GET/PATCH/DELETE on `/:orderId` → both auto-scope + `requireOrderAccess`.
  Belt + braces.
- POST with `orderId` in body → `requireOrderAccess('body.orderId')` only
  (auto-scope can't catch body-IDs before the write happens).

---

## 4 · Shared `permissions.js`

New file: **`shared/permissions.js`** at the repo root.

### Why a new workspace-level file

Server can import it by relative path. Client imports via a Vite alias
(`vite.config.js` adds `alias: { '@shared': path.resolve('../shared') }`).
No build step, no npm workspace setup. Kept as plain JS (no TS — neither
workspace compiles TS today) with JSDoc for editor hints.

### Shape

```js
export const ROLES = { ADMIN: 'ADMIN', WORKSHOP: 'WORKSHOP', SHOP: 'SHOP' };

export const CAPABILITIES = {
  // Orders
  'order.view.any':            ['ADMIN', 'WORKSHOP'],
  'order.view.own-branch':     ['SHOP'],
  'order.create':              ['ADMIN', 'SHOP'],
  'order.update':              ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped at runtime
  'order.delete':              ['ADMIN'],
  'order.priority.recalc':     ['ADMIN'],

  // Diagnosis / repair
  'diagnosis.view':            ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'diagnosis.write':           ['ADMIN', 'WORKSHOP'],
  'repair.view':               ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'repair.write':              ['ADMIN', 'WORKSHOP'],

  // Photos
  'photo.view':                ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'photo.upload':              ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'photo.delete':              ['ADMIN', 'WORKSHOP'],

  // WhatsApp
  'whatsapp.preview':          ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'whatsapp.send':             ['ADMIN', 'SHOP'],               // branch-scoped
  'whatsapp.log.view.any':     ['ADMIN'],
  'whatsapp.log.view.branch':  ['SHOP'],

  // Monitor / control tower
  'monitor.view':              ['ADMIN', 'WORKSHOP'],

  // Admin surfaces
  'user.manage':               ['ADMIN'],
  'branch.manage':             ['ADMIN'],
  'workflow.view':             ['ADMIN', 'WORKSHOP', 'SHOP'],

  // Scanning
  'scan.lookup':               ['ADMIN', 'WORKSHOP', 'SHOP'],   // branch-scoped
  'scan.arrival':              ['ADMIN', 'WORKSHOP'],
  'scan.return':               ['ADMIN', 'WORKSHOP'],
  'scan.start':                ['ADMIN', 'WORKSHOP'],
  'scan.finish':               ['ADMIN', 'WORKSHOP'],
};

export function can(role, capability) {
  return (CAPABILITIES[capability] || []).includes(role);
}

// Re-export the state-machine transition roles from workflow.js so that
// frontend can pre-disable buttons without needing to duplicate the table.
export { ROLE_TRANSITIONS } from './workflow-edges.js';
```

### Backend use

```js
// replaces requireRole('ADMIN', 'WORKSHOP')
requireCapability('monitor.view')

// inside a handler, for mixed decisions
if (!can(req.scope.role, 'whatsapp.send')) throw Forbidden(...);
```

`requireCapability(cap)` is a trivial middleware that checks
`can(req.scope.role, cap)`.

### Frontend use

```js
// sidebar.jsx
import { can } from '@shared/permissions.js';
…
...(can(user.role, 'monitor.view') ? [{ key: 'monitor', … }] : [])

// Detail.jsx — disable the "Start repair" button if the backend would refuse
disabled={!can(user.role, 'order.update') || !approvalApproved}
```

### Single source of truth for state-machine roles

`server/src/workflow.js` currently owns `ROLE_TRANSITIONS`. We extract the
table into `shared/workflow-edges.js` (plain data) and have `workflow.js`
import it. Frontend imports the same file. `data.js` ROLE_TRANSITIONS is
deleted (the comment at `workflow.js:40` already calls out they drift).

---

## 5 · Migration plan

Six phases, roughly one PR each. Ship order minimises risk.

### Phase 1 — Infra (zero behaviour change)

- Add `shared/permissions.js` + `shared/workflow-edges.js`.
- Add Vite alias + server imports.
- Add `attachScope` middleware, mount after `requireAuth` everywhere.
- Add `prismaFor(scope)` factory but **don't** use it in handlers yet.
- Add `requireOrderAccess` + `requireCapability` helpers.
- Extract `ROLE_TRANSITIONS` into shared, re-export from `workflow.js`,
  delete from `client/src/data.js`.
- Tests: unit tests for `attachScope` (SHOP with/without branchId, ADMIN,
  WORKSHOP) and `prismaFor` (scope filter injection).

No user-facing change yet. Deployable.

### Phase 2 — Read endpoints (locks down, breaks nothing legit)

Switch these handlers to `req.db` (auto-scoped client) and add
`requireOrderAccess`:

- `GET /orders/:id` — already scoped manually; replace with middleware. **C0 residual tightening.**
- `GET /diagnosis/:orderId` → `requireOrderAccess('params.orderId')` + `requireCapability('diagnosis.view')`. **Closes C3.**
- `GET /repair/:orderId` → same. **Closes C5.**
- `GET /photos/:orderId` → same. **Closes C6.**
- `GET /whatsapp/order/:orderId` → same. **Closes C9.**
- `GET /whatsapp/preview` → `requireOrderAccess('query.orderId')`. **Closes C11.**

A SHOP user in Branch A calling any of these for a Branch B order today
gets success; post-change they get 403. No legitimate client does this.

Tests: for each endpoint, SHOP-A ↔ SHOP-B denial test, SHOP-A own-branch
success test, ADMIN and WORKSHOP success test.

### Phase 3 — Write endpoints with `orderId` in body

- `POST /photos` → `requireOrderAccess('body.orderId')` + `requireCapability('photo.upload')`. **Closes C7.**
- `POST /whatsapp/send` → `requireOrderAccess('body.orderId')` + `requireCapability('whatsapp.send')`. **Closes C10.**
- `POST /diagnosis` → `requireOrderAccess('body.orderId')` + `requireCapability('diagnosis.write')`. (Tightens; today only role-gated.)
- `POST /repair` → same.

### Phase 4 — Mutations on `:id`

- `PATCH /orders/:id` → `requireOrderAccess('params.id')` + explicit field
  projection (fixes audit W8) + `requireCapability('order.update')`. **Closes C1.**
- `PATCH /orders/:id/status` → `requireOrderAccess('params.id')` + workflow
  engine unchanged. **Closes C2.**
- `DELETE /photos/:id` → `requireResourceAccess({ model: 'photo', idFrom: 'params.id' })` + `requireCapability('photo.delete')`. **Closes C8.**
- `DELETE /orders/:id` → ADMIN-only, no change. (Consider soft-delete in a separate ticket.)
- Delete the duplicate `PATCH /orders/:id/transition` endpoint (audit D3).

### Phase 5 — Scan endpoint (tricky because it's a bulk front door)

`POST /scan` is already-authenticated but unscoped on `lookup`, and the
non-lookup modes auto-assign technicians cross-branch.

- Extract `orderCode → order.id` lookup into a middleware that applies
  branch scope after the `findUnique` by orderNumber.
- Reject SHOP calls with `Forbidden` if the resolved order isn't in scope,
  for **all** modes including `lookup`. **Closes C4.**
- For `mode: start`, only auto-assign `technicianId` if the order is
  within scope of the scanning user's workshop context. **Closes H3.**

### Phase 6 — Cleanup + enforcement

- Delete inline branch check in `routes/orders.js:96-98,125-127` (now
  redundant — auto-scope handles it).
- Delete `routes/orders.js:89-92` WORKSHOP `mine=true` name-match (audit W9):
  replace with `User.technicianId` FK filter.
- Add an ESLint rule banning `req.body.branchId`, `req.query.branchId`,
  `req.params.branchId` usage outside of admin branch-management routes.
- Add an ESLint rule banning direct `prisma.*` usage outside
  `src/lib/**` (force handlers to use `req.db`).
- Frontend: wire `can()` into `sidebar.jsx`, `Orders.jsx` row actions,
  `Detail.jsx` button enable states. Removes UX mismatches (audit M3).

### Phase 7 — HIGH findings not related to branch scope

These don't need the new layer but are listed for completeness:

- **H1 — `POST /auth/register`**: already removed.
- **H2 — admin password reset audit trail**: add an `AuditLog` table, write
  a row in `POST /admin/users/:id/reset-password`. Out of scope for the
  permission layer but tracked here so nothing is left behind.
- **H4 — approval endpoint rate limiting**: add `express-rate-limit` to
  `POST /orders/approve` and `POST /auth/login`. Five attempts per IP per
  minute. Mechanical; ships with Phase 6 cleanup PR.

### Not breaking existing clients

For every phase, the behavioural change is **denying previously-allowed
cross-branch access**. No legitimate client exercises those paths today:

- SHOP users navigate only orders surfaced by `GET /orders` (already
  branch-scoped).
- WORKSHOP / ADMIN retain cross-branch access (`scope.crossBranch === true`).
- Public endpoints (`/orders/track`, `/orders/approve`) are unchanged —
  they're capability-based, not role-based.

Feature flag `PERMISSIONS_STRICT=false` env can temporarily downgrade
`Forbidden` to a log-warning in Phase 2–4 if we want a shadow-mode rollout,
but given the CRITICAL severity I recommend straight enforcement with
tests instead.

### Rollout checklist per phase

1. New tests pass (denial + success for each role / branch combination).
2. Existing tests pass unchanged.
3. Staging smoke: log in as each seeded role, exercise each changed endpoint.
4. Deploy. Monitor 403 rate for the changed endpoints over the next hour.
   Spike = a legitimate flow we missed; flatline = attackers only.

---

## 6 · Open questions for review

1. **Branch-less SHOP users.** Today one exists in the seed (the demo SHOP
   user has a branch). Confirm no legitimate SHOP user should ever be
   unscoped. If wrong, `attachScope` behaviour changes from "fail closed"
   to "see nothing" (empty results, no error).
2. **WORKSHOP branch isolation.** Doctrine says there's exactly one
   workshop and it's central. Do we ever want to scope WORKSHOP users?
   If the business ever adds a second workshop branch, `crossBranch:
   role === 'WORKSHOP'` becomes wrong. Worth a flag in the `Branch` row
   (`isCentral: boolean`) instead of hard-coding by role.
3. **Shared file location.** `shared/permissions.js` at repo root vs. a
   proper npm workspace. I picked the root file for zero tooling overhead.
   If we already plan to publish internal packages, the workspace route
   is cleaner.
4. **TS vs JS.** The task asked for `permissions.ts`; both workspaces are
   currently JS. Introducing TS just for this file means a tsc step or
   Vite TS support for client + ts-node for server. I'd keep it JS with
   JSDoc types unless we're ready to commit to TS everywhere.
5. **Prisma client extension cost.** Per-request `$extends` allocates a
   new client wrapper. Cheap in benchmarks but worth measuring against our
   p95 once wired. Fallback is the explicit `scopedWhere` helper.
6. **Audit log scope.** Phase 7 adds an `AuditLog` for H2. Should *every*
   privileged action write to it, or just admin writes? Broader = safer
   but adds write amplification.

---

## 7 · What this design does NOT do

- Does not address MEDIUM/LOW audit findings except where they overlap
  (W8 mass-assignment is fixed by the explicit field projection in Phase 4;
  W9 name-match is fixed in Phase 6). Rate limiting (H4, L3) is bundled
  in Phase 7 for convenience, not because it needs the permission layer.
- Does not reorganise the workflow state machine. `assertTransition` stays
  as the ownership gate for transitions; the new layer runs *before* it
  and enforces branch ownership.
- Does not remove the dead `PATCH /orders/:id/transition` (audit D3) on
  its own — that's Phase 4 cleanup.
- Does not change the customer-facing public endpoints (`/track`,
  `/approve`) — they're intentionally unauthenticated and the audit
  flagged them only for residual exposure (W6, W7), not for breach.

---

## Summary table — audit findings closed by this design

| Audit ID | Endpoint                        | Closed by phase |
|----------|---------------------------------|-----------------|
| C1       | `PATCH /orders/:id`             | Phase 4         |
| C2       | `PATCH /orders/:id/status`      | Phase 4         |
| C3       | `GET /diagnosis/:orderId`       | Phase 2         |
| C4       | `POST /scan` (lookup + modes)   | Phase 5         |
| C5       | `GET /repair/:orderId`          | Phase 2         |
| C6       | `GET /photos/:orderId`          | Phase 2         |
| C7       | `POST /photos`                  | Phase 3         |
| C8       | `DELETE /photos/:id`            | Phase 4         |
| C9       | `GET /whatsapp/order/:orderId`  | Phase 2         |
| C10      | `POST /whatsapp/send`           | Phase 3         |
| C11      | `GET /whatsapp/preview`         | Phase 2         |
| H1       | `POST /auth/register`           | ✅ already done  |
| H2       | Admin password reset audit      | Phase 7         |
| H3       | `POST /scan` start auto-assign  | Phase 5         |
| H4       | Approval endpoint rate limit    | Phase 7         |
| M3       | UI shows disabled-when-invalid  | Phase 6         |
| W8       | Mass-assignment on PATCH order  | Phase 4         |
| W9       | WORKSHOP mine=true name match   | Phase 6         |
| D3       | Duplicate `/transition` route   | Phase 4         |

Every CRITICAL and HIGH finding is covered. Review welcome.
