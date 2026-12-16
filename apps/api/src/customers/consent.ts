/**
 * Who agreed to receive campaigns. Emails about someone's own order don't need this.
 *
 * Customer.subscribedAt says whether they are subscribed now, MarketingConsent how that came about. Both are changed
 * only here. Plain SQL for the customer, so its updatedAt stays and someone editing the customer isn't interrupted.
 */
import { ConflictException } from "@nestjs/common";
import type { ConsentReason, Prisma } from "@prisma/client";
import { z } from "zod";

export const consentSchema = z.discriminatedUnion("subscribed", [
  z.object({
    subscribed: z.literal(true),
    how: z.string("Enter how they agreed").trim().min(1, "Enter how they agreed").max(200, "Use 200 characters or fewer for how they agreed"),
  }),
  z.object({ subscribed: z.literal(false) }),
]);

/** Nothing happens if they already were. */
export async function subscribe(tx: Prisma.TransactionClient, customerId: string, note: string, createdById: string): Promise<boolean> {
  const [customer] = await tx.$queryRaw<{ email: string | null; subscribedAt: Date | null }[]>`SELECT email, "subscribedAt" FROM customer WHERE id = ${customerId} FOR UPDATE`;
  if (!customer || customer.subscribedAt) return false;
  if (!customer.email) throw new ConflictException({ code: "NO_ADDRESS", message: "This customer has no email address. Add one first." });
  await tx.$executeRaw`UPDATE customer SET "subscribedAt" = (now() AT TIME ZONE 'UTC') WHERE id = ${customerId}`;
  await tx.marketingConsent.create({ data: { customerId, subscribed: true, reason: "STAFF", note, createdById } });
  return true;
}

/** Nothing happens if they weren't subscribed. Campaign emails still waiting for them are never sent. */
export async function unsubscribe(tx: Prisma.TransactionClient, customerId: string, reason: ConsentReason, createdById: string | null = null): Promise<boolean> {
  const changed = await tx.$executeRaw`UPDATE customer SET "subscribedAt" = NULL WHERE id = ${customerId} AND "subscribedAt" IS NOT NULL`;
  if (!changed) return false;
  await tx.marketingConsent.create({ data: { customerId, subscribed: false, reason, createdById } });
  await tx.emailMessage.deleteMany({ where: { customerId, campaignId: { not: null }, status: "QUEUED" } });
  return true;
}
