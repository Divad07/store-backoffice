-- Settings pages that were only explanations: Payments, Checkout, Policies, Domains and Languages.

-- AlterTable
ALTER TABLE "store_settings"
    ADD COLUMN "websiteUrl" TEXT,
    ADD COLUMN "locale" TEXT NOT NULL DEFAULT 'en-US',
    ADD COLUMN "requireEmail" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "requirePhone" BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN "defaultChannel" "OrderChannel" NOT NULL DEFAULT 'ONLINE_STORE',
    ADD COLUMN "invoiceNote" TEXT,
    ADD COLUMN "refundPolicyId" TEXT,
    ADD COLUMN "privacyPolicyId" TEXT,
    ADD COLUMN "shippingPolicyId" TEXT,
    ADD COLUMN "termsPolicyId" TEXT;

-- AddForeignKey
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_refundPolicyId_fkey" FOREIGN KEY ("refundPolicyId") REFERENCES "page"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_privacyPolicyId_fkey" FOREIGN KEY ("privacyPolicyId") REFERENCES "page"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_shippingPolicyId_fkey" FOREIGN KEY ("shippingPolicyId") REFERENCES "page"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_termsPolicyId_fkey" FOREIGN KEY ("termsPolicyId") REFERENCES "page"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreateTable
CREATE TABLE "payment_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "updatedById" TEXT,

    CONSTRAINT "payment_settings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_method" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "instructions" TEXT,
    "position" INTEGER NOT NULL,

    CONSTRAINT "payment_method_pkey" PRIMARY KEY ("id")
);

-- The methods the order screen suggested before they could be changed, so nothing changes until someone edits them.
INSERT INTO "payment_method" ("id", "name", "position") VALUES
    ('pm_cash', 'Cash', 0),
    ('pm_cod', 'Cash on delivery', 1),
    ('pm_bank', 'Bank transfer', 2),
    ('pm_card', 'Card', 3);
