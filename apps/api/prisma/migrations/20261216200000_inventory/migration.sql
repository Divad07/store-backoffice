-- Inventory: a record of every stock change, and an optional low-stock level per variant.

-- CreateEnum
CREATE TYPE "StockReason" AS ENUM ('OPENING', 'ORDER_PLACED', 'ORDER_CANCELLED', 'ORDER_RETURNED', 'IMPORTED', 'RECEIVED', 'DAMAGED', 'LOST', 'COUNTED', 'OTHER', 'REMOVED');

-- AlterTable
ALTER TABLE "product_variant" ADD COLUMN "lowStockAt" INTEGER,
    ADD CONSTRAINT "product_variant_lowStockAt_check" CHECK ("lowStockAt" >= 0);

-- CreateTable
CREATE TABLE "stock_movement" (
    "id" SERIAL NOT NULL,
    "variantId" TEXT,
    "title" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "optionValues" TEXT[],
    "reason" "StockReason" NOT NULL,
    "change" INTEGER NOT NULL,
    "stockAfter" INTEGER NOT NULL,
    "note" TEXT,
    "orderId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_movement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_movement_variantId_id_idx" ON "stock_movement"("variantId", "id");
CREATE INDEX "stock_movement_orderId_idx" ON "stock_movement"("orderId");
CREATE INDEX "stock_movement_createdById_idx" ON "stock_movement"("createdById");

-- AddForeignKey
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_variantId_fkey" FOREIGN KEY ("variantId") REFERENCES "product_variant"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "stock_movement" ADD CONSTRAINT "stock_movement_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The history starts with what is in stock today.
INSERT INTO "stock_movement" ("variantId", "title", "sku", "optionValues", "reason", "change", "stockAfter")
SELECT v."id", p."title", v."sku", v."optionValues", 'OPENING', v."stock", v."stock"
FROM "product_variant" v JOIN "product" p ON p."id" = v."productId"
WHERE v."stock" > 0;
