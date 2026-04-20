// Bulk scanning endpoint.
//
// Four write-modes plus a read-only lookup:
//
//   • arrival  — RECEIVED         → INSPECTION          (workshop intake)
//   • return   — READY_FOR_RETURN → RETURNED_TO_SHOP    (outbound back to shop)
//   • start    — WAITING_APPROVAL → IN_REPAIR           (technician picks up work)
//   • finish   — IN_REPAIR        → QUALITY_CHECK       (technician hands to QC)
//   • lookup   — no mutation, just returns the current order
//
// Each mutating scan is fully validated against the workflow state machine and
// creates an OrderHistory entry tagged with the scan mode in the note field.
//
// `start` and `finish` are designed for technicians whose only interface is a
// barcode scanner. On `start`, the order's `technicianId` is auto-set from the
// scanning user's linked Technician (User.technicianId) if not already assigned.
// `finish` requires a `workDone` note so we can file a RepairReport in the same
// transaction — preserving the "every IN_REPAIR → QUALITY_CHECK produces a
// report" audit trail.

import { Router } from 'express';
import { prisma } from '../prisma.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { ScanSchema } from '../schemas/index.js';
import { assertTransition } from '../workflow.js';
import { notifyStatus } from '../lib/whatsapp.js';
import { recalcOrderPriority } from '../lib/priority.js';
import { publishOrderEvent } from '../lib/monitor.js';
import { NotFound, Unprocessable, Forbidden } from '../errors.js';

const r = Router();

const SCAN_TRANSITION = {
  arrival: { from: 'RECEIVED',         to: 'INSPECTION'       },
  return:  { from: 'READY_FOR_RETURN', to: 'RETURNED_TO_SHOP' },
  start:   { from: 'WAITING_APPROVAL', to: 'IN_REPAIR'        },
  finish:  { from: 'IN_REPAIR',        to: 'QUALITY_CHECK'    },
};

r.post('/', requireAuth, validate({ body: ScanSchema }), async (req, res, next) => {
  try {
    const { orderCode, mode, note, workDone } = req.body;

    const order = await prisma.order.findUnique({
      where: { orderNumber: orderCode.trim().toUpperCase() },
      include: { diagnosis: true, repair: true, customer: true, items: true },
    });
    if (!order) throw NotFound(`No order matches code "${orderCode}"`);

    if (mode === 'lookup') {
      return res.json({ mode, ok: true, order });
    }

    const spec = SCAN_TRANSITION[mode];
    if (!spec) throw Unprocessable(`Unknown scan mode "${mode}"`);

    // Idempotency: if the scan would be a no-op (already past the target
    // state), return a soft success so the scanner UI doesn't error-flash.
    if (order.status === spec.to) {
      return res.json({ mode, ok: true, skipped: true, order });
    }

    // Technician attribution for start/finish — the scanning user must be a
    // WORKSHOP (or ADMIN) user linked to a Technician row. ADMIN is allowed
    // without a link for ops/recovery.
    let scanningTechId = null;
    if (mode === 'start' || mode === 'finish') {
      if (!['WORKSHOP', 'ADMIN'].includes(req.user.role)) {
        throw Forbidden('Only workshop users can start or finish work');
      }
      const u = await prisma.user.findUnique({
        where: { id: req.user.id },
        select: { technicianId: true },
      });
      scanningTechId = u?.technicianId ?? null;
      if (req.user.role === 'WORKSHOP' && !scanningTechId) {
        throw Unprocessable('This login is not linked to a technician record — ask an admin to link it first.');
      }
      // If the order has a technician assigned, enforce that the scanner matches.
      // Admin override: ADMIN can scan anyone's work without being blocked.
      if (req.user.role === 'WORKSHOP' && order.technicianId && order.technicianId !== scanningTechId) {
        throw Forbidden('This order is assigned to a different technician.');
      }
    }

    if (mode === 'finish' && !workDone) {
      throw Unprocessable('A short "work done" note is required to finish a repair.');
    }

    assertTransition({
      from: order.status,
      to: spec.to,
      role: req.user.role,
      hasDiagnosis: !!order.diagnosis,
      approvalStatus: order.approvalStatus,
    });

    const updated = await prisma.$transaction(async (tx) => {
      // On START — claim the order for the scanning tech if unassigned.
      const extraData = {};
      if (mode === 'start' && !order.technicianId && scanningTechId) {
        extraData.technicianId = scanningTechId;
      }

      // On FINISH — create / update the repair report in the same txn.
      if (mode === 'finish') {
        if (order.repair) {
          await tx.repairReport.update({
            where: { orderId: order.id },
            data: { workDone, notes: `Filed via barcode scan by ${req.user.name}` },
          });
        } else {
          await tx.repairReport.create({
            data: {
              orderId: order.id,
              workDone,
              notes: `Filed via barcode scan by ${req.user.name}`,
            },
          });
        }
      }

      const row = await tx.order.update({
        where: { id: order.id },
        data: {
          status: spec.to,
          ...extraData,
          history: {
            create: {
              status: spec.to,
              previousStatus: order.status,
              role: req.user.role,
              updatedById: req.user.id,
              note: note || `Bulk scan: ${mode}`,
            },
          },
        },
        include: { customer: true, items: true, branch: true, technician: true },
      });
      return row;
    });

    // Fire-and-forget side effects — same pattern as /orders/:id/status.
    recalcOrderPriority(prisma, updated.id).catch(() => {});
    publishOrderEvent({
      type: 'order',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      from: order.status,
      to: spec.to,
      role: req.user.role,
      timestamp: Date.now(),
    });
    notifyStatus({ order: updated, status: spec.to });

    res.json({ mode, ok: true, order: updated });
  } catch (e) { next(e); }
});

export default r;
