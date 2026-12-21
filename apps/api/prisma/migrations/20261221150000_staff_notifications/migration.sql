-- The store's registered name, and emails to staff about orders and stock (Settings → Notifications).

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "legalName" TEXT,
ADD COLUMN     "summarySentOn" TEXT;

-- AlterTable
ALTER TABLE "user" ADD COLUMN     "notifyDailySummary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyLowStock" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "notifyNewOrder" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "product_variant" ADD COLUMN     "lowStockAlerted" BOOLEAN NOT NULL DEFAULT false;

-- What is low already isn't news.
UPDATE "product_variant" SET "lowStockAlerted" = true WHERE "stock" = 0 OR "stock" <= COALESCE("lowStockAt", 5);
