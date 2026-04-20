-- Initial migration — created manually to ship alongside the schema.
-- For dev, you can rebuild with `npx prisma migrate reset`.

CREATE TYPE "Role" AS ENUM ('SHOP', 'WORKSHOP', 'ADMIN');
CREATE TYPE "ItemType" AS ENUM ('RING','BRACELET','NECKLACE','EARRINGS','PENDANT','WATCH','BAND','OTHER');
CREATE TYPE "Material" AS ENUM ('GOLD','SILVER','PLATINUM','MIXED');
CREATE TYPE "OrderStatus" AS ENUM ('RECEIVED','INSPECTION','WAITING_APPROVAL','IN_REPAIR','QUALITY_CHECK','READY_FOR_RETURN','RETURNED_TO_SHOP','DELIVERED','CLOSED');
CREATE TYPE "Priority" AS ENUM ('LOW','NORMAL','RUSH');
CREATE TYPE "PhotoType" AS ENUM ('BEFORE_FRONT','BEFORE_BACK','BEFORE_DAMAGE','AFTER_FINAL');

CREATE TABLE "Branch" (
  "id"     TEXT NOT NULL PRIMARY KEY,
  "nameEn" TEXT NOT NULL,
  "nameAr" TEXT NOT NULL
);

CREATE TABLE "User" (
  "id"           TEXT NOT NULL PRIMARY KEY,
  "email"        TEXT NOT NULL UNIQUE,
  "passwordHash" TEXT NOT NULL,
  "name"         TEXT NOT NULL,
  "role"         "Role" NOT NULL,
  "branchId"     TEXT,
  "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"    TIMESTAMP(3) NOT NULL,
  CONSTRAINT "User_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "Branch"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE TABLE "Technician" (
  "id"     TEXT NOT NULL PRIMARY KEY,
  "nameEn" TEXT NOT NULL,
  "nameAr" TEXT NOT NULL,
  "skill"  TEXT NOT NULL
);

CREATE TABLE "Customer" (
  "id"        TEXT NOT NULL PRIMARY KEY,
  "name"      TEXT NOT NULL,
  "nameAr"    TEXT,
  "phone"     TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Customer_phone_idx" ON "Customer"("phone");

CREATE TABLE "Order" (
  "id"            TEXT NOT NULL PRIMARY KEY,
  "orderNumber"   TEXT NOT NULL UNIQUE,
  "status"        "OrderStatus" NOT NULL DEFAULT 'RECEIVED',
  "priority"      "Priority" NOT NULL DEFAULT 'NORMAL',
  "customerId"    TEXT NOT NULL,
  "branchId"      TEXT NOT NULL,
  "technicianId"  TEXT,
  "declaredValue" DOUBLE PRECISION,
  "intakeNotes"   TEXT,
  "workshopNotes" TEXT,
  "etaAt"         TIMESTAMP(3),
  "quotedAt"      TIMESTAMP(3),
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Order_customerId_fkey"   FOREIGN KEY ("customerId")   REFERENCES "Customer"("id")   ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Order_branchId_fkey"     FOREIGN KEY ("branchId")     REFERENCES "Branch"("id")     ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "Order_technicianId_fkey" FOREIGN KEY ("technicianId") REFERENCES "Technician"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "Order_status_idx"       ON "Order"("status");
CREATE INDEX "Order_branchId_idx"     ON "Order"("branchId");
CREATE INDEX "Order_technicianId_idx" ON "Order"("technicianId");

CREATE TABLE "JewelryItem" (
  "id"              TEXT NOT NULL PRIMARY KEY,
  "orderId"         TEXT NOT NULL,
  "itemType"        "ItemType" NOT NULL,
  "material"        "Material" NOT NULL DEFAULT 'GOLD',
  "weight"          DOUBLE PRECISION,
  "stoneType"       TEXT,
  "description"     TEXT,
  "quantity"        INTEGER NOT NULL DEFAULT 1,
  "intakeNotes"     TEXT,
  "customerRequest" TEXT,
  CONSTRAINT "JewelryItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "OrderService" (
  "id"      TEXT NOT NULL PRIMARY KEY,
  "orderId" TEXT NOT NULL,
  "nameEn"  TEXT NOT NULL,
  "nameAr"  TEXT,
  "price"   DOUBLE PRECISION NOT NULL,
  CONSTRAINT "OrderService_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "OrderHistory" (
  "id"          TEXT NOT NULL PRIMARY KEY,
  "orderId"     TEXT NOT NULL,
  "status"      "OrderStatus" NOT NULL,
  "note"        TEXT,
  "updatedById" TEXT,
  "updatedAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OrderHistory_orderId_fkey"     FOREIGN KEY ("orderId")     REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "OrderHistory_updatedById_fkey" FOREIGN KEY ("updatedById") REFERENCES "User"("id")  ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE INDEX "OrderHistory_orderId_idx" ON "OrderHistory"("orderId");

CREATE TABLE "DiagnosisReport" (
  "id"                 TEXT NOT NULL PRIMARY KEY,
  "orderId"            TEXT NOT NULL UNIQUE,
  "problem"            TEXT NOT NULL,
  "solution"           TEXT NOT NULL,
  "materialsRequired"  TEXT,
  "estimatedCost"      DOUBLE PRECISION NOT NULL,
  "estimatedTimeHours" INTEGER NOT NULL,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL,
  CONSTRAINT "DiagnosisReport_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "RepairReport" (
  "id"             TEXT NOT NULL PRIMARY KEY,
  "orderId"        TEXT NOT NULL UNIQUE,
  "workDone"       TEXT NOT NULL,
  "materialsAdded" TEXT,
  "finalWeight"    DOUBLE PRECISION,
  "notes"          TEXT,
  "completedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RepairReport_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "Photo" (
  "id"         TEXT NOT NULL PRIMARY KEY,
  "orderId"    TEXT NOT NULL,
  "type"       "PhotoType" NOT NULL,
  "url"        TEXT NOT NULL,
  "mime"       TEXT,
  "sizeBytes"  INTEGER,
  "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Photo_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "Photo_orderId_idx" ON "Photo"("orderId");
