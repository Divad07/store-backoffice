/**
 * Creates the first Owner account if no Owner exists yet.
 * Reads SEED_OWNER_EMAIL, SEED_OWNER_NAME and SEED_OWNER_PASSWORD.
 * Safe to run on every start: it does nothing once an Owner exists.
 */
import { randomUUID } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { prisma } from "./prisma/prisma.js";

async function main() {
  const email = process.env.SEED_OWNER_EMAIL?.trim().toLowerCase();
  const name = process.env.SEED_OWNER_NAME?.trim() || "Store Owner";
  const password = process.env.SEED_OWNER_PASSWORD;

  const owners = await prisma.user.count({ where: { role: "OWNER" } });
  if (owners > 0) {
    console.log("[seed] An Owner account already exists, nothing to do.");
    return;
  }
  if (!email || !password) {
    console.warn("[seed] No Owner yet. Set SEED_OWNER_EMAIL and SEED_OWNER_PASSWORD to create one.");
    return;
  }
  if (password.length < 10) throw new Error("SEED_OWNER_PASSWORD must be at least 10 characters");

  const id = randomUUID();
  const passwordHash = await hash(password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await prisma.$transaction([
    prisma.user.create({ data: { id, name, email, role: "OWNER", status: "ACTIVE", emailVerified: true } }),
    prisma.account.create({ data: { id: randomUUID(), userId: id, accountId: id, providerId: "credential", password: passwordHash } }),
    prisma.auditLog.create({ data: { action: "STAFF_INVITED", targetId: id, email, metadata: { role: "OWNER", via: "seed" } } }),
  ]);
  console.log(`[seed] Created Owner ${email}. You'll set up two-factor authentication on first sign-in.`);
}

main()
  .catch((err) => {
    console.error("[seed] failed:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
