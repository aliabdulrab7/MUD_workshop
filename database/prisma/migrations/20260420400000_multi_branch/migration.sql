-- Multi-branch metadata per Docs/MULTI_BRANCH_SYSTEM.md:
-- Branch.type distinguishes SHOP (many) vs WORKSHOP (exactly one — enforced
-- in the admin route). Branch.location is a short address line shown in the
-- admin UI. Branch.isActive lets admins deactivate a closed shop without
-- losing historical orders attached to it.
-- User.isActive mirrors the same soft-deactivation pattern.
-- User.mustChangePassword is set by the admin "reset password" action and
-- cleared by /auth/change-password.

CREATE TYPE "BranchType" AS ENUM ('SHOP', 'WORKSHOP');

ALTER TABLE "Branch"
  ADD COLUMN "type"     "BranchType" NOT NULL DEFAULT 'SHOP',
  ADD COLUMN "location" TEXT,
  ADD COLUMN "isActive" BOOLEAN      NOT NULL DEFAULT true;

ALTER TABLE "User"
  ADD COLUMN "isActive"           BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;
