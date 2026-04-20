-- Link WORKSHOP User to a Technician record so barcode scans can attribute
-- work to the scanning tech via req.user.technicianId.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "technicianId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "User_technicianId_key" ON "User" ("technicianId");
ALTER TABLE "User" ADD CONSTRAINT "User_technicianId_fkey"
  FOREIGN KEY ("technicianId") REFERENCES "Technician" ("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
