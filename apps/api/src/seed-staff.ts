/**
 * Creates one demo staff account for every role, for development and testing.
 * The Owner comes from seed.ts (SEED_OWNER_*); this adds the other roles.
 *
 *   SEED_STAFF_PASSWORD   password for every demo account (required, 10+ characters)
 *   SEED_STAFF_DOMAIN     email domain, default example.com
 *
 * Safe to run on every start: accounts that already exist are left alone.
 * Refuses to run when the back office is served over https (production),
 * unless SEED_STAFF_ALLOW_PRODUCTION=true.
 */
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { ROLE_LABELS, type BuiltInRole } from "./common/permissions.js";
import { prisma } from "./prisma/prisma.js";

const DEMO_STAFF: { role: Exclude<BuiltInRole, "OWNER">; local: string; name: string }[] = [
  { role: "STORE_MANAGER", local: "manager", name: "Morgan Manager" },
  { role: "CATALOG_EDITOR", local: "catalog", name: "Casey Catalog" },
  { role: "SUPPORT_AGENT", local: "support", name: "Sam Support" },
  { role: "MARKETER", local: "marketing", name: "Mia Marketing" },
];

async function main() {
  const publicUrl = process.env.BETTER_AUTH_URL ?? process.env.PUBLIC_URL ?? "";
  if (publicUrl.startsWith("https://") && process.env.SEED_STAFF_ALLOW_PRODUCTION !== "true") {
    console.warn("[seed-staff] Skipped: the back office runs over https, so demo accounts are not created. Invite real staff from Settings → Users and permissions.");
    return;
  }
  const password = process.env.SEED_STAFF_PASSWORD;
  if (!password || password.length < 10) throw new Error("SEED_STAFF_PASSWORD must be set and at least 10 characters");
  const domain = (process.env.SEED_STAFF_DOMAIN?.trim() || "example.com").toLowerCase();

  const owner = await prisma.user.findFirst({ where: { role: "OWNER" }, orderBy: { createdAt: "asc" } });
  console.log(`[seed-staff] ${ROLE_LABELS.OWNER.padEnd(15)} ${owner ? `${owner.email} (from SEED_OWNER_*)` : "none yet, run seed.js first"}`);

  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  for (const s of DEMO_STAFF) {
    const email = `${s.local}@${domain}`;
    const label = ROLE_LABELS[s.role].padEnd(15);
    if (await prisma.user.findUnique({ where: { email } })) {
      console.log(`[seed-staff] ${label} ${email} (already exists, unchanged)`);
      continue;
    }
    const id = randomUUID();
    await prisma.$transaction([
      prisma.user.create({ data: { id, name: s.name, email, role: s.role, status: "ACTIVE", emailVerified: true, invitedById: owner?.id } }),
      prisma.account.create({ data: { id: randomUUID(), userId: id, accountId: id, providerId: "credential", password: passwordHash } }),
      prisma.auditLog.create({ data: { action: "STAFF_INVITED", actorId: owner?.id, targetId: id, email, metadata: { role: s.role, via: "seed-staff" } } }),
    ]);
    console.log(`[seed-staff] ${label} ${email} (created)`);
  }
  console.log("[seed-staff] Demo accounts use SEED_STAFF_PASSWORD and set up two-step sign-in on first sign-in.");
}

main()
  .catch((err) => {
    console.error("[seed-staff] failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
