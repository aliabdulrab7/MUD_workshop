// Reference-data endpoints (branches, technicians, customers).
// The UI needs these to populate selects on the intake form & detail drawer.

import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';

const r = Router();

r.get('/branches', requireAuth, async (_req, res, next) => {
  try {
    res.json(await prisma.branch.findMany({ orderBy: { nameEn: 'asc' } }));
  } catch (e) { next(e); }
});

// Technicians list. Enriched with `activeCount` — the number of in-flight
// orders currently assigned to the technician — so the bulk-assign UI can
// surface capacity at a glance. "In-flight" = any order not yet delivered,
// closed, or handed back to the shop.
r.get('/technicians', requireAuth, async (_req, res, next) => {
  try {
    const ACTIVE_STATUSES = ['RECEIVED','INSPECTION','WAITING_APPROVAL','IN_REPAIR','QUALITY_CHECK','READY_FOR_RETURN'];
    const rows = await prisma.technician.findMany({
      orderBy: { nameEn: 'asc' },
      include: {
        _count: { select: { orders: { where: { status: { in: ACTIVE_STATUSES } } } } },
      },
    });
    res.json(rows.map(({ _count, ...t }) => ({ ...t, activeCount: _count.orders })));
  } catch (e) { next(e); }
});

r.get('/customers', requireAuth, async (req, res, next) => {
  try {
    const q = (req.query.q || '').toString().trim();
    const where = q
      ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { phone: { contains: q } }, { nameAr: { contains: q } }] }
      : {};
    res.json(await prisma.customer.findMany({ where, orderBy: { createdAt: 'desc' }, take: 50 }));
  } catch (e) { next(e); }
});

export default r;
