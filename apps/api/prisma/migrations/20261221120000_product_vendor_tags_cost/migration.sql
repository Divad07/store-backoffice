-- Products get a vendor and tags; variants get what they cost the store.
-- Existing products start without a vendor, tags or costs.

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "vendor" TEXT;

-- AlterTable
ALTER TABLE "product_variant" ADD COLUMN     "costPerItem" DECIMAL(14,3);
