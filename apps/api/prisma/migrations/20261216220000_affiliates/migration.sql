-- Affiliates: people who earn commission on orders placed with their code, and the emails they get.

-- AlterTable
ALTER TABLE "email_message" ADD COLUMN     "affiliateId" TEXT;

-- CreateTable
CREATE TABLE "affiliate" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "code" TEXT,
    "commissionRate" DECIMAL(5,2) NOT NULL,
    "discountRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,
    "deletedAt" TIMESTAMP(3),

    CONSTRAINT "affiliate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "affiliate_sale" (
    "orderId" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "rate" DECIMAL(5,2) NOT NULL,
    "base" DECIMAL(14,3) NOT NULL,
    "commission" DECIMAL(14,3) NOT NULL,
    "settled" DECIMAL(14,3) NOT NULL DEFAULT 0,
    "payoutId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "affiliate_sale_pkey" PRIMARY KEY ("orderId")
);

-- CreateTable
CREATE TABLE "affiliate_payout" (
    "id" TEXT NOT NULL,
    "affiliateId" TEXT NOT NULL,
    "currency" TEXT NOT NULL,
    "amount" DECIMAL(14,3) NOT NULL,
    "method" TEXT,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "affiliate_payout_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_email_key" ON "affiliate"("email");

-- CreateIndex
CREATE UNIQUE INDEX "affiliate_code_key" ON "affiliate"("code");

-- CreateIndex
CREATE INDEX "affiliate_sale_affiliateId_idx" ON "affiliate_sale"("affiliateId");

-- CreateIndex
CREATE INDEX "affiliate_sale_payoutId_idx" ON "affiliate_sale"("payoutId");

-- CreateIndex
CREATE INDEX "affiliate_payout_affiliateId_idx" ON "affiliate_payout"("affiliateId");

-- CreateIndex
CREATE INDEX "affiliate_payout_createdById_idx" ON "affiliate_payout"("createdById");

-- CreateIndex
CREATE INDEX "email_message_affiliateId_idx" ON "email_message"("affiliateId");

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "affiliate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_sale" ADD CONSTRAINT "affiliate_sale_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_sale" ADD CONSTRAINT "affiliate_sale_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "affiliate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_sale" ADD CONSTRAINT "affiliate_sale_payoutId_fkey" FOREIGN KEY ("payoutId") REFERENCES "affiliate_payout"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_payout" ADD CONSTRAINT "affiliate_payout_affiliateId_fkey" FOREIGN KEY ("affiliateId") REFERENCES "affiliate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "affiliate_payout" ADD CONSTRAINT "affiliate_payout_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Switched off, like the others.
INSERT INTO "email_template" ("key", "name", "trigger") VALUES
  ('affiliate_welcome', 'Affiliate welcome', 'affiliate_welcome'),
  ('affiliate_sale', 'Affiliate sale', 'affiliate_sale'),
  ('affiliate_payout', 'Affiliate payout', 'affiliate_payout');
