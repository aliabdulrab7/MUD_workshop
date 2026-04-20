import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { STATUSES } from '../workflow.js';

const r = Router();

// GET /stats/status — counts per status, used by dashboard + orders filter chips.
r.get('/status', requireAuth, async (_req, res, next) => {
  try {
    const rows = await prisma.order.groupBy({ by: ['status'], _count: { _all: true } });
    const out = Object.fromEntries(STATUSES.map(s => [s, 0]));
    for (const row of rows) out[row.status] = row._count._all;
    res.json(out);
  } catch (e) { next(e); }
});

export default r;
