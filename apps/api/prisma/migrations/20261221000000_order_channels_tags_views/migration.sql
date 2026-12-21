-- Orders get a sales channel, tags and an archived state; lists get saved views per staff member.
-- Existing orders start in the Online store channel, untagged and not archived.

-- CreateEnum
CREATE TYPE "OrderChannel" AS ENUM ('ONLINE_STORE', 'INSTAGRAM', 'PHONE', 'IN_PERSON');

-- AlterTable
ALTER TABLE "order" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "channel" "OrderChannel" NOT NULL DEFAULT 'ONLINE_STORE',
ADD COLUMN     "tags" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- CreateTable
CREATE TABLE "saved_view" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "list" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "filters" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "saved_view_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "order_archivedAt_idx" ON "order"("archivedAt");

-- CreateIndex
CREATE INDEX "saved_view_staffId_list_idx" ON "saved_view"("staffId", "list");

-- AddForeignKey
ALTER TABLE "saved_view" ADD CONSTRAINT "saved_view_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
