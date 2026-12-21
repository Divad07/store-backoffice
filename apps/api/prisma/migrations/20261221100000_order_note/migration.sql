-- One note per order, shown beside it. The timeline comments stay in "order_note".

-- AlterTable
ALTER TABLE "order" ADD COLUMN     "note" TEXT;
