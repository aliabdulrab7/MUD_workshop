-- Extend WhatsappTrigger with approval-related values.
-- Kept in its own migration because Postgres forbids ALTER TYPE ... ADD VALUE
-- inside a transaction, which Prisma wraps each migration file in.

ALTER TYPE "WhatsappTrigger" ADD VALUE IF NOT EXISTS 'APPROVAL_REQUEST';
ALTER TYPE "WhatsappTrigger" ADD VALUE IF NOT EXISTS 'APPROVAL_CONFIRMED';
ALTER TYPE "WhatsappTrigger" ADD VALUE IF NOT EXISTS 'APPROVAL_REJECTED';
