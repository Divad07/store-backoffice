-- Support inbox: the conversation on a ticket, replies emailed to the customer, and canned replies.

-- CreateEnum
CREATE TYPE "TicketMessageFrom" AS ENUM ('CUSTOMER', 'STAFF');

-- AlterTable
ALTER TABLE "ticket" ADD COLUMN     "lastMessageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "needsReply" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "email_message" ADD COLUMN     "ticketId" TEXT;

-- CreateTable
CREATE TABLE "ticket_message" (
    "id" TEXT NOT NULL,
    "ticketId" TEXT NOT NULL,
    "from" "TicketMessageFrom" NOT NULL,
    "text" TEXT NOT NULL,
    "authorId" TEXT,
    "emailId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_message_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "canned_reply" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "canned_reply_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ticket_message_emailId_key" ON "ticket_message"("emailId");

-- CreateIndex
CREATE INDEX "ticket_message_ticketId_createdAt_idx" ON "ticket_message"("ticketId", "createdAt");

-- CreateIndex
CREATE INDEX "ticket_message_authorId_idx" ON "ticket_message"("authorId");

-- CreateIndex
CREATE INDEX "canned_reply_createdById_idx" ON "canned_reply"("createdById");

-- CreateIndex
CREATE INDEX "ticket_status_needsReply_lastMessageAt_idx" ON "ticket"("status", "needsReply", "lastMessageAt");

-- CreateIndex
CREATE INDEX "email_message_ticketId_idx" ON "email_message"("ticketId");

-- AddForeignKey
ALTER TABLE "ticket_message" ADD CONSTRAINT "ticket_message_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "ticket"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_message" ADD CONSTRAINT "ticket_message_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ticket_message" ADD CONSTRAINT "ticket_message_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "email_message"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "canned_reply" ADD CONSTRAINT "canned_reply_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Tickets from before: the question was never answered here, so the open ones wait for a reply.
UPDATE "ticket" SET "lastMessageAt" = "createdAt", "needsReply" = ("status" = 'OPEN');

-- The email that takes a reply to the customer. It comes with the back office and is always on: the reply is written on the ticket.
INSERT INTO "email_template" ("key", "name", "trigger", "enabled") VALUES ('support_reply', 'Support reply', 'support_reply', true);
