import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { SendWhatsappSchema } from '../schemas/index.js';
import {
  enqueueMessage,
  normalisePhone,
  renderMessage,
  STATUS_TRIGGER,
  TRIGGERS,
} from '../lib/whatsapp.js';
import { BadRequest, NotFound } from '../errors.js';

const r = Router();

// GET /whatsapp/order/:orderId — full message log for one order.
r.get('/order/:orderId', requireAuth, async (req, res, next) => {
  try {
    const messages = await prisma.whatsappMessage.findMany({
      where: { orderId: req.params.orderId },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ items: messages });
  } catch (e) { next(e); }
});

// GET /whatsapp — recent log across all orders (admin/ops view).
r.get('/', requireAuth, requireRole('ADMIN', 'SHOP'), async (req, res, next) => {
  try {
    const take = Math.min(Number(req.query.take || 50), 200);
    const items = await prisma.whatsappMessage.findMany({
      orderBy: { createdAt: 'desc' },
      take,
      include: { order: { select: { orderNumber: true } } },
    });
    res.json({ items });
  } catch (e) { next(e); }
});

// GET /whatsapp/preview — render a message + normalise the phone without
// enqueuing anything. Used by the client to pre-fill the Send WhatsApp modal
// or build a `wa.me` link with a status-appropriate template.
r.get('/preview', requireAuth, async (req, res, next) => {
  try {
    const orderId = String(req.query.orderId || '');
    if (!orderId) throw BadRequest('orderId is required');
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: true, items: true, diagnosis: true },
    });
    if (!order) throw NotFound('Order not found');

    // Trigger resolution: explicit `trigger` query param wins; otherwise derive
    // one from the order's current status (falls back to MANUAL).
    const raw = String(req.query.trigger || '').toUpperCase();
    const trigger = TRIGGERS[raw] || STATUS_TRIGGER[order.status] || TRIGGERS.MANUAL;
    const message = renderMessage(trigger, { order, approvalToken: order.approvalToken });
    const phone = normalisePhone(order.customer?.phone);

    res.json({ orderId, trigger, phone, message });
  } catch (e) { next(e); }
});

// POST /whatsapp/send — manual message. Phone defaults to the order's
// customer phone when omitted.
r.post('/send', requireAuth, requireRole('ADMIN', 'SHOP'), validate({ body: SendWhatsappSchema }), async (req, res, next) => {
  try {
    const { orderId, message, phone: overridePhone } = req.body;
    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: true, items: true },
    });
    if (!order) throw NotFound('Order not found');

    const rawPhone = overridePhone || order.customer?.phone;
    const phone = normalisePhone(rawPhone);
    if (!phone) throw BadRequest('Customer phone is missing or invalid.');

    const row = await enqueueMessage({ orderId, phone, message, trigger: 'MANUAL' });
    res.status(202).json(row);
  } catch (e) { next(e); }
});

export default r;
