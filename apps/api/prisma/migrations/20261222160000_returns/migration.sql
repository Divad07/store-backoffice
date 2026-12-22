-- Returns (RMA): a customer sending back some or all of an order, from request to refund, exchange or store credit.

-- CreateEnum
CREATE TYPE "ReturnStatus" AS ENUM ('REQUESTED', 'APPROVED', 'RECEIVED', 'CLOSED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ReturnReason" AS ENUM ('DAMAGED', 'DEFECTIVE', 'WRONG_ITEM', 'WRONG_SIZE', 'NOT_AS_DESCRIBED', 'CHANGED_MIND', 'OTHER');

-- CreateEnum
CREATE TYPE "ReturnResolution" AS ENUM ('REFUND', 'EXCHANGE', 'STORE_CREDIT', 'NONE');

-- CreateTable
CREATE TABLE "return_request" (
    "id" TEXT NOT NULL,
    "number" SERIAL NOT NULL,
    "orderId" TEXT NOT NULL,
    "ticketId" TEXT,
    "status" "ReturnStatus" NOT NULL DEFAULT 'REQUESTED',
    "customerNote" TEXT,
    "decisionNote" TEXT,
    "carrier" TEXT,
    "trackingNumber" TEXT,
    "resolution" "ReturnResolution",
    "resolutionNote" TEXT,
    "refundId" TEXT,
    "createdById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "rejectedAt" TIMESTAMP(3),
    "receivedAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "return_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_item" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "reason" "ReturnReason" NOT NULL,
    "received" INTEGER,
    "restocked" INTEGER,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "return_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "return_note" (
    "id" TEXT NOT NULL,
    "returnId" TEXT NOT NULL,
    "authorId" TEXT,
    "text" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "return_note_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "return_request_number_key" ON "return_request"("number");

-- CreateIndex
CREATE UNIQUE INDEX "return_request_refundId_key" ON "return_request"("refundId");

-- CreateIndex
CREATE INDEX "return_request_status_number_idx" ON "return_request"("status", "number");

-- CreateIndex
CREATE INDEX "return_request_orderId_idx" ON "return_request"("orderId");

-- CreateIndex
CREATE INDEX "return_request_ticketId_idx" ON "return_request"("ticketId");

-- CreateIndex
CREATE INDEX "return_request_createdById_idx" ON "return_request"("createdById");

-- CreateIndex
CREATE INDEX "return_request_createdAt_idx" ON "return_request"("createdAt");

-- CreateIndex
CREATE INDEX "return_item_returnId_idx" ON "return_item"("returnId");

-- CreateIndex
CREATE INDEX "return_item_orderItemId_idx" ON "return_item"("orderItemId");

-- CreateIndex
CREATE INDEX "return_note_returnId_createdAt_idx" ON "return_note"("returnId", "createdAt");

-- CreateIndex
CREATE INDEX "return_note_authorId_idx" ON "return_note"("authorId");

-- AddForeignKey
ALTER TABLE "return_request" ADD CONSTRAINT "return_request_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "order"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_request" ADD CONSTRAINT "return_request_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_request" ADD CONSTRAINT "return_request_refundId_fkey" FOREIGN KEY ("refundId") REFERENCES "order_refund"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_request" ADD CONSTRAINT "return_request_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_item" ADD CONSTRAINT "return_item_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "return_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_item" ADD CONSTRAINT "return_item_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "order_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_note" ADD CONSTRAINT "return_note_returnId_fkey" FOREIGN KEY ("returnId") REFERENCES "return_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "return_note" ADD CONSTRAINT "return_note_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Return numbers start at RMA-1001.
ALTER SEQUENCE "return_request_number_seq" RESTART WITH 1001;

-- The emails customers get as their return moves along. Off until someone switches them on, like the order emails.
INSERT INTO "email_template" ("key", "name", "trigger") VALUES
  ('return_approved', 'Return approved', 'return_approved'),
  ('return_rejected', 'Return rejected', 'return_rejected'),
  ('return_received', 'Return received', 'return_received'),
  ('return_closed', 'Return completed', 'return_closed');
