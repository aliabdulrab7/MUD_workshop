-- Customer cost-approval: gates WAITING_APPROVAL → IN_REPAIR until the
-- customer confirms the quote via a single-use token link.

CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'REVISION_REQUESTED');

ALTER TABLE "Order"
  ADD COLUMN "approvalStatus" "ApprovalStatus",
  ADD COLUMN "approvalToken"  TEXT,
  ADD COLUMN "approvedAt"     TIMESTAMP(3),
  ADD COLUMN "rejectedAt"     TIMESTAMP(3),
  ADD COLUMN "approvalNote"   TEXT;

CREATE UNIQUE INDEX "Order_approvalToken_key" ON "Order"("approvalToken");
