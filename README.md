# Workbench — Jewelry Workshop Ops

A full-stack ops system for a multi-branch jewelry repair workshop. Retail
branches receive customer items and forward them to a central workshop, where
a workflow (intake → inspection → quote → repair → QC → return → delivery)
tracks each piece end-to-end. Customers get a public tracking URL.

Originally designed as a Claude Design prototype; this repo converts it into
a production-ready app. The UI is **preserved pixel-for-pixel** from the
prototype — only data, workflow, and persistence were added.

## Stack

- **Frontend**: React 18 + Vite (bilingual EN/AR with RTL support)
- **Backend**: Node.js 20, Express, Zod, JWT, Multer
- **Database**: PostgreSQL 16 via Prisma ORM
- **Container**: docker-compose (Postgres + API + seed + nginx-served SPA)

```
MUD_Workshop/
├── client/                   # React SPA (Vite)
├── server/                   # Express REST API
├── database/
│   └── prisma/
│       ├── schema.prisma     # models + enums
│       ├── migrations/       # SQL migrations
│       └── seed.js           # deterministic demo data (23 orders)
├── docker/
│   └── nginx.conf            # SPA + /api proxy config
├── docker-compose.yml        # db + server + seed + client
└── WORKSHOP_SYSTEM_SPEC.md
```

## Quickstart — Docker (recommended)

Requires Docker + Docker Compose.

```bash
cp server/.env.example server/.env             # optional: tweak JWT_SECRET
docker compose up --build
```

Once healthy:

| Service       | URL                                      |
| ------------- | ---------------------------------------- |
| Web UI        | http://localhost:8080                    |
| API           | http://localhost:4000                    |
| Health check  | http://localhost:4000/health             |
| Public track  | http://localhost:8080/track/WB-…         |
| Postgres      | `postgresql://workbench:workbench@localhost:5432/workbench` |

The `seed` container runs once on startup and populates 3 demo users, 5
branches, 5 technicians, 12 customers, and 23 orders across every workflow
state.

### Demo credentials

| Role      | Email                        | Password      |
| --------- | ---------------------------- | ------------- |
| Shop      | `shop@workbench.sa`          | `password123` |
| Workshop  | `workshop@workbench.sa`      | `password123` |
| Admin     | `admin@workbench.sa`         | `password123` |

Permission matrix:

- **SHOP** — creates intakes, views all orders, confirms delivery.
- **WORKSHOP** — files diagnosis & repair reports, advances repair states.
  Cannot mark DELIVERED or CLOSED.
- **ADMIN** — everything, plus delete.

## Quickstart — local dev

Requires Node 20+ and a Postgres 16 instance.

```bash
# 1. start Postgres (pick any of these)
docker run -d --name workbench-pg -e POSTGRES_USER=workbench \
  -e POSTGRES_PASSWORD=workbench -e POSTGRES_DB=workbench \
  -p 5432:5432 postgres:16-alpine

# 2. backend
cd server
cp .env.example .env
npm install
npm run prisma:migrate:dev    # apply schema
npm run seed                  # load demo data
npm run dev                   # http://localhost:4000

# 3. frontend (new terminal)
cd ../client
npm install
npm run dev                   # http://localhost:5173
```

## REST API

All authenticated endpoints expect `Authorization: Bearer <token>`.

### Auth

| Method | Path            | Purpose                                    |
| ------ | --------------- | ------------------------------------------ |
| POST   | `/auth/login`   | `{ email, password }` → `{ token, user }`  |
| POST   | `/auth/register`| create user (admin)                        |
| GET    | `/auth/me`      | current user (session restore)             |

### Orders

| Method | Path                            | Roles      | Purpose                     |
| ------ | ------------------------------- | ---------- | --------------------------- |
| POST   | `/orders`                       | any auth   | Create intake               |
| GET    | `/orders`                       | any auth   | List (filters: status, branchId, q, mine, take, skip) |
| GET    | `/orders/:id`                   | any auth   | Full order with relations   |
| GET    | `/orders/track/:orderNumber`    | public     | Redacted public tracking    |
| PATCH  | `/orders/:id`                   | any auth   | Update non-workflow fields  |
| PATCH  | `/orders/:id/status`            | workflow-gated | Advance state           |
| DELETE | `/orders/:id`                   | ADMIN      | Delete                      |

### Diagnosis & repair

| Method | Path                    | Roles                  | Purpose                               |
| ------ | ----------------------- | ---------------------- | ------------------------------------- |
| POST   | `/diagnosis`            | WORKSHOP / ADMIN       | File diagnosis, auto-advances RECEIVED/INSPECTION → WAITING_APPROVAL |
| GET    | `/diagnosis/:orderId`   | any auth               | Fetch diagnosis                       |
| PUT    | `/diagnosis/:orderId`   | WORKSHOP / ADMIN       | Update (before repair starts)         |
| POST   | `/repair`               | WORKSHOP / ADMIN       | File repair report, auto-advances IN_REPAIR → QUALITY_CHECK |
| GET    | `/repair/:orderId`      | any auth               | Fetch repair report                   |

### Photos

| Method | Path                    | Roles                  | Purpose                             |
| ------ | ----------------------- | ---------------------- | ----------------------------------- |
| POST   | `/photos`               | any auth (multipart)   | Upload photo (`orderId`, `type`, `file`) |
| GET    | `/photos/:orderId`      | any auth               | List photos                         |
| DELETE | `/photos/:id`           | WORKSHOP / ADMIN       | Delete                              |

`AFTER_FINAL` photos are rejected until a repair report exists — enforced
server-side.

### Reference / stats

- `GET /branches`, `GET /technicians`, `GET /customers?q=…` — populate selects.
- `GET /stats/status` — counts by workflow state for the dashboard.

## Workflow state machine

Enforced in `server/src/workflow.js`.

```
RECEIVED → INSPECTION → WAITING_APPROVAL → IN_REPAIR → QUALITY_CHECK
                                                        ↓         ↑
                                         (QC can send back to IN_REPAIR)
                                                        ↓
                             READY_FOR_RETURN → RETURNED_TO_SHOP → DELIVERED → CLOSED
```

Rules:

1. Transitions must follow the allowed edges — skipping steps is rejected.
2. `IN_REPAIR` requires a diagnosis report to exist first.
3. Only `SHOP` / `ADMIN` users may mark an order `DELIVERED` or `CLOSED`;
   `WORKSHOP` users are blocked with 403.

## Data model (summary)

- `User` — email/password, role (SHOP/WORKSHOP/ADMIN), optional branch
- `Branch` / `Technician` — reference entities (bilingual names)
- `Customer` — reused across orders by phone number
- `Order` — `orderNumber` (`WB-YYYYMMDD-NNNN`), status, priority, branch, technician, declaredValue, intakeNotes, workshopNotes, etaAt, quotedAt
- `JewelryItem` — one order has many items (type, material, weight, stone, quantity, per-item requested repair)
- `DiagnosisReport` / `RepairReport` — 1:1 with order
- `Photo` — typed (BEFORE_FRONT/BACK/DAMAGE, AFTER_FINAL)
- `OrderHistory` — append-only status audit trail with user attribution
- `OrderService` — optional priced line items per order

See `database/prisma/schema.prisma` for the authoritative definition.

## Development notes

- **Seed is deterministic** — run `npm run seed` repeatedly to reset demo
  data; IDs are stable across runs so the UI behaves identically.
- **Order numbers** follow `WB-YYYYMMDD-NNNN`; the counter is scoped to the
  day and derived from the highest existing number (`server/src/lib/orderNumber.js`).
- **Uploads** are stored under `server/uploads/` and served from `/uploads/*`
  (or volume-mounted in Docker).
- **Public tracking** is SSR-friendly — the client matches `/track/:number`
  ahead of the auth gate so the page renders without a login.

## Scripts

**Server**

```bash
npm run dev                    # watch mode
npm run start                  # production
npm run prisma:migrate:dev     # create + apply a migration
npm run prisma:migrate         # apply migrations (deploy)
npm run prisma:reset           # drop + recreate + reseed
npm run prisma:studio          # GUI on :5555
npm run seed                   # populate demo data
```

**Client**

```bash
npm run dev                    # Vite, :5173
npm run build                  # dist/
npm run preview                # serve built bundle
```

## License

Proprietary / internal demo.
# MUD_workshop
