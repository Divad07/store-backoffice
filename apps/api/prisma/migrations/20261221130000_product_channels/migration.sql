-- Products say which sales channels show them. Existing products start in both.

-- AlterTable
ALTER TABLE "product" ADD COLUMN     "channels" "OrderChannel"[] DEFAULT ARRAY['ONLINE_STORE', 'INSTAGRAM']::"OrderChannel"[];
