-- The store's tax registration number (VAT, GST, TIN...), printed on invoices.

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN "taxId" TEXT;
