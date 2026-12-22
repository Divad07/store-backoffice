import type { Prisma } from "@prisma/client";
import { prisma } from "../prisma/prisma.js";

export type AuditAction =
  | "SIGN_IN_SUCCESS"
  | "SIGN_IN_PASSWORD_OK_2FA_PENDING"
  | "SIGN_IN_FAILED"
  | "SIGN_IN_2FA_FAILED"
  | "SIGN_IN_BLOCKED"
  | "ACCOUNT_LOCKED"
  | "SIGN_OUT"
  | "SIGN_OUT_EVERYWHERE"
  | "SESSION_REVOKED"
  | "SESSION_IDLE_TIMEOUT"
  | "TWO_FACTOR_ENABLED"
  | "TWO_FACTOR_METHOD_CHANGED"
  | "PASSWORD_RESET_REQUESTED"
  | "PASSWORD_RESET"
  | "PASSWORD_CHANGED"
  | "STAFF_INVITED"
  | "STAFF_INVITE_RESENT"
  | "STAFF_ROLE_CHANGED"
  | "STAFF_DISABLED"
  | "STAFF_ENABLED"
  | "STAFF_SESSIONS_ENDED"
  | "ROLE_PERMISSIONS_CHANGED"
  | "ROLE_CREATED"
  | "ROLE_RENAMED"
  | "ROLE_DELETED"
  | "STORE_SETTINGS_CHANGED"
  | "SHIPPING_SETTINGS_CHANGED"
  | "PAYMENT_SETTINGS_CHANGED"
  | "PRODUCT_CREATED"
  | "PRODUCT_UPDATED"
  | "PRODUCTS_CHANNEL_CHANGED"
  | "PRODUCT_DELETED"
  // Also counts towards AI_DAILY_LIMIT.
  | "PRODUCT_TEXT_REQUESTED"
  | "PRICE_CHANGED"
  | "CATALOG_IMPORTED"
  | "STOCK_ADJUSTED"
  | "LOW_STOCK_LEVEL_CHANGED"
  | "CATALOG_GROUP_CREATED"
  | "CATALOG_GROUP_UPDATED"
  | "CATALOG_GROUP_DELETED"
  | "PAGE_CREATED"
  | "PAGE_UPDATED"
  | "PAGE_DELETED"
  | "BANNER_CREATED"
  | "BANNER_UPDATED"
  | "BANNER_DELETED"
  | "BLOG_POST_CREATED"
  | "BLOG_POST_UPDATED"
  | "BLOG_POST_DELETED"
  | "MEDIA_UPLOADED"
  | "MEDIA_UPDATED"
  | "MEDIA_DELETED"
  | "WEBSITE_SETTINGS_CHANGED"
  // Customer entries never hold names or contact details, so erasing a customer leaves none behind.
  | "CUSTOMER_CREATED"
  | "CUSTOMER_UPDATED"
  | "CUSTOMER_DELETED"
  | "CUSTOMER_EXPORTED"
  | "CUSTOMER_NOTE_ADDED"
  | "CUSTOMER_NOTE_DELETED"
  | "CUSTOMER_SUBSCRIBED"
  | "CUSTOMER_UNSUBSCRIBED"
  // Several at once: only how many.
  | "CUSTOMERS_EXPORTED"
  | "CUSTOMERS_IMPORTED"
  | "CUSTOMERS_TAGGED"
  // Order entries hold the number and amounts, never who bought.
  | "ORDER_CREATED"
  | "ORDERS_EXPORTED"
  | "ORDERS_ARCHIVED"
  | "ORDERS_UNARCHIVED"
  | "ORDERS_TAGGED"
  | "ORDER_TAGS_CHANGED"
  | "ORDER_NOTE_CHANGED"
  | "ORDER_CONTACT_CHANGED"
  | "ORDER_EDITED"
  | "ORDER_HELD"
  | "ORDER_RELEASED"
  | "ORDER_PAID"
  | "ORDER_REFUNDED"
  | "ORDER_SHIPPED"
  | "ORDER_DELIVERED"
  | "ORDER_RETURNED"
  | "ORDER_CANCELLED"
  | "ORDER_NOTE_ADDED"
  | "ORDER_NOTE_DELETED"
  | "ORDER_EMAIL_RESENT"
  | "ORDER_EMAIL_SENT"
  | "TICKET_CREATED"
  | "TICKET_UPDATED"
  | "TICKET_CLOSED"
  | "TICKET_REOPENED"
  | "TICKET_NOTE_ADDED"
  | "TICKET_NOTE_DELETED"
  | "TICKET_REPLIED"
  | "TICKET_CUSTOMER_MESSAGE_ADDED"
  | "TICKET_MESSAGE_DELETED"
  // Return entries hold the return and order numbers, never what the customer said.
  | "RETURN_CREATED"
  | "RETURN_UPDATED"
  | "RETURN_APPROVED"
  | "RETURN_REJECTED"
  | "RETURN_RECEIVED"
  | "RETURN_CLOSED"
  | "RETURN_CANCELLED"
  | "RETURN_NOTE_ADDED"
  | "RETURN_NOTE_DELETED"
  | "CANNED_REPLY_CREATED"
  | "CANNED_REPLY_UPDATED"
  | "CANNED_REPLY_DELETED"
  | "EMAIL_TEMPLATE_CREATED"
  | "EMAIL_TEMPLATE_RENAMED"
  | "EMAIL_TEMPLATE_DELETED"
  | "EMAIL_TEMPLATE_PUBLISHED"
  | "EMAIL_SWITCHED_ON"
  | "EMAIL_SWITCHED_OFF"
  | "DISCOUNT_CREATED"
  | "DISCOUNT_UPDATED"
  | "DISCOUNT_DELETED"
  // Affiliate entries hold the id and amounts, never the name, address or code.
  | "AFFILIATE_CREATED"
  | "AFFILIATE_UPDATED"
  | "AFFILIATE_DELETED"
  | "AFFILIATE_PAID"
  | "CAMPAIGN_CREATED"
  | "CAMPAIGN_DELETED"
  | "CAMPAIGN_SENT"
  | "CAMPAIGN_SCHEDULED"
  | "CAMPAIGN_CANCELLED"
  | "CAMPAIGN_STOPPED";

export interface AuditEntry {
  action: AuditAction;
  actorId?: string | null;
  targetId?: string | null;
  email?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Prisma.InputJsonValue;
}

/** Write an audit log entry. Never throws: auditing must not break sign-in. */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        action: entry.action,
        actorId: entry.actorId ?? null,
        targetId: entry.targetId ?? null,
        email: entry.email ?? null,
        ipAddress: entry.ipAddress ?? null,
        userAgent: entry.userAgent?.slice(0, 500) ?? null,
        metadata: entry.metadata,
      },
    });
  } catch (err) {
    console.error("[audit] failed to write entry", entry.action, err);
  }
}

/** Pull IP and user agent from a Headers object (Better Auth) or a Node request. */
export function clientInfo(headers?: Headers | Record<string, string | string[] | undefined> | null) {
  if (!headers) return { ipAddress: null, userAgent: null };
  const get = (name: string): string | null => {
    if (headers instanceof Headers) return headers.get(name);
    const v = headers[name];
    return Array.isArray(v) ? v[0] ?? null : v ?? null;
  };
  const forwarded = get("x-forwarded-for");
  const ipAddress = forwarded?.split(",")[0]?.trim() || get("x-real-ip") || null;
  return { ipAddress, userAgent: get("user-agent") };
}
