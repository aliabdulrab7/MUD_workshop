-- WhatsApp notification log — every outbound attempt is recorded.

CREATE TYPE "WhatsappStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');
CREATE TYPE "WhatsappTrigger" AS ENUM (
  'ORDER_CREATED',
  'ARRIVED_AT_WORKSHOP',
  'REPAIR_STARTED',
  'REPAIR_COMPLETED',
  'READY_FOR_PICKUP',
  'MANUAL'
);

CREATE TABLE "WhatsappMessage" (
  "id"               TEXT NOT NULL PRIMARY KEY,
  "orderId"          TEXT NOT NULL,
  "phone"            TEXT NOT NULL,
  "message"          TEXT NOT NULL,
  "status"           "WhatsappStatus"  NOT NULL DEFAULT 'PENDING',
  "trigger"          "WhatsappTrigger" NOT NULL DEFAULT 'MANUAL',
  "providerResponse" TEXT,
  "attempt"          INTEGER NOT NULL DEFAULT 1,
  "sentAt"           TIMESTAMP(3),
  "createdAt"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsappMessage_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "WhatsappMessage_orderId_idx" ON "WhatsappMessage"("orderId");
CREATE INDEX "WhatsappMessage_status_idx"  ON "WhatsappMessage"("status");
