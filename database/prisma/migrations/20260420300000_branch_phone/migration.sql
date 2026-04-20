-- Optional phone for each branch, surfaced to customers on the public track
-- page (`Contact branch` button → tel:<digits>) and usable for internal WA.
ALTER TABLE "Branch" ADD COLUMN "phone" TEXT;
