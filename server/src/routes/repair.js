import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { RepairSchema } from '../schemas/index.js';
import { notifyStatus } from '../lib/whatsapp.js';
import { Conflict, NotFound, Unprocessable } from '../errors.js';

const r = Router();

// POST /repair — workshop files the completion report. Advances status to QUALITY_CHECK.
r.post('/', requireAuth, requireRole('WORKSHOP', 'ADMIN'), validate({ body: RepairSchema }), async (req, res, next) => {
  try {
    const { orderId, ...data } = req.body;
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: { repair: true, diagnosis: true } });
    if (!order) throw NotFound('Order not found');
    if (!order.diagnosis) throw Unprocessable('Cannot file a repair report before diagnosis exists.');
    if (order.repair) throw Conflict('Repair report already exists — use PUT to edit.');
    if (order.status !== 'IN_REPAIR') {
      throw Unprocessable(`Repair report can only be filed while order is IN_REPAIR (current: ${order.status})`);
    }

    const result = await prisma.$transaction(async (tx) => {
      const repair = await tx.repairReport.create({ data: { orderId, ...data } });
      await tx.order.update({ where: { id: orderId }, data: { status: 'QUALITY_CHECK' } });
      await tx.orderHistory.create({ data: {
        orderId, status: 'QUALITY_CHECK', previousStatus: 'IN_REPAIR',
        role: req.user.role, updatedById: req.user.id,
        note: 'Repair filed; moved to QC',
      } });
      return repair;
    });
    const fresh = await prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: true, items: true },
    });
    notifyStatus({ order: fresh, status: 'QUALITY_CHECK' });
    res.status(201).json(result);
  } catch (e) { next(e); }
});

// PUT /repair/:orderId
r.put('/:orderId', requireAuth, requireRole('WORKSHOP', 'ADMIN'), validate({ body: RepairSchema.omit({ orderId: true }) }), async (req, res, next) => {
  try {
    const existing = await prisma.repairReport.findUnique({ where: { orderId: req.params.orderId } });
    if (!existing) throw NotFound('Repair report not found for that order');
    const updated = await prisma.repairReport.update({ where: { orderId: req.params.orderId }, data: req.body });
    res.json(updated);
  } catch (e) { next(e); }
});

// GET /repair/:orderId
r.get('/:orderId', requireAuth, async (req, res, next) => {
  try {
    const report = await prisma.repairReport.findUnique({ where: { orderId: req.params.orderId } });
    if (!report) throw NotFound('No repair report for this order');
    res.json(report);
  } catch (e) { next(e); }
});

export default r;
