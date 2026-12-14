import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";
import { config } from "../config.js";

/**
 * One Prisma client for the whole process. It is shared by Better Auth
 * (which lives outside Nest's dependency injection) and by Nest services.
 */
export const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.DATABASE_URL }),
});
