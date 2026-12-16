-- Campaigns: emails to groups of customers who agreed to receive them, and the record of that agreement.
-- Existing customers start as not subscribed.

-- CreateEnum
CREATE TYPE "ConsentReason" AS ENUM ('STAFF', 'LINK', 'BOUNCED', 'COMPLAINED', 'EMAIL_CHANGED');

-- CreateEnum
CREATE TYPE "CampaignStatus" AS ENUM ('DRAFT', 'SCHEDULED', 'STARTED');

-- CreateEnum
CREATE TYPE "CampaignOrders" AS ENUM ('ANY', 'ORDERED', 'NEVER', 'RECENT', 'LAPSED');

-- AlterTable
ALTER TABLE "customer" ADD COLUMN     "subscribedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "email_message" ADD COLUMN     "campaignId" TEXT,
ADD COLUMN     "customerId" TEXT,
ADD COLUMN     "unsubscribeToken" TEXT,
ADD COLUMN     "unsubscribedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "marketing_consent" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "subscribed" BOOLEAN NOT NULL,
    "reason" "ConsentReason" NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "marketing_consent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "campaign" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "subject" TEXT NOT NULL DEFAULT '',
    "html" TEXT NOT NULL,
    "audienceTags" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "audienceOrders" "CampaignOrders" NOT NULL DEFAULT 'ANY',
    "audienceDays" INTEGER,
    "status" "CampaignStatus" NOT NULL DEFAULT 'DRAFT',
    "scheduledAt" TIMESTAMP(3),
    "startedAt" TIMESTAMP(3),
    "stoppedAt" TIMESTAMP(3),
    "recipients" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "campaign_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "marketing_consent_customerId_createdAt_idx" ON "marketing_consent"("customerId", "createdAt");

-- CreateIndex
CREATE INDEX "marketing_consent_createdById_idx" ON "marketing_consent"("createdById");

-- CreateIndex
CREATE INDEX "campaign_status_scheduledAt_idx" ON "campaign"("status", "scheduledAt");

-- CreateIndex
CREATE INDEX "campaign_createdById_idx" ON "campaign"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "email_message_unsubscribeToken_key" ON "email_message"("unsubscribeToken");

-- CreateIndex
CREATE INDEX "email_message_campaignId_idx" ON "email_message"("campaignId");

-- CreateIndex
CREATE INDEX "email_message_customerId_idx" ON "email_message"("customerId");

-- AddForeignKey
ALTER TABLE "marketing_consent" ADD CONSTRAINT "marketing_consent_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "marketing_consent" ADD CONSTRAINT "marketing_consent_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "campaign"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "campaign" ADD CONSTRAINT "campaign_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- What campaign emails count as in the log and the statistics. It isn't a template: each campaign has its own text.
INSERT INTO "email_template" ("key", "name", "trigger") VALUES ('campaign', 'Campaigns', 'campaign');
