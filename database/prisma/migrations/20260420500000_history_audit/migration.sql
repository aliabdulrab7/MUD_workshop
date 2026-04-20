-- Audit fields for order status history, per
-- Docs/PERMISSION_AND_WORKFLOW_GUARDS.md §8:
--   each change must record user_id, role, previous_status, new_status,
--   timestamp.
--
-- user_id (updatedById) and timestamp (updatedAt) already exist; this adds
-- the role and previousStatus columns. Both nullable — the first history
-- row for an order has no previousStatus, and historical rows written before
-- this migration have no role recorded.

ALTER TABLE "OrderHistory"
  ADD COLUMN "previousStatus" "OrderStatus",
  ADD COLUMN "role"           "Role";
