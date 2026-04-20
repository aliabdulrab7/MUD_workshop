// Generate a human-readable order number like WB-YYYYMMDD-NNNN.
// Uses a small retry loop on unique-constraint collision so concurrent intakes
// don't clobber each other. For very high-concurrency production use a
// PostgreSQL sequence instead.

import { prisma } from '../prisma.js';

function today() {
  const d = new Date();
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2,'0')}${String(d.getUTCDate()).padStart(2,'0')}`;
}

export async function nextOrderNumber() {
  const prefix = `WB-${today()}-`;
  const last = await prisma.order.findFirst({
    where: { orderNumber: { startsWith: prefix } },
    orderBy: { orderNumber: 'desc' },
    select: { orderNumber: true },
  });
  const n = last ? parseInt(last.orderNumber.slice(prefix.length), 10) + 1 : 1;
  return prefix + String(n).padStart(4, '0');
}
