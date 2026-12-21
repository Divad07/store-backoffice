-- One note per customer, shown beside them. The timeline comments stay in "customer_note".

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "note" TEXT;
