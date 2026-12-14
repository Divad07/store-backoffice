import { Controller, Get, Query } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { z } from "zod";
import { RequirePermission } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";

const querySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  action: z.string().trim().optional(),
  q: z.string().trim().optional(),
});

@Controller("audit-logs")
@RequirePermission("settings", "edit")
export class AuditController {
  @Get()
  async list(@Query() query: unknown) {
    const { page, pageSize, action, q } = parse(querySchema, query);
    const where: Prisma.AuditLogWhereInput = {
      ...(action ? { action } : {}),
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: "insensitive" } },
              { ipAddress: { contains: q } },
              { actor: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {}),
    };
    const [total, items] = await prisma.$transaction([
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: { actor: { select: { id: true, name: true, email: true } } },
      }),
    ]);
    return { items, total, page, pageSize, pages: Math.max(1, Math.ceil(total / pageSize)) };
  }
}
