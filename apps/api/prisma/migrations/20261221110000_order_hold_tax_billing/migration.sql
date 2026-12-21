-- Orders can be put on hold and edited, and keep a billing address, shipping method and included tax.
-- Existing orders get none of these: they show no tax, and bill to the shipping address.

-- AlterEnum
ALTER TYPE "StockReason" ADD VALUE 'ORDER_CHANGED' BEFORE 'IMPORTED';

-- AlterTable
ALTER TABLE "order" ADD COLUMN     "billingAddress" JSONB,
ADD COLUMN     "heldAt" TIMESTAMP(3),
ADD COLUMN     "holdReason" TEXT,
ADD COLUMN     "shippingMethod" TEXT,
ADD COLUMN     "taxAmount" DECIMAL(14,3),
ADD COLUMN     "taxName" TEXT,
ADD COLUMN     "taxRate" DECIMAL(5,2);

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "shipsFrom" TEXT,
ADD COLUMN     "taxName" TEXT,
ADD COLUMN     "taxRate" DECIMAL(5,2);
