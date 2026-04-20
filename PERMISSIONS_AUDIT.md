# Permissions & Multi-Tenant Audit

**Scope.** Every backend endpoint reviewed for (1) branch isolation, (2) role
checks, (3) authorization-vs-authentication, (4) IDOR (insecure direct object
reference), (5) UI permission sync, (6) permission-model consistency.

**Threat model.** Three roles — `ADMIN`, `WORKSHOP`, `SHOP` — with SHOP users
scoped to a specific branch (`user.branchId`). The WORKSHOP role is assumed
central and trusted; multi-branch isolation attacks target SHOP ↔ SHOP leakage.
Customer-facing public endpoints (track, approve) are capability-based (the
order number or a 128-bit token).

**Method.** Static review of every route in `server/src/routes/**` against
the middleware stack in `server/src/middleware/auth.js` and the workflow
engine in `server/src/workflow.js`.

**Legend.**

- **CRITICAL** — data leak or write across branch boundaries (confirmed path).
- **HIGH** — privilege escalation or unauthenticated write.
- **MEDIUM** — UI hides a capability that the backend still allows; UX trap.
- **LOW** — cleanup / defense-in-depth.

---

## Permission model (single source of truth?)

The model is **split across three files** and not always consistent:

| Layer             | File                                      | What it encodes                               |
|-------------------|-------------------------------------------|-----------------------------------------------|
| Role gate         | `server/src/middleware/auth.js:20-32`     | `requireRole(...)` — roles allowed per route  |
| Workflow gate     | `server/src/workflow.js:41-69`            | per-transition `ROLE_TRANSITIONS` table       |
| Branch isolation  | inline in handler (one location only)     | `routes/orders.js:96-98,125-127`              |

**Gap.** Branch isolation is enforced **only** in `GET /orders` (list) and
`GET /orders/:id` (detail). No other endpoint consults `req.user.branchId`,
even though most of them accept an order id or orderId and touch branch-owned
state.

### Roles × capabilities as implemented

| Capability                                    | ADMIN | WORKSHOP | SHOP         |
|-----------------------------------------------|-------|----------|--------------|
| Read any order                                | ✅    | ✅       | branch-scoped |
| Update any order (PATCH `/orders/:id`)        | ✅    | ✅       | **✅ any branch** (C1) |
| Transition status                             | ✅    | workflow | workflow     |
| Read any diagnosis                            | ✅    | ✅       | **✅** (C6) |
| Read any repair report                        | ✅    | ✅       | **✅** (C7) |
| Read any photo by orderId                     | ✅    | ✅       | **✅** (C8) |
| Upload photo to any order                     | ✅    | ✅       | **✅** (C9) |
| Delete any photo                              | ✅    | ✅       | **✅** (C10) |
| Read any WA message log                       | ✅    | ✅       | **✅ any branch** (C11) |
| Send WA for any order                         | ✅    | ❌       | **✅ any branch** (C12) |
| Recent WA log                                 | ✅    | ❌       | ✅           |
| Create user / branch                          | ✅    | ❌       | ❌           |
| **Self-register as ADMIN (no auth)**          | ❌    | ❌       | ❌ — **but anyone can via H1** |

Cells marked **bold ✅** are the IDOR / branch-escape paths listed below.

---

## CRITICAL

### C1 — `PATCH /orders/:id` has no branch or role check
- **Endpoint:** `PATCH /orders/:id`
- **File:** `server/src/routes/orders.js:367-385`
- **What's missing:** Only `requireAuth`. No `requireRole`, no branch check,
  no "does this order belong to the caller's branch" test.
- **PoC.** SHOP user at branch `downtown` logs in, notes an order id belonging
  to branch `mall` (e.g., from a screenshot in a WhatsApp group). Runs:
  ```
  curl -X PATCH https://api/orders/<other-branch-order-id> \
       -H "Authorization: Bearer <downtown-shop-token>" \
       -H "Content-Type: application/json" \
       -d '{"technicianId":"<anyone>","priority":"URGENT"}'
  ```
  Silently reassigns the technician and flips priority on another branch's
  order. No audit trail (no `orderHistory` row is created on PATCH either —
  separate issue).

### C2 — `PATCH /orders/:id/status` — no branch check, role check only via workflow engine
- **Endpoint:** `PATCH /orders/:id/status` and alias `PATCH /orders/:id/transition`
- **File:** `server/src/routes/orders.js:278-322, 327-364`
- **What's missing:** Branch isolation. Workflow ownership check is present
  (`assertTransition` refuses edges not allowed for the caller's role), but a
  SHOP user from branch A can advance a branch-B order along **any** edge
  that SHOP is allowed to take:
  - `RETURNED_TO_SHOP → DELIVERED`
  - `DELIVERED → CLOSED`
- **PoC.** SHOP `downtown` discovers a branch-`mall` order in `RETURNED_TO_SHOP`
  (via any endpoint that lists across branches, e.g. scan lookup C4).
  ```
  curl -X PATCH https://api/orders/<mall-order>/status \
       -H "Authorization: Bearer <downtown-token>" \
       -d '{"status":"DELIVERED"}'
  ```
  Marks another branch's order as delivered to a customer who was never there.

### C3 — `GET /diagnosis/:orderId` — no branch/role check
- **Endpoint:** `GET /diagnosis/:orderId`
- **File:** `server/src/routes/diagnosis.js:104-110`
- **What's missing:** Only `requireAuth`. Returns problem/solution/cost/
  estimated hours for any order.
- **PoC.** SHOP `downtown` enumerates order ids (or trial-and-errors via the
  orderNumber → id lookup). Pulls a competitor-branch's diagnosis including
  the quoted cost. Leaks pricing strategy across branches.

### C4 — `POST /scan` (mode: `lookup`) — no branch check
- **Endpoint:** `POST /scan`
- **File:** `server/src/routes/scan.js:41-53`
- **What's missing:** Branch isolation. `mode: 'lookup'` returns the full
  order with customer, items, diagnosis, repair. SHOP user gets the complete
  cross-branch order by scanning/typing an `orderNumber`.
- **PoC.** Any SHOP user, any branch:
  ```
  curl -X POST https://api/scan -H "Authorization: Bearer <shop-token>" \
       -d '{"orderCode":"WB-20260101-0001","mode":"lookup"}'
  ```
  Because `orderNumber` follows a deterministic format (`WB-YYYYMMDD-NNNN`),
  a motivated SHOP user can enumerate every order created across all branches.

### C5 — `GET /repair/:orderId` — no branch/role check
- **Endpoint:** `GET /repair/:orderId`
- **File:** `server/src/routes/repair.js:52-58`
- **What's missing:** Same as C3. Returns `workDone`, materials, notes,
  `finalWeight` for any orderId.
- **PoC.** Same as C3. Leaks what a competitor branch's technician did.

### C6 — `GET /photos/:orderId` — no branch/role check
- **Endpoint:** `GET /photos/:orderId`
- **File:** `server/src/routes/photos.js:41-48`
- **What's missing:** Branch isolation.
- **PoC.** SHOP `downtown` enumerates orderIds (from C4 lookup or C1
  enumeration) and pulls the `/uploads/…` URLs for photos of every order
  in the system. Because uploads are served by `express.static` under
  `/uploads/*` (`server/src/index.js:32`) the URL itself is an unauthenticated
  capability — one leaked photo URL is readable by anyone on the network.

### C7 — `POST /photos` — no branch/role check; uploads to arbitrary orders
- **Endpoint:** `POST /photos`
- **File:** `server/src/routes/photos.js:13-38`
- **What's missing:** Branch isolation, role gate.
- **PoC.** SHOP `downtown` uploads a photo to a branch-`mall` order:
  ```
  curl -X POST https://api/photos \
       -H "Authorization: Bearer <downtown-token>" \
       -F "orderId=<mall-order-id>" -F "type=BEFORE_DAMAGE" \
       -F "file=@/tmp/anything.jpg"
  ```
  Pollutes the photo audit trail of another branch's order with arbitrary
  content — evidence tampering.

### C8 — `DELETE /photos/:id` — no ownership check at all
- **Endpoint:** `DELETE /photos/:id`
- **File:** `server/src/routes/photos.js:52-57`
- **What's missing:** Any check. `requireAuth` only.
- **PoC.** Any authenticated user deletes any photo by id:
  ```
  curl -X DELETE https://api/photos/<any-photo-id> \
       -H "Authorization: Bearer <any-user-token>"
  ```
  Dead code on the frontend (no caller — see INTEGRATION D2) but the route
  is live. Worst case: audit-trail destruction before a dispute.

### C9 — `GET /whatsapp/order/:orderId` — no branch/role check
- **Endpoint:** `GET /whatsapp/order/:orderId`
- **File:** `server/src/routes/whatsapp.js:18-26`
- **What's missing:** Branch isolation.
- **PoC.** SHOP `downtown` pulls full WA message log for another branch's
  order — customer phone visible in the message body (the templates include
  `{{order.customer.phone}}` by convention), even though phone is redacted
  on the public track endpoint. Cross-branch privacy leak.

### C10 — `POST /whatsapp/send` — SHOP sends on behalf of any order
- **Endpoint:** `POST /whatsapp/send`
- **File:** `server/src/routes/whatsapp.js:67-83`
- **What's missing:** Branch isolation (role gate `ADMIN|SHOP` is present).
- **PoC.** SHOP `downtown`:
  ```
  curl -X POST https://api/whatsapp/send -H "Authorization: Bearer <downtown>" \
       -d '{"orderId":"<mall-order>","message":"Your item is ready — pickup in downtown branch"}'
  ```
  Sends a WhatsApp to a branch-`mall` customer from the workshop's phone
  number. Reputation / fraud risk (customer could be redirected to a
  fake pickup location).

### C11 — `GET /whatsapp/preview` — exposes approval token and customer phone
- **Endpoint:** `GET /whatsapp/preview?orderId=…`
- **File:** `server/src/routes/whatsapp.js:44-62`
- **What's missing:** Branch isolation.
- **PoC.** SHOP `downtown` queries preview for another branch's order with
  a pending approval. Response includes `phone` and a rendered message
  containing the approval token URL. Attacker now has the token and can
  APPROVE or REJECT on behalf of the customer via `POST /orders/approve`.

---

## HIGH

### H1 — `POST /auth/register` is unauthenticated and accepts role
- **Endpoint:** `POST /auth/register`
- **File:** `server/src/routes/auth.js:39-52`, schema at
  `server/src/schemas/index.js:61-67`
- **What's missing:** Any authorization at all.
- **PoC.** From the internet:
  ```
  curl -X POST https://api/auth/register \
       -d '{"email":"a@b.c","password":"hunter2xx","name":"x","role":"ADMIN"}'
  ```
  Anyone creates themselves an ADMIN account. Immediate full-system
  compromise: admin can read/write all users, branches, orders, delete
  anything via `DELETE /orders/:id`, bypass branch isolation, and reset any
  user's password (H2).
- **Also:** `api.register` has no frontend caller (INTEGRATION D1) — pure
  attack surface.

### H2 — Admin password reset has no audit trail
- **Endpoint:** `POST /admin/users/:id/reset-password`
- **File:** `server/src/routes/admin/users.js:67-78`
- **What's missing:** No log entry tying the reset to the acting admin.
  Admin chooses the temp password, so a rogue admin can grab a known password
  for any account (including another admin) without leaving a record.
- **PoC.** Compromised ADMIN resets the target user's password to a known
  value, logs in as them to perform actions the target would be blamed for.

### H3 — `POST /scan` mode=start requires WORKSHOP role but allows any orderNumber (cross-branch side effect)
- **Endpoint:** `POST /scan`
- **File:** `server/src/routes/scan.js:65-97`
- **What's missing:** Branch scope. A WORKSHOP is central by doctrine so
  "branch isolation" doesn't strictly apply to them, but the **technician
  attribution** logic will auto-assign the scanning user's technician to
  orders from any branch (line 102-104) — a motivated/buggy scanner user
  can claim all in-flight orders across the company.
- **PoC.** Workshop user with `User.technicianId = X` scans every
  `WB-YYYYMMDD-NNNN` in `WAITING_APPROVAL` → all those orders get
  `technicianId = X`. Harder to exploit, but possible.

### H4 — Customer approval endpoint has no rate-limiting or lockout
- **Endpoint:** `POST /orders/approve`
- **File:** `server/src/routes/orders.js:217-275`
- **What's missing:** Token is 128-bit random (safe from online guessing in
  practice), but there is no rate limiter. An attacker with a leaked token
  (W5 in INTEGRATION — tokens appear in morgan logs if reused in SSE flows
  via similar patterns) can submit a decision unthrottled.
- **PoC.** Given any leaked `approvalToken`, single POST flips the order to
  APPROVED or REJECTED. The token is consumed single-use so this is a
  one-shot exploit, not a brute-force vector — but it means any log-file
  leakage = permanent capability to dispatch that one decision. HIGH rather
  than CRITICAL because token leak is a pre-condition.

---

## MEDIUM

### M1 — Sidebar hides ControlTower / Monitor for SHOP but backend already enforces it
- **Frontend:** `client/src/sidebar.jsx:22-33`
- **Backend:** `server/src/routes/monitor.js:27,131-133`
- **Status:** Correctly in sync. Listed for audit completeness.

### M2 — Sidebar hides Users / Branches admin for non-ADMIN; backend enforces it via `r.use(requireAuth, requireRole('ADMIN'))`
- **Frontend:** `client/src/sidebar.jsx:28-32`
- **Backend:** `server/src/routes/admin/users.js:16`, `admin/branches.js:16`
- **Status:** Correctly in sync.

### M3 — Frontend shows "Next status" button on Detail page based on `nextStatusForRole`, but workflow gates (diagnosis.exists, approval.APPROVED) not previewed
- **Frontend:** `client/src/pages/Detail.jsx:62,142`
- **Backend:** `server/src/workflow.js:143-155`
- **Status:** UX trap. Button appears enabled even when the server will refuse
  (e.g., moving WAITING_APPROVAL → IN_REPAIR without customer approval).
  User sees a generic "Cannot start repair…" error instead of a greyed-out
  button. See INTEGRATION D6.

### M4 — Frontend Orders.jsx bulk-transition assumes SHOP users can act on any row in the page
- **Frontend:** `client/src/pages/Orders.jsx:811`
- **Backend:** Since `GET /orders` already branch-scopes for SHOP, the UI only
  shows their branch — so bulk transition is safe. But a SHOP user who
  navigates to a stale page after transferring branches could bulk-transition
  visible rows that no longer belong to their branch. Edge case.

### M5 — WORKSHOP users receive 403 from `GET /whatsapp` on every page load
- See INTEGRATION M3. Silent but wasteful.

### M6 — `DELETE /orders/:id` is ADMIN-only but hard-deletes with no soft-delete / audit
- **Endpoint:** `DELETE /orders/:id`
- **File:** `server/src/routes/orders.js:397-402`
- **Problem:** Permanent loss of order, diagnosis, repair, photos (cascade
  on the DB side). No history entry preserved. Not a breach of authorization,
  but an ADMIN who misclicks (or a compromised ADMIN per H1) can destroy
  records silently.

---

## LOW

### L1 — Reference routes mounted at `/` (no prefix)
- **File:** `server/src/index.js:48`
- **Risk:** A future route accidentally added to `reference.js` with a
  generic name (e.g. `/users`) would shadow or conflict with `/admin/users`.
  Consider `app.use('/ref', referenceRoutes)` or `/reference`.

### L2 — `POST /orders` allows `branchId` from the body with no authorization check
- **File:** `server/src/routes/orders.js:35-78`, schema `CreateOrderSchema`
- **Risk:** A SHOP user at branch A can create an order with `branchId: 'B'`.
  Not a breach (they're creating a new intake, not stealing one) but the
  resulting order belongs to branch B and shows up in B's queue. Should
  enforce `branchId = req.user.branchId` for SHOP callers.

### L3 — No lockout / rate limit on `POST /auth/login`
- **File:** `server/src/routes/auth.js:21-37`
- **Risk:** Online password brute force. Mitigated by bcrypt cost and minimum
  password length, but best-practice to add a throttle.

### L4 — JWT secret default
- **File:** `server/src/config.js:11` — `req('JWT_SECRET', 'dev-only-insecure-secret')`
- **Risk:** Production boot with no env → predictable secret → token forgery.
  Refuse to boot in `NODE_ENV=production` unless explicitly set.

### L5 — SSE uses query-string token (logs, referrers)
- **File:** `server/src/routes/monitor.js:120-145`
- **Risk:** See INTEGRATION W5. Short-lived ticket exchange would fix it.

### L6 — `PATCH /orders/:id` writes without creating an `orderHistory` row
- **File:** `server/src/routes/orders.js:367-385`
- **Risk:** Reassigning technician or changing priority leaves no trace in the
  order's history. Audit gap — not a privilege issue but a forensics one.

### L7 — `order.customer` shape inconsistent across endpoints
- `GET /orders/track/:orderNumber` returns `{ name, nameAr }` only (redacted phone, good)
- `GET /orders/approve/:token` also redacts to `{ name, nameAr }`
- `GET /orders/:id` returns full customer including phone
- `GET /diagnosis/:orderId`, `GET /photos/:orderId`, `GET /whatsapp/order/:orderId`
  don't include customer — but the endpoints that do have no branch check
  (see CRITICAL block). The shape consistency itself isn't the risk, but
  the lack of a shared "is this caller allowed to see this order's customer"
  helper means every future endpoint has to re-implement it.

### L8 — Duplicate transition endpoint (`/status` + `/transition`)
- See INTEGRATION D3. Doubles the surface for any future guard.

### L9 — `requireRole` allows-list check runs after `requireAuth` DB hit
- **File:** `server/src/middleware/auth.js:11-22`
- **Risk:** Every unauthorized request still performs a DB read before being
  rejected. Unauthenticated load can burn DB connections. Consider decoding
  the JWT claim and checking the role from the token before the DB fetch.

---

## Proof-of-concept consolidation

The most damaging exploit chain with the current code, using **only** endpoints
currently reachable from the public internet:

1. `POST /auth/register` with `role: 'ADMIN'` — you are now an admin (H1).
2. `GET /admin/users` — enumerate every user, their branch, and role.
3. `POST /admin/users/:id/reset-password` — take over any account (H2), no audit.
4. `DELETE /orders/:id` or `POST /orders/recalc-priority` — global effects.

Step 1 alone is the root cause. Closing H1 removes the whole chain.

For a **SHOP-authenticated attacker** (e.g., a disgruntled branch employee):

1. Log in with normal SHOP creds.
2. Enumerate order numbers via `POST /scan` lookup (C4) — daily `WB-YYYYMMDD-NNNN` is predictable.
3. For each leaked order: `GET /diagnosis/:orderId` (C3) + `GET /repair/:orderId`
   (C5) — full pricing and work log across branches.
4. `POST /whatsapp/send` (C10) with a crafted message citing a fake pickup
   branch — misdirect customers.

---

## Summary

| Severity | Count |
|----------|-------|
| CRITICAL | 11    |
| HIGH     | 4     |
| MEDIUM   | 6     |
| LOW      | 9     |

**The single highest-leverage fix is H1** — remove or lock down
`POST /auth/register`. It is dead code on the frontend and represents
full unauthenticated privilege escalation.

**The single highest-leverage pattern fix** is a middleware
`requireOrderAccess(req, orderId)` that loads the order, enforces branch
scope for SHOP users, and is mounted on every endpoint that accepts
`:orderId` / `:id` / `orderId` body field. Eleven of the CRITICAL findings
collapse into one helper.

**The permission model should be consolidated** into `server/src/workflow.js`
(or a sibling `policy.js`) so that branch isolation, role checks, and workflow
ownership live in one table. Today they live in three places that don't
cross-check each other.
