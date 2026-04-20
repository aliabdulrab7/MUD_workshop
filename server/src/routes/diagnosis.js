import crypto from 'node:crypto';
import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { DiagnosisSchema } from '../schemas/index.js';
import { notifyStatus, enqueueMessage, renderMessage, normalisePhone, TRIGGERS } from '../lib/whatsapp.js';
import { Conflict, NotFound, Unprocessable } from '../errors.js';

const r = Router();

// POST /diagnosis — workshop creates (or upserts) the diagnosis report for an order.
// Advances status to WAITING_APPROVAL when the order is still in INSPECTION,
// so the shop can present the estimate to the customer.
r.post('/', requireAuth, requireRole('WORKSHOP', 'ADMIN'), validate({ body: DiagnosisSchema }), async (req, res, next) => {
  try {
    const { orderId, ...data } = req.body;
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: { diagnosis: true } });
    if (!order) throw NotFound('Order not found');

    if (!['RECEIVED', 'INSPECTION', 'WAITING_APPROVAL'].includes(order.status)) {
      throw Unprocessable(`Diagnosis cannot be edited while order is ${order.status}`);
    }
    if (order.diagnosis) {
      throw Conflict('Diagnosis already exists for this order — use PUT to edit.');
    }

    const { diagnosis, transitioned, approvalToken } = await prisma.$transaction(async (tx) => {
      const diagnosis = await tx.diagnosisReport.create({ data: { orderId, ...data } });
      const transitioned = [];
      let approvalToken = null;
      const shouldAdvance = ['RECEIVED', 'INSPECTION'].includes(order.status);
      if (shouldAdvance) {
        // If still RECEIVED, nudge through INSPECTION first to keep the history complete.
        if (order.status === 'RECEIVED') {
          await tx.order.update({ where: { id: orderId }, data: { status: 'INSPECTION' } });
          await tx.orderHistory.create({ data: {
            orderId, status: 'INSPECTION', previousStatus: 'RECEIVED',
            role: req.user.role, updatedById: req.user.id,
            note: 'Auto-advanced on diagnosis creation',
          } });
          transitioned.push('INSPECTION');
        }
        // Mint a single-use approval token. 32 hex chars = 128 bits — unguessable
        // and safe to embed in a public URL. Consumed on decision in /orders/approve.
        approvalToken = crypto.randomBytes(16).toString('hex');
        await tx.order.update({
          where: { id: orderId },
          data: {
            status: 'WAITING_APPROVAL',
            quotedAt: new Date(),
            approvalStatus: 'PENDING',
            approvalToken,
            approvedAt: null,
            rejectedAt: null,
            approvalNote: null,
          },
        });
        await tx.orderHistory.create({ data: {
          orderId, status: 'WAITING_APPROVAL',
          previousStatus: order.status === 'RECEIVED' ? 'INSPECTION' : order.status,
          role: req.user.role, updatedById: req.user.id,
          note: 'Diagnosis filed; awaiting customer approval',
        } });
        transitioned.push('WAITING_APPROVAL');
      }
      return { diagnosis, transitioned, approvalToken };
    });
    if (transitioned.length) {
      const fresh = await prisma.order.findUnique({
        where: { id: orderId },
        include: { customer: true, items: true, diagnosis: true },
      });
      // Fire standard status notifications (INSPECTION if we nudged through it),
      // but suppress the default WAITING_APPROVAL message so we can send the
      // richer APPROVAL_REQUEST (with cost + secure token link) instead.
      for (const status of transitioned) {
        if (status === 'WAITING_APPROVAL') continue;
        notifyStatus({ order: fresh, status });
      }
      if (approvalToken && fresh?.customer?.phone) {
        const phone = normalisePhone(fresh.customer.phone);
        if (phone) {
          const message = renderMessage(TRIGGERS.APPROVAL_REQUEST, { order: fresh, approvalToken });
          enqueueMessage({ orderId: fresh.id, phone, message, trigger: TRIGGERS.APPROVAL_REQUEST });
        }
      }
    }
    res.status(201).json(diagnosis);
  } catch (e) { next(e); }
});

// PUT /diagnosis/:orderId — replace existing diagnosis fields.
r.put('/:orderId', requireAuth, requireRole('WORKSHOP', 'ADMIN'), validate({ body: DiagnosisSchema.omit({ orderId: true }) }), async (req, res, next) => {
  try {
    const existing = await prisma.diagnosisReport.findUnique({ where: { orderId: req.params.orderId } });
    if (!existing) throw NotFound('Diagnosis not found for that order');
    const updated = await prisma.diagnosisReport.update({ where: { orderId: req.params.orderId }, data: req.body });
    res.json(updated);
  } catch (e) { next(e); }
});

// GET /diagnosis/:orderId
r.get('/:orderId', requireAuth, async (req, res, next) => {
  try {
    const d = await prisma.diagnosisReport.findUnique({ where: { orderId: req.params.orderId } });
    if (!d) throw NotFound('No diagnosis for this order');
    res.json(d);
  } catch (e) { next(e); }
});

export default r;
