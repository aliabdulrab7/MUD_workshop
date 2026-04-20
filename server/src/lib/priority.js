// Auto-priority engine — Docs/AUTO_PRIORITY_ENGINE.md.
//
// Signals (weighted sum, capped at 100):
//   • time-in-system     +1 per hour in current workflow status (+10 past SLA)
//   • approval delay     +15 after 24h PENDING, +30 after 48h
//   • declared value     +20 ≥ 50k SAR, +10 ≥ 10k, +5 ≥ 1k
//   • shop URGENT flag   +40
//   • terminal states    0 (no urgency once DELIVERED/CLOSED)
//
// Classification:
//   0–25  LOW
//   26–50 NORMAL
//   51–75 HIGH
//   76+   URGENT
//
// The engine only updates priorityScore + the derived priority *level* when
// the level is engine-owned. A manual URGENT/HIGH flag from shop/admin
// persists and is treated as a floor (the engine will not downgrade it).

const SLA_HOURS = {
  RECEIVED:         24,
  INSPECTION:       12,
  WAITING_APPROVAL: 48,
  IN_REPAIR:        72,
  QUALITY_CHECK:    12,
  READY_FOR_RETURN: 24,
  RETURNED_TO_SHOP: 24,
  DELIVERED:        0,
  CLOSED:           0,
};

const TERMINAL = new Set(['DELIVERED', 'CLOSED']);

function hoursBetween(a, b) {
  if (!a) return 0;
  return Math.max(0, (new Date(b) - new Date(a)) / 36e5);
}

export function calculateScore(order, { now = new Date() } = {}) {
  if (TERMINAL.has(order.status)) return 0;

  let score = 0;

  // Signal 1 — time in current stage.
  const enteredAt = order.history?.length
    ? [...order.history].reverse().find(h => h.status === order.status)?.updatedAt ?? order.updatedAt
    : order.updatedAt;
  const hoursInStage = hoursBetween(enteredAt, now);
  score += Math.min(30, Math.floor(hoursInStage));
  const sla = SLA_HOURS[order.status] ?? 0;
  if (sla && hoursInStage > sla) score += 10;

  // Signal 2 — approval delay.
  if (order.status === 'WAITING_APPROVAL' && order.approvalStatus === 'PENDING' && order.quotedAt) {
    const waitHours = hoursBetween(order.quotedAt, now);
    if (waitHours >= 48) score += 30;
    else if (waitHours >= 24) score += 15;
  }

  // Signal 3 — declared value tier.
  const v = order.declaredValue ?? 0;
  if (v >= 50000) score += 20;
  else if (v >= 10000) score += 10;
  else if (v >= 1000) score += 5;

  // Signal 4 — manual URGENT flag.
  if (order.priority === 'URGENT') score += 40;
  else if (order.priority === 'HIGH' || order.priority === 'RUSH') score += 20;

  return Math.max(0, Math.min(100, Math.round(score)));
}

export function classifyLevel(score) {
  if (score >= 76) return 'URGENT';
  if (score >= 51) return 'HIGH';
  if (score >= 26) return 'NORMAL';
  return 'LOW';
}

// Decide the persisted priority value. A manual URGENT/HIGH flag is treated
// as a floor: the engine never downgrades below the shop's explicit setting.
export function reconcilePriority({ current, engineLevel }) {
  const rank = { LOW: 0, NORMAL: 1, RUSH: 2, HIGH: 2, URGENT: 3 };
  const cur = rank[current] ?? 1;
  const eng = rank[engineLevel] ?? 1;
  return eng > cur ? engineLevel : current;
}

// Recalculate + persist for a single order. Caller passes the prisma client
// (or transaction). Returns the new score.
export async function recalcOrderPriority(prisma, orderId) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { history: { orderBy: { updatedAt: 'asc' } } },
  });
  if (!order) return null;
  const score = calculateScore(order);
  const level = classifyLevel(score);
  const priority = reconcilePriority({ current: order.priority, engineLevel: level });
  await prisma.order.update({
    where: { id: orderId },
    data: { priorityScore: score, priority },
  });
  return { score, priority };
}

// Bulk recalc — used by the admin endpoint + cron-style job. Skips terminals.
export async function recalcAllPriorities(prisma) {
  const ids = await prisma.order.findMany({
    where: { status: { notIn: ['DELIVERED', 'CLOSED'] } },
    select: { id: true },
  });
  let n = 0;
  for (const { id } of ids) {
    await recalcOrderPriority(prisma, id);
    n++;
  }
  return n;
}

// Anti-abuse: max 3 URGENT flags per SHOP user per day (§10 of spec).
// ADMIN is exempt. Returns null if allowed, or the reason string if not.
export async function checkUrgentQuota(prisma, user) {
  if (!user || user.role !== 'SHOP') return null;
  const since = new Date(Date.now() - 24 * 36e5);
  const count = await prisma.order.count({
    where: {
      branchId: user.branchId ?? undefined,
      priority: 'URGENT',
      createdAt: { gte: since },
    },
  });
  if (count >= 3) return 'Shop has already flagged 3 URGENT orders in the last 24h.';
  return null;
}
