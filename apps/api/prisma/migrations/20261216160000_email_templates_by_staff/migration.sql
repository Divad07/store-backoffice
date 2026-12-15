-- Staff can add their own email templates: each has a name and something that sends it.

-- AlterTable
ALTER TABLE "email_template" ADD COLUMN "name" TEXT,
ADD COLUMN "trigger" TEXT,
ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "deletedAt" TIMESTAMP(3);

-- The ones that were there: each is sent by the order step it is named after.
UPDATE "email_template" SET "trigger" = "key", "name" = CASE "key"
  WHEN 'layout' THEN 'Shared layout'
  WHEN 'order_placed' THEN 'Order placed'
  WHEN 'order_paid' THEN 'Payment received'
  WHEN 'order_shipped' THEN 'Order shipped'
  WHEN 'order_delivered' THEN 'Order delivered'
  WHEN 'order_refunded' THEN 'Refund'
  WHEN 'order_cancelled' THEN 'Order cancelled'
  ELSE "key" END;

ALTER TABLE "email_template" ALTER COLUMN "name" SET NOT NULL,
ALTER COLUMN "trigger" SET NOT NULL;

-- CreateIndex
CREATE INDEX "email_message_kind_idx" ON "email_message"("kind");

-- AddForeignKey
ALTER TABLE "email_message" ADD CONSTRAINT "email_message_kind_fkey" FOREIGN KEY ("kind") REFERENCES "email_template"("key") ON DELETE RESTRICT ON UPDATE CASCADE;
