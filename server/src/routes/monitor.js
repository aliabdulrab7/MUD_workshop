import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { addSubscriber } from '../lib/monitor.js';
import { STATUSES } from '../workflow.js';

const r = Router();

// Stage overload thresholds — anything above HIGH is painted red in the UI.
const OVERLOAD = { low: 3, med: 8 };

// SLA windows (hours) per stage. Anything older than this in a given stage
// is counted as delayed for the bottleneck view.
const SLA_HOURS = {
  RECEIVED:         24,
  INSPECTION:       12,
  WAITING_APPROVAL: 48,
  IN_REPAIR:        72,
  QUALITY_CHECK:    12,
  READY_FOR_RETURN: 24,
  RETURNED_TO_SHOP: 24,
};

const ACTIVE = STATUSES.filter(s => !['DELIVERED', 'CLOSED'].includes(s));

// Assembled snapshot (Docs/LIVE_WORKFLOW_EXECUTION_MONITOR.md §2 + §4).
r.get('/snapshot', requireAuth, requireRole('ADMIN', 'WORKSHOP'), async (_req, res, next) => {
  try {
    const orders = await prisma.order.findMany({
      where: { status: { in: ACTIVE } },
      include: {
        customer:   { select: { name: true, nameAr: true } },
        items:      { select: { itemType: true }, take: 1 },
        technician: { select: { id: true, nameEn: true, nameAr: true } },
        branch:     { select: { id: true, nameEn: true, nameAr: true, type: true } },
        history:    { orderBy: { updatedAt: 'desc' }, take: 1 },
      },
      orderBy: [{ priorityScore: 'desc' }, { createdAt: 'asc' }],
    });

    const now = Date.now();
    // Bucket by stage. `orders` holds the full list for the Control Tower
    // (puck rendering, flyout); `sample` keeps the legacy shape the existing
    // Monitor.jsx page consumes.
    const stages = Object.fromEntries(ACTIVE.map(s => [s, {
      status: s, count: 0, delayed: 0, avgHoursInStage: 0, sample: [], orders: [],
    }]));
    let totalHoursByStage = Object.fromEntries(ACTIVE.map(s => [s, 0]));

    // Technician load.
    const techLoad = new Map();
    // Priority buckets.
    const priorityBuckets = { URGENT: 0, HIGH: 0, NORMAL: 0, LOW: 0 };

    for (const o of orders) {
      const bucket = stages[o.status];
      if (!bucket) continue;
      bucket.count++;
      const enteredAt = o.history[0]?.updatedAt ?? o.updatedAt;
      const hoursInStage = Math.max(0, (now - new Date(enteredAt).getTime()) / 36e5);
      totalHoursByStage[o.status] += hoursInStage;
      const sla = SLA_HOURS[o.status] ?? 0;
      const isDelayed = sla > 0 && hoursInStage > sla;
      if (isDelayed) bucket.delayed++;
      const row = {
        orderId: o.id,
        orderNumber: o.orderNumber,
        customerName: o.customer?.name ?? null,
        customerNameAr: o.customer?.nameAr ?? null,
        itemType: o.items[0]?.itemType ?? null,
        branchId: o.branchId,
        branchNameEn: o.branch?.nameEn ?? null,
        branchNameAr: o.branch?.nameAr ?? null,
        technicianId: o.technicianId,
        technician: o.technician?.nameEn ?? null,
        technicianNameAr: o.technician?.nameAr ?? null,
        priority: o.priority,
        priorityScore: o.priorityScore,
        hoursInStage: Math.round(hoursInStage * 10) / 10,
        delayed: isDelayed,
      };
      bucket.orders.push(row);
      if (bucket.sample.length < 3) bucket.sample.push(row);
      if (o.technicianId && o.technician) {
        const t = techLoad.get(o.technicianId) || {
          id: o.technicianId, name: o.technician.nameEn, count: 0, urgent: 0,
        };
        t.count++;
        if (o.priority === 'URGENT') t.urgent++;
        techLoad.set(o.technicianId, t);
      }
      const pBucket = o.priority === 'URGENT' ? 'URGENT'
        : (o.priority === 'HIGH' || o.priority === 'RUSH') ? 'HIGH'
        : o.priority === 'LOW' ? 'LOW' : 'NORMAL';
      priorityBuckets[pBucket]++;
    }

    // Avg + heat colour per stage.
    for (const s of ACTIVE) {
      const st = stages[s];
      st.avgHoursInStage = st.count ? Math.round((totalHoursByStage[s] / st.count) * 10) / 10 : 0;
      st.load = st.count <= OVERLOAD.low ? 'low'
        : st.count <= OVERLOAD.med ? 'med' : 'high';
    }

    res.json({
      generatedAt: new Date().toISOString(),
      totalActive: orders.length,
      stages: ACTIVE.map(s => stages[s]),
      technicianLoad: [...techLoad.values()].sort((a, b) => b.count - a.count),
      priorityBuckets,
      slaHours: SLA_HOURS,
    });
  } catch (e) { next(e); }
});

// GET /monitor/stream — SSE channel pushing `order` events as orders move.
// Clients pair this with the snapshot for the initial paint. Token passed
// via `?token=` query since the EventSource browser API can't set headers.
r.get('/stream', async (req, res, next) => {
  try {
    // Accept token from header (manual curl) or query (EventSource).
    const bearer = req.headers.authorization?.replace(/^Bearer\s+/, '');
    const token = bearer || req.query.token;
    if (!token) return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'token required' } });
    const jwt = (await import('jsonwebtoken')).default;
    const { config } = await import('../config.js');
    let payload;
    try { payload = jwt.verify(token, config.jwtSecret); }
    catch { return res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'invalid token' } }); }
    if (!['ADMIN', 'WORKSHOP'].includes(payload.role)) {
      return res.status(403).json({ error: { code: 'FORBIDDEN', message: 'admin/workshop only' } });
    }

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();
    res.write(`event: hello\ndata: ${JSON.stringify({ ok: true })}\n\n`);
    // Heartbeat every 30s to keep proxies/nginx from dropping the connection.
    const hb = setInterval(() => { try { res.write(': heartbeat\n\n'); } catch {} }, 30_000);
    req.on('close', () => clearInterval(hb));
    addSubscriber(res);
  } catch (e) { next(e); }
});

export default r;
