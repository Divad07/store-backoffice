import { Body, ConflictException, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Req } from "@nestjs/common";
import type { CannedReply, Prisma } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo, type AuditAction } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";

const MAX_REPLIES = 200;
const replySchema = z.object({
  title: z.string("Enter a title").trim().min(1, "Enter a title").max(80, "Use 80 characters or fewer for the title"),
  text: z.string("Enter the reply").trim().min(1, "Enter the reply").max(5000, "Use 5,000 characters or fewer for the reply"),
});
/** The version the person was editing. */
const versionSchema = z.object({ updatedAt: z.iso.datetime() });

const toReply = (r: CannedReply & { createdBy: { name: string } | null }) => ({ id: r.id, title: r.title, text: r.text, createdBy: r.createdBy?.name ?? null, updatedAt: r.updatedAt });
const include = { createdBy: { select: { name: true } } } as const;
const notFound = () => new NotFoundException({ code: "REPLY_NOT_FOUND", message: "This canned reply was deleted. Reload to see the others." });

/** Two replies with the same title can't be told apart in the list to choose from. */
async function requireFreeTitle(tx: Prisma.TransactionClient, title: string, exceptId?: string) {
  const taken = await tx.cannedReply.findFirst({ where: { title: { equals: title, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (taken) throw new ConflictException({ code: "TITLE_TAKEN", message: `There already is a canned reply called ${taken.title}. Choose another title.` });
}

/**
 * Answers support staff give often. They are text with fields such as {{first_name}}, filled in on screen when
 * one is put in a reply, so staff see exactly what the customer will get before sending it.
 */
@Controller("support/replies")
export class CannedRepliesController {
  @Get()
  @RequirePermission("support", "view")
  async list() {
    return (await prisma.cannedReply.findMany({ orderBy: [{ title: "asc" }, { id: "asc" }], include })).map(toReply);
  }

  @Post()
  @RequirePermission("support", "edit")
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(replySchema, body);
    const reply = await prisma.$transaction(async (tx) => {
      // One at a time, so two people can't take the same title or go over the limit together.
      await tx.$executeRaw`LOCK TABLE canned_reply IN SHARE ROW EXCLUSIVE MODE`;
      await requireFreeTitle(tx, input.title);
      if ((await tx.cannedReply.count()) >= MAX_REPLIES) throw new ConflictException({ code: "TOO_MANY_REPLIES", message: `You can have up to ${MAX_REPLIES} canned replies. Delete one you don't use first.` });
      return tx.cannedReply.create({ data: { ...input, createdById: me.user.id }, include });
    });
    await this.log("CANNED_REPLY_CREATED", reply, me, req);
    return toReply(reply);
  }

  /** Refused if someone else saved it since `updatedAt`. */
  @Put(":id")
  @RequirePermission("support", "edit")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(replySchema, body);
    const { updatedAt } = parse(versionSchema, body);
    const reply = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`LOCK TABLE canned_reply IN SHARE ROW EXCLUSIVE MODE`;
      if (!(await tx.cannedReply.findUnique({ where: { id } }))) throw notFound();
      await requireFreeTitle(tx, input.title, id);
      const { count } = await tx.cannedReply.updateMany({ where: { id, updatedAt: new Date(updatedAt) }, data: input });
      if (!count) throw new ConflictException({ code: "REPLY_CHANGED", message: "Someone else just changed this canned reply. Copy your text if you want to keep it, then reload." });
      return tx.cannedReply.findUniqueOrThrow({ where: { id }, include });
    });
    await this.log("CANNED_REPLY_UPDATED", reply, me, req);
    return toReply(reply);
  }

  /** Replies already sent with it stay as they are. */
  @Delete(":id")
  @HttpCode(204)
  @RequirePermission("support", "edit")
  async remove(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const reply = await prisma.cannedReply.findUnique({ where: { id } });
    if (!reply) throw notFound();
    const { count } = await prisma.cannedReply.deleteMany({ where: { id } });
    if (!count) throw notFound();
    await this.log("CANNED_REPLY_DELETED", reply, me, req);
  }

  private log(action: AuditAction, reply: { id: string; title: string }, me: StaffContext, req: Request) {
    return audit({ action, actorId: me.user.id, ...clientInfo(req.headers), targetId: reply.id, metadata: { title: reply.title } });
  }
}
