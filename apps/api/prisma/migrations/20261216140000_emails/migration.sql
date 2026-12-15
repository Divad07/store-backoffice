-- Marketing: email templates, and the queue and log of emails to customers.

-- CreateEnum
CREATE TYPE "EmailStatus" AS ENUM ('QUEUED', 'SENDING', 'FAILED', 'SENT', 'DELIVERED', 'OPENED', 'CLICKED', 'BOUNCED', 'COMPLAINED');

-- CreateTable
CREATE TABLE "email_template" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "draftSubject" TEXT,
    "draftHtml" TEXT,
    "editedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "email_template_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "email_template_version" (
    "id" TEXT NOT NULL,
    "templateKey" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "subject" TEXT NOT NULL,
    "html" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "email_template_version_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_message" (
    "id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "orderId" TEXT,
    "toEmail" TEXT,
    "subject" TEXT NOT NULL,
    "html" TEXT,
    "text" TEXT,
    "status" "EmailStatus" NOT NULL DEFAULT 'QUEUED',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastError" TEXT,
    "providerId" TEXT,
    "resent" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),
    "deliveredAt" TIMESTAMP(3),
    "openedAt" TIMESTAMP(3),
    "clickedAt" TIMESTAMP(3),
    "bouncedAt" TIMESTAMP(3),
    "complainedAt" TIMESTAMP(3),

    CONSTRAINT "email_message_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "email_template_version_createdById_idx" ON "email_template_version"("createdById");

-- CreateIndex
CREATE UNIQUE INDEX "email_template_version_templateKey_number_key" ON "email_template_version"("templateKey", "number");

-- CreateIndex
CREATE UNIQUE INDEX "email_message_providerId_key" ON "email_message"("providerId");

-- CreateIndex
CREATE INDEX "email_message_status_nextAttemptAt_idx" ON "email_message"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "email_message_orderId_idx" ON "email_message"("orderId");

-- CreateIndex
CREATE INDEX "email_message_createdAt_idx" ON "email_message"("createdAt");

-- AddForeignKey
ALTER TABLE "email_template_version" ADD CONSTRAINT "email_template_version_templateKey_fkey" FOREIGN KEY ("templateKey") REFERENCES "email_template"("key") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_template_version" ADD CONSTRAINT "email_template_version_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "order"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- One row per email, all switched off. See src/marketing/templates.ts.
INSERT INTO "email_template" ("key") VALUES ('layout'), ('order_placed'), ('order_paid'), ('order_shipped'), ('order_delivered'), ('order_refunded'), ('order_cancelled');
