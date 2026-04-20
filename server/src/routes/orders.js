import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import {
  CreateOrderSchema,
  OrderListQuerySchema,
  UpdateOrderSchema,
  UpdateStatusSchema,
  TransitionSchema,
  ApprovalDecisionSchema,
} from '../schemas/index.js';
import { assertTransition } from '../workflow.js';
import { nextOrderNumber } from '../lib/orderNumber.js';
import { notifyStatus, enqueueMessage, renderMessage, normalisePhone, TRIGGERS } from '../lib/whatsapp.js';
import { recalcOrderPriority, recalcAllPriorities, checkUrgentQuota } from '../lib/priority.js';
import { publishOrderEvent } from '../lib/monitor.js';
import { Forbidden, NotFound, Unprocessable } from '../errors.js';

const r = Router();

const orderInclude = {
  customer: true,
  branch: true,
  technician: true,
  items: true,
  services: true,
  diagnosis: true,
  repair: true,
  photos: true,
  history: { orderBy: { updatedAt: 'asc' }, include: { updatedBy: { select: { id: true, name: true, role: true } } } },
};

// ── POST /orders — create an intake ─────────────────────────────────────────
r.post('/', requireAuth, validate({ body: CreateOrderSchema }), async (req, res, next) => {
  try {
    const { customer, branchId, priority, technicianId, declaredValue, intakeNotes, etaAt, items, services } = req.body;

    // Urgent-quota check (Docs/AUTO_PRIORITY_ENGINE.md §10).
    if (priority === 'URGENT') {
      const reason = await checkUrgentQuota(prisma, req.user);
      if (reason) throw Unprocessable(reason);
    }

    // Reuse a customer record when phone matches, else create fresh.
    const existing = await prisma.customer.findFirst({ where: { phone: customer.phone } });
    const customerRec = existing
      ? await prisma.customer.update({ where: { id: existing.id }, data: { name: customer.name, nameAr: customer.nameAr } })
      : await prisma.customer.create({ data: customer });

    const orderNumber = await nextOrderNumber();

    const order = await prisma.order.create({
      data: {
        orderNumber,
        status: 'RECEIVED',
        priority: priority ?? 'NORMAL',
        customerId: customerRec.id,
        branchId,
        technicianId: technicianId ?? null,
        declaredValue,
        intakeNotes,
        etaAt,
        items: { create: items },
        services: services?.length ? { create: services } : undefined,
        history: { create: { status: 'RECEIVED', role: req.user.role, updatedById: req.user.id, note: 'Intake received' } },
      },
      include: orderInclude,
    });

    // Seed the priority score for this new order (fire-and-forget on fail).
    await recalcOrderPriority(prisma, order.id).catch(() => {});

    notifyStatus({ order, status: 'RECEIVED' });
    publishOrderEvent({ type: 'order_created', orderId: order.id, orderNumber: order.orderNumber, to: 'RECEIVED' });
    res.status(201).json(order);
  } catch (e) { next(e); }
});

// ── GET /orders — list with filters ────────────────────────────────────────
r.get('/', requireAuth, validate({ query: OrderListQuerySchema }), async (req, res, next) => {
  try {
    const { status, branchId, technicianId, priority, q, mine, sort, take, skip } = req.query;
    const where = {};
    if (status) where.status = status;
    if (branchId) where.branchId = branchId;
    if (technicianId) where.technicianId = technicianId;
    if (priority) where.priority = priority;
    if (mine === 'true') {
      if (req.user.role === 'WORKSHOP') where.technician = { nameEn: req.user.name.replace(/\s*\(.*\)$/, '') };
      else if (req.user.branchId) where.branchId = req.user.branchId;
    }
    // Data isolation (Docs/MULTI_BRANCH_SYSTEM.md §8): SHOP users only ever
    // see orders belonging to their own branch, regardless of `mine`. ADMIN
    // and WORKSHOP see everything.
    if (req.user.role === 'SHOP' && req.user.branchId) {
      where.branchId = req.user.branchId;
    }
    if (q) {
      where.OR = [
        { orderNumber: { contains: q, mode: 'insensitive' } },
        { customer: { name: { contains: q, mode: 'insensitive' } } },
        { customer: { nameAr: { contains: q } } },
        { customer: { phone: { contains: q } } },
      ];
    }
    // Default sort: priority-first (Docs/AUTO_PRIORITY_ENGINE.md §5).
    // Fall back to 'newest' for surfaces that want intake order.
    const orderBy = sort === 'newest'
      ? [{ createdAt: 'desc' }]
      : [{ priorityScore: 'desc' }, { createdAt: 'asc' }];
    const [total, items] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({ where, include: orderInclude, orderBy, take, skip }),
    ]);
    res.json({ total, take, skip, items });
  } catch (e) { next(e); }
});

// ── GET /orders/:id ────────────────────────────────────────────────────────
r.get('/:id', requireAuth, async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id }, include: orderInclude });
    if (!order) throw NotFound('Order not found');
    if (req.user.role === 'SHOP' && req.user.branchId && order.branchId !== req.user.branchId) {
      throw Forbidden('Order belongs to a different branch');
    }
    res.json(order);
  } catch (e) { next(e); }
});

// Public tracking lookup — no auth required, by order number.
//
// Includes a redacted diagnosis (problem/solution/cost/time) and, while the
// order is WAITING_APPROVAL with a PENDING approval, the single-use approval
// token so the track page can submit the customer's decision inline. The
// token is already a one-shot capability (invalidated on first decision in
// /orders/approve), so exposing it here simply lets the customer act from
// either the WhatsApp link or their own tracking page.
r.get('/track/:orderNumber', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { orderNumber: req.params.orderNumber },
      include: {
        customer: { select: { name: true, nameAr: true } },
        branch: true,
        items: true,
        diagnosis: true,
        services: true,
        history: { orderBy: { updatedAt: 'asc' }, select: { status: true, updatedAt: true } },
      },
    });
    if (!order) throw NotFound('Order not found');
    const isAwaiting = order.status === 'WAITING_APPROVAL' && order.approvalStatus === 'PENDING';
    // Redact phone / value from public view.
    res.json({
      orderNumber: order.orderNumber,
      status: order.status,
      createdAt: order.createdAt,
      etaAt: order.etaAt,
      quotedAt: order.quotedAt,
      branch: order.branch,
      customer: order.customer,
      items: order.items,
      services: order.services,
      diagnosis: order.diagnosis && {
        problem: order.diagnosis.problem,
        solution: order.diagnosis.solution,
        materialsRequired: order.diagnosis.materialsRequired,
        estimatedCost: order.diagnosis.estimatedCost,
        estimatedTimeHours: order.diagnosis.estimatedTimeHours,
      },
      approvalStatus: order.approvalStatus,
      approvedAt:     order.approvedAt,
      rejectedAt:     order.rejectedAt,
      approvalNote:   order.approvalNote,
      approvalToken:  isAwaiting ? order.approvalToken : null,
      history: order.history,
    });
  } catch (e) { next(e); }
});

// ── Public approval endpoints ──────────────────────────────────────────────
// Both endpoints are unauthenticated — the `approvalToken` (16 random bytes,
// 128 bits) is the capability. It's issued when a diagnosis is filed and is
// consumed on first decision to prevent replay.

// GET /orders/approve/:token — load the redacted quote for the customer page.
r.get('/approve/:token', async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { approvalToken: req.params.token },
      include: {
        customer: { select: { name: true, nameAr: true } },
        branch: { select: { nameEn: true, nameAr: true } },
        items: true,
        diagnosis: true,
      },
    });
    if (!order) throw NotFound('Approval link is invalid or has already been used.');
    res.json({
      orderNumber:    order.orderNumber,
      status:         order.status,
      approvalStatus: order.approvalStatus,
      approvedAt:     order.approvedAt,
      rejectedAt:     order.rejectedAt,
      customer:       order.customer,
      branch:         order.branch,
      items:          order.items,
      diagnosis:      order.diagnosis,
      quotedAt:       order.quotedAt,
    });
  } catch (e) { next(e); }
});

// POST /orders/approve — customer submits their decision.
r.post('/approve', validate({ body: ApprovalDecisionSchema }), async (req, res, next) => {
  try {
    const { token, decision, note } = req.body;
    const order = await prisma.order.findUnique({
      where: { approvalToken: token },
      include: { customer: true, items: true, diagnosis: true },
    });
    if (!order) throw NotFound('Approval link is invalid or has already been used.');
    if (order.approvalStatus !== 'PENDING') {
      throw Unprocessable(`This quote has already been ${order.approvalStatus.toLowerCase()}.`);
    }
    if (order.status !== 'WAITING_APPROVAL') {
      throw Unprocessable(`Order is no longer awaiting approval.`);
    }

    const now = new Date();
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.order.update({
        where: { id: order.id },
        data: {
          approvalStatus: decision,
          approvalToken:  null, // single-use — invalidate immediately
          approvedAt:     decision === 'APPROVED' ? now : null,
          rejectedAt:     decision === 'REJECTED' ? now : null,
          approvalNote:   note ?? null,
        },
        include: { customer: true, items: true, diagnosis: true },
      });
      await tx.orderHistory.create({
        data: {
          orderId: order.id,
          status:  row.status,
          note:    decision === 'APPROVED'
            ? `Customer approved quote${note ? `: ${note}` : ''}`
            : `Customer rejected quote${note ? `: ${note}` : ''}`,
        },
      });
      return row;
    });

    // Notify the customer of the recorded decision. Fire-and-forget — the
    // approval itself succeeded even if WhatsApp is down.
    if (updated.customer?.phone) {
      const phone = normalisePhone(updated.customer.phone);
      if (phone) {
        const trigger = decision === 'APPROVED' ? TRIGGERS.APPROVAL_CONFIRMED : TRIGGERS.APPROVAL_REJECTED;
        const message = renderMessage(trigger, { order: updated });
        enqueueMessage({ orderId: updated.id, phone, message, trigger });
      }
    }

    res.json({
      ok: true,
      decision,
      orderNumber:    updated.orderNumber,
      approvalStatus: updated.approvalStatus,
    });
  } catch (e) { next(e); }
});

// ── PATCH /orders/:id/status — state transition ────────────────────────────
r.patch('/:id/status', requireAuth, validate({ body: UpdateStatusSchema }), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: { diagnosis: true },
    });
    if (!order) throw NotFound('Order not found');

    assertTransition({
      from: order.status,
      to: req.body.status,
      role: req.user.role,
      hasDiagnosis: !!order.diagnosis,
      approvalStatus: order.approvalStatus,
    });

    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: req.body.status,
        history: {
          create: {
            status:         req.body.status,
            previousStatus: order.status,
            role:           req.user.role,
            note:           req.body.note,
            updatedById:    req.user.id,
          },
        },
      },
      include: orderInclude,
    });
    await recalcOrderPriority(prisma, order.id).catch(() => {});
    notifyStatus({ order: updated, status: req.body.status });
    publishOrderEvent({
      type: 'order_status_changed',
      orderId: order.id,
      orderNumber: updated.orderNumber,
      from: order.status,
      to: req.body.status,
      role: req.user.role,
    });
    res.json(updated);
  } catch (e) { next(e); }
});

// PATCH /orders/:id/transition — alias of the status PATCH per
// Docs/WORKFLOW_STATE_MACHINE_ENGINE.md §7. Accepts `{ toState, note }` and
// reuses the same engine path.
r.patch('/:id/transition', requireAuth, validate({ body: TransitionSchema }), async (req, res, next) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id }, include: { diagnosis: true } });
    if (!order) throw NotFound('Order not found');
    assertTransition({
      from: order.status,
      to: req.body.toState,
      role: req.user.role,
      hasDiagnosis: !!order.diagnosis,
      approvalStatus: order.approvalStatus,
    });
    const updated = await prisma.order.update({
      where: { id: order.id },
      data: {
        status: req.body.toState,
        history: { create: {
          status:         req.body.toState,
          previousStatus: order.status,
          role:           req.user.role,
          note:           req.body.note,
          updatedById:    req.user.id,
        } },
      },
      include: orderInclude,
    });
    await recalcOrderPriority(prisma, order.id).catch(() => {});
    notifyStatus({ order: updated, status: req.body.toState });
    publishOrderEvent({
      type: 'order_status_changed',
      orderId: order.id,
      orderNumber: updated.orderNumber,
      from: order.status,
      to: req.body.toState,
      role: req.user.role,
    });
    res.json(updated);
  } catch (e) { next(e); }
});

// ── PATCH /orders/:id — mutable non-workflow fields ────────────────────────
r.patch('/:id', requireAuth, validate({ body: UpdateOrderSchema }), async (req, res, next) => {
  try {
    if (req.body.priority === 'URGENT') {
      const reason = await checkUrgentQuota(prisma, req.user);
      if (reason) throw Unprocessable(reason);
    }
    await prisma.order.update({
      where: { id: req.params.id },
      data: req.body,
    });
    // Priority flag or declaredValue may have changed — re-score.
    await recalcOrderPriority(prisma, req.params.id).catch(() => {});
    const fresh = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: orderInclude,
    });
    res.json(fresh);
  } catch (e) { next(e); }
});

// POST /orders/recalc-priority — admin-triggered bulk recalculation.
// Also acts as the cron hook when run by an external scheduler.
r.post('/recalc-priority', requireAuth, requireRole('ADMIN'), async (_req, res, next) => {
  try {
    const n = await recalcAllPriorities(prisma);
    res.json({ ok: true, recalculated: n });
  } catch (e) { next(e); }
});

// ── DELETE — admin only, soft-close by setting CLOSED via history? We just forbid
r.delete('/:id', requireAuth, requireRole('ADMIN'), async (req, res, next) => {
  try {
    await prisma.order.delete({ where: { id: req.params.id } });
    res.status(204).end();
  } catch (e) { next(e); }
});

export default r;
