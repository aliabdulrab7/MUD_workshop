// WhatsApp notification service.
//
// Providers:
//   - "console" (default): logs to stdout, marks message SENT. No network call.
//   - "twilio":   uses Twilio's WhatsApp-over-SMS REST API.
//   - "meta":     Meta WhatsApp Business Cloud API.
//
// Every attempt is persisted to WhatsappMessage before dispatch, then the row
// is updated with SENT/FAILED + providerResponse. A failed send schedules up
// to 2 retries (3 attempts total) via setTimeout — good enough for the
// workshop's single-process deployment; a production rollout would want a
// real queue.

import { prisma } from '../prisma.js';
import { config } from '../config.js';

const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = [2_000, 10_000]; // between attempt 1→2, 2→3

// ── Phone normalisation ────────────────────────────────────────────────────
// Strip whitespace, punctuation, and leading zeros. If no leading `+` or
// country-code prefix, assume the default CC from config.

export function normalisePhone(raw) {
  if (!raw) return null;
  let s = String(raw).replace(/[\s\-().]/g, '');
  if (s.startsWith('00')) s = '+' + s.slice(2);
  if (!s.startsWith('+')) {
    // No CC → prepend default
    s = s.replace(/^0+/, '');
    s = '+' + config.whatsapp.defaultCountryCode + s;
  }
  // Must be digits after the +
  if (!/^\+\d{7,15}$/.test(s)) return null;
  return s;
}

// ── Message templates ──────────────────────────────────────────────────────
// Trigger → (customer, order, lang) → { en, ar }

export const TRIGGERS = {
  ORDER_CREATED:       'ORDER_CREATED',
  ARRIVED_AT_WORKSHOP: 'ARRIVED_AT_WORKSHOP',
  APPROVAL_REQUEST:    'APPROVAL_REQUEST',
  APPROVAL_CONFIRMED:  'APPROVAL_CONFIRMED',
  APPROVAL_REJECTED:   'APPROVAL_REJECTED',
  REPAIR_STARTED:      'REPAIR_STARTED',
  REPAIR_COMPLETED:    'REPAIR_COMPLETED',
  READY_FOR_PICKUP:    'READY_FOR_PICKUP',
  MANUAL:              'MANUAL',
};

// Our internal status → outbound notification trigger.
export const STATUS_TRIGGER = {
  RECEIVED:         TRIGGERS.ORDER_CREATED,
  INSPECTION:       TRIGGERS.ARRIVED_AT_WORKSHOP,
  IN_REPAIR:        TRIGGERS.REPAIR_STARTED,
  READY_FOR_RETURN: TRIGGERS.REPAIR_COMPLETED,
  RETURNED_TO_SHOP: TRIGGERS.READY_FOR_PICKUP,
};

function itemLabel(order) {
  const first = order.items?.[0];
  if (!first) return 'item';
  const t = (first.itemType || '').toLowerCase();
  const mat = (first.material || '').toLowerCase();
  return `${mat} ${t}`.trim() || 'item';
}

function trackingUrl(orderNumber) {
  return `${config.publicBaseUrl}/track/${orderNumber}`;
}

function approvalUrl(token) {
  return `${config.publicBaseUrl}/approve/${token}`;
}

function formatCost(order) {
  const n = order.diagnosis?.estimatedCost;
  if (n == null) return null;
  return `${n} BHD`;
}

export function renderMessage(trigger, { order, approvalToken }) {
  const name = order.customer?.name || 'there';
  const link = trackingUrl(order.orderNumber);
  const piece = itemLabel(order);
  const id = order.orderNumber;

  switch (trigger) {
    case TRIGGERS.ORDER_CREATED:
      return `Hello ${name},\n\nYour jewelry repair order has been created.\n\nOrder ID: ${id}\nItem: ${piece}\n\nTrack your order here:\n${link}`;
    case TRIGGERS.ARRIVED_AT_WORKSHOP:
      return `Hello ${name},\n\nYour jewelry item has arrived at our workshop and is being inspected.\n\nTrack status:\n${link}`;
    case TRIGGERS.APPROVAL_REQUEST: {
      const problem = order.diagnosis?.problem || 'See workshop notes';
      const cost    = formatCost(order) || 'pending';
      const url     = approvalToken ? approvalUrl(approvalToken) : link;
      return (
        `Hello ${name},\n\n` +
        `We have completed the inspection of your jewelry item.\n\n` +
        `Order ID: ${id}\nItem: ${piece}\n\n` +
        `Repair Details:\n- Problem: ${problem}\n- Estimated Cost: ${cost}\n\n` +
        `Please approve the repair to proceed:\n${url}`
      );
    }
    case TRIGGERS.APPROVAL_CONFIRMED:
      return `Hello ${name},\n\nYour repair has been approved and is now in progress.\n\nOrder ID: ${id}\n\nTrack:\n${link}`;
    case TRIGGERS.APPROVAL_REJECTED:
      return `Hello ${name},\n\nYour repair request has been cancelled as per your decision.\n\nOrder ID: ${id}`;
    case TRIGGERS.REPAIR_STARTED:
      return `Hello ${name},\n\nRepair work has started on your jewelry item.\n\nYou can track progress here:\n${link}`;
    case TRIGGERS.REPAIR_COMPLETED:
      return `Hello ${name},\n\nYour jewelry repair has been completed.\n\nThe item will be returned to the shop shortly.\n\nTrack order:\n${link}`;
    case TRIGGERS.READY_FOR_PICKUP:
      return `Hello ${name},\n\nYour jewelry item is ready for pickup.\n\nOrder ID: ${id}\n\nTrack order:\n${link}`;
    default:
      return `Hello ${name},\n\nUpdate on order ${id}.\n\nTrack:\n${link}`;
  }
}

// ── Provider dispatch ──────────────────────────────────────────────────────

async function dispatchConsole({ phone, message }) {
  // eslint-disable-next-line no-console
  console.log(`[whatsapp:console] → ${phone}\n${message}\n`);
  return { ok: true, raw: 'console-provider' };
}

async function dispatchTwilio({ phone, message }) {
  const { accountSid, authToken, from } = config.whatsapp.twilio;
  if (!accountSid || !authToken || !from) {
    return { ok: false, raw: 'twilio-not-configured' };
  }
  const url = `https://api.twilio.com/2010-04-01/Accounts/${accountSid}/Messages.json`;
  const body = new URLSearchParams({
    From: from.startsWith('whatsapp:') ? from : `whatsapp:${from}`,
    To:   `whatsapp:${phone}`,
    Body: message,
  });
  const auth = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  const text = await res.text();
  return { ok: res.ok, raw: text.slice(0, 2000) };
}

async function dispatchMeta({ phone, message }) {
  const { phoneNumberId, accessToken } = config.whatsapp.meta;
  if (!phoneNumberId || !accessToken) return { ok: false, raw: 'meta-not-configured' };
  const url = `https://graph.facebook.com/v18.0/${phoneNumberId}/messages`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp',
      to: phone.replace(/^\+/, ''),
      type: 'text',
      text: { body: message },
    }),
  });
  const text = await res.text();
  return { ok: res.ok, raw: text.slice(0, 2000) };
}

async function dispatch({ phone, message }) {
  switch (config.whatsapp.provider) {
    case 'twilio':  return dispatchTwilio({ phone, message });
    case 'meta':    return dispatchMeta({ phone, message });
    case 'console':
    default:        return dispatchConsole({ phone, message });
  }
}

// ── Public API ─────────────────────────────────────────────────────────────

// Enqueue an outbound message. Creates the DB row immediately, then fires the
// provider call in the background. Returns the created row (status: PENDING).
// Callers should NOT `await` the delivery — it's fire-and-forget.
export async function enqueueMessage({ orderId, phone, message, trigger = 'MANUAL' }) {
  const row = await prisma.whatsappMessage.create({
    data: { orderId, phone, message, trigger, status: 'PENDING', attempt: 1 },
  });
  // Fire-and-forget. Errors are swallowed inside send().
  send(row).catch(() => {});
  return row;
}

async function send(row) {
  if (!config.whatsapp.enabled) {
    await prisma.whatsappMessage.update({
      where: { id: row.id },
      data: { status: 'FAILED', providerResponse: 'whatsapp-disabled' },
    });
    return;
  }
  try {
    const { ok, raw } = await dispatch({ phone: row.phone, message: row.message });
    if (ok) {
      await prisma.whatsappMessage.update({
        where: { id: row.id },
        data: { status: 'SENT', sentAt: new Date(), providerResponse: raw?.slice(0, 2000) || null },
      });
      return;
    }
    await scheduleRetry(row, raw);
  } catch (err) {
    await scheduleRetry(row, err?.message || String(err));
  }
}

async function scheduleRetry(row, reason) {
  if (row.attempt >= MAX_ATTEMPTS) {
    await prisma.whatsappMessage.update({
      where: { id: row.id },
      data: { status: 'FAILED', providerResponse: reason?.slice(0, 2000) || null },
    });
    return;
  }
  const delay = RETRY_DELAY_MS[row.attempt - 1] ?? 10_000;
  setTimeout(async () => {
    try {
      const next = await prisma.whatsappMessage.create({
        data: {
          orderId: row.orderId,
          phone:   row.phone,
          message: row.message,
          trigger: row.trigger,
          status:  'PENDING',
          attempt: row.attempt + 1,
        },
      });
      // Mark original as FAILED so the log reflects the retry chain.
      await prisma.whatsappMessage.update({
        where: { id: row.id },
        data: { status: 'FAILED', providerResponse: `retry#${row.attempt}: ${reason || ''}`.slice(0, 2000) },
      });
      send(next).catch(() => {});
    } catch { /* swallow — we never want WA to crash the server */ }
  }, delay);
}

// Convenience: auto-send for a known status transition. Silently no-ops when
// the customer has no phone or the trigger isn't mapped.
export async function notifyStatus({ order, status }) {
  try {
    const trigger = STATUS_TRIGGER[status];
    if (!trigger) return null;
    if (!order?.customer?.phone) return null;
    const phone = normalisePhone(order.customer.phone);
    if (!phone) return null;
    const message = renderMessage(trigger, { order });
    return await enqueueMessage({ orderId: order.id, phone, message, trigger });
  } catch {
    return null;
  }
}
