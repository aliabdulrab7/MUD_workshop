// Order workflow state machine.
//
// WORKSHOP_SYSTEM_SPEC.md defines 8 linear states. The UI prototype refines
// these into 9 states (adds WAITING_APPROVAL for quote approval, QUALITY_CHECK
// before release, and CLOSED as an archival terminal state). Transitions are
// strictly forward except QUALITY_CHECK → IN_REPAIR for rework after failing
// quality inspection.
//
// Docs/PERMISSION_AND_WORKFLOW_GUARDS.md requires per-transition role
// ownership. We map the doc's semantic owners onto the 9-state enum:
//
//   SHOP    → confirms RECEIVED (intake) + DELIVERED + CLOSED
//   WORKSHOP→ everything from intake → return-to-shop, including the rework
//             loop (QUALITY_CHECK → IN_REPAIR) and handing the piece back
//             (READY_FOR_RETURN → RETURNED_TO_SHOP). Per doc Example 3.
//   ADMIN   → unrestricted (super-admin equivalent)
//
// Rules enforced here:
//   1. Transition must be in the allowed edge set (no skipping steps).
//   2. Caller's role must be in that edge's allow-list (ownership check).
//   3. Diagnosis must exist before advancing to IN_REPAIR.
//   4. Customer cost-approval must be APPROVED before IN_REPAIR.

import { BadRequest, Forbidden, Unprocessable } from './errors.js';

export const STATUSES = [
  'RECEIVED',
  'INSPECTION',
  'WAITING_APPROVAL',
  'IN_REPAIR',
  'QUALITY_CHECK',
  'READY_FOR_RETURN',
  'RETURNED_TO_SHOP',
  'DELIVERED',
  'CLOSED',
];

// Edge table keyed as `FROM → TO`. Each entry lists the roles authorised to
// make that transition. ADMIN is implicit on every edge (see canRoleTransition).
// Keep this in sync with client/src/data.js ROLE_TRANSITIONS.
export const ROLE_TRANSITIONS = {
  RECEIVED:         { INSPECTION:       ['WORKSHOP'] },
  INSPECTION:       { WAITING_APPROVAL: ['WORKSHOP'] },
  WAITING_APPROVAL: { IN_REPAIR:        ['WORKSHOP'] },
  IN_REPAIR:        { QUALITY_CHECK:    ['WORKSHOP'] },
  QUALITY_CHECK:    { READY_FOR_RETURN: ['WORKSHOP'],
                      IN_REPAIR:        ['WORKSHOP'] },
  READY_FOR_RETURN: { RETURNED_TO_SHOP: ['WORKSHOP'] },
  RETURNED_TO_SHOP: { DELIVERED:        ['SHOP'] },
  DELIVERED:        { CLOSED:           ['SHOP'] },
  CLOSED:           {},
};

// Back-compat export used by client/server alike: the legal edge set without
// role information. Derived from ROLE_TRANSITIONS so there's one source of
// truth.
export const TRANSITIONS = Object.fromEntries(
  Object.entries(ROLE_TRANSITIONS).map(([from, edges]) => [from, Object.keys(edges)]),
);

export function canTransition(from, to) {
  return !!ROLE_TRANSITIONS[from]?.[to];
}

export function canRoleTransition(role, from, to) {
  if (!canTransition(from, to)) return false;
  if (role === 'ADMIN') return true;
  return ROLE_TRANSITIONS[from][to].includes(role);
}

// The first status a user with this role could move the order into, used by
// the bulk-action button to pick a sensible default target. Returns null if
// no edge is available to them from `from`.
export function nextStatusForRole(from, role) {
  const edges = ROLE_TRANSITIONS[from] || {};
  for (const [to, roles] of Object.entries(edges)) {
    if (role === 'ADMIN' || roles.includes(role)) return to;
  }
  return null;
}

export function nextStatus(from) {
  return TRANSITIONS[from]?.[0] ?? null;
}

// Validate a requested status change; throws on violation.
//
// Params:
//   from, to        — OrderStatus enum values
//   role            — caller's role
//   hasDiagnosis    — boolean: does the order have a DiagnosisReport?
//   approvalStatus  — ApprovalStatus | null: customer cost-approval state
// Docs/WORKFLOW_STATE_MACHINE_ENGINE.md §2 — declarative config surfaced over
// the API. The doc uses SHOP_ADMIN/WORKSHOP_ADMIN/TECHNICIAN/SUPER_ADMIN role
// names; we map those onto the live SHOP/WORKSHOP/ADMIN enum so one spec,
// one enum. `sideEffects` are informational — the actual triggers fire from
// route handlers (notifyStatus, approval token minting, etc).
export const WORKFLOW_CONFIG = {
  version: 1,
  states: STATUSES.map((id) => {
    const edges = ROLE_TRANSITIONS[id] || {};
    const next = Object.keys(edges);
    const roles = [...new Set(next.flatMap(to => edges[to]))];
    return {
      id,
      next,
      allowedRoles: roles.length ? roles : ['ADMIN'],
      terminal: next.length === 0,
    };
  }),
  transitions: Object.entries(ROLE_TRANSITIONS).flatMap(([from, edges]) =>
    Object.entries(edges).map(([to, roles]) => ({ from, to, allowedRoles: roles })),
  ),
  // Gate conditions enforced by assertTransition (not role-based).
  gates: [
    { on: 'IN_REPAIR', requires: 'diagnosis.exists' },
    { on: 'IN_REPAIR', requires: 'approval.APPROVED', except: { from: 'QUALITY_CHECK' } },
  ],
};

export function assertTransition({ from, to, role, hasDiagnosis, approvalStatus }) {
  if (!STATUSES.includes(to)) {
    throw BadRequest(`Unknown status "${to}"`);
  }
  if (from === to) {
    throw Unprocessable(`Order is already in status "${to}"`);
  }
  if (!canTransition(from, to)) {
    throw Unprocessable(
      `Invalid transition ${from} → ${to}. Allowed: ${(TRANSITIONS[from] || []).join(', ') || '(none)'}`,
    );
  }

  // Ownership gate — per Docs/PERMISSION_AND_WORKFLOW_GUARDS.md:
  //   Step 1 (role check) + Step 3 (ownership) are folded together here.
  if (!canRoleTransition(role, from, to)) {
    const allowed = ROLE_TRANSITIONS[from][to].join(' or ');
    throw Forbidden(
      `Your role (${role}) cannot move an order ${from} → ${to}. Required: ${allowed}.`,
    );
  }

  // Rule: diagnosis must exist before IN_REPAIR begins.
  if (to === 'IN_REPAIR' && !hasDiagnosis) {
    throw Unprocessable('Cannot start repair before a diagnosis report exists.');
  }

  // Rule: customer must have explicitly approved the quoted cost before
  // the workshop may start repair work. Skip when the edge is the rework
  // loop (QUALITY_CHECK → IN_REPAIR) — approval is already recorded.
  if (to === 'IN_REPAIR' && from !== 'QUALITY_CHECK' && approvalStatus !== 'APPROVED') {
    throw Unprocessable(
      'Cannot start repair until the customer approves the estimated cost.',
    );
  }
}
