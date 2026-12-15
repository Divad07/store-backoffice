import { randomBytes, randomUUID } from "node:crypto";
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { auth } from "../auth/auth.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { getRole, getRoles } from "../common/rbac.js";
import { getStoreName } from "../store/store-settings.js";
import { parse } from "../common/zod.js";
import { config } from "../config.js";
import { sendMail } from "../mail/mailer.js";
import { prisma } from "../prisma/prisma.js";

const inviteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().toLowerCase().email(),
  role: z.string().min(1),
});
const updateSchema = z.object({ role: z.string().min(1) });

/** Roles are data now (built-in + custom), so check the role exists. */
async function assertRoleExists(role: string) {
  if (!(await getRole(role))) throw new BadRequestException({ code: "ROLE_NOT_FOUND", message: "That role doesn't exist. Reload the page and try again." });
}

const staffSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  status: true,
  twoFactorEnabled: true,
  twoFactorMethod: true,
  lastSignInAt: true,
  createdAt: true,
} as const;

/** Staff accounts: invite, change role, disable, end sessions. Owner only (Settings: edit). */
@Controller("staff")
@RequirePermission("settings", "edit")
export class StaffController {
  @Get()
  async list() {
    const now = new Date();
    const users = await prisma.user.findMany({
      select: { ...staffSelect, _count: { select: { sessions: { where: { expiresAt: { gt: now } } } } } },
      orderBy: [{ status: "asc" }, { name: "asc" }],
    });
    const roles = await getRoles();
    return users.map(({ _count, ...u }) => ({
      ...u,
      roleLabel: roles.find((r) => r.id === u.role)?.name ?? u.role,
      twoFactorMethod: u.twoFactorEnabled ? (u.twoFactorMethod ?? "email") : null,
      activeSessions: _count.sessions,
    }));
  }

  @Post("invite")
  async invite(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const data = parse(inviteSchema, body);
    await assertRoleExists(data.role);
    const exists = await prisma.user.findUnique({ where: { email: data.email } });
    if (exists) throw new ConflictException({ code: "EMAIL_TAKEN", message: "A staff member with this email already exists" });

    const user = await prisma.user.create({
      data: { id: randomUUID(), name: data.name, email: data.email, role: data.role, status: "INVITED", invitedById: me.user.id },
      select: staffSelect,
    });
    await this.sendInvite(user.id, user.email, user.name, me.user.name);
    await audit({ action: "STAFF_INVITED", actorId: me.user.id, targetId: user.id, email: user.email, ...clientInfo(req.headers), metadata: { role: data.role } });
    return user;
  }

  @Post(":id/resend-invite")
  @HttpCode(204)
  async resendInvite(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const user = await this.find(id);
    if (user.status !== "INVITED") throw new BadRequestException({ code: "NOT_INVITED", message: "This person has already accepted their invite" });
    await this.sendInvite(user.id, user.email, user.name, me.user.name);
    await audit({ action: "STAFF_INVITE_RESENT", actorId: me.user.id, targetId: user.id, email: user.email, ...clientInfo(req.headers) });
  }

  @Patch(":id")
  async update(@Param("id") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { role } = parse(updateSchema, body);
    await assertRoleExists(role);
    const user = await this.find(id);
    if (user.role === role) return user;
    if (user.role === "OWNER") await this.assertNotLastOwner(user.id);
    const updated = await prisma.user.update({ where: { id }, data: { role }, select: staffSelect });
    await audit({ action: "STAFF_ROLE_CHANGED", actorId: me.user.id, targetId: id, email: user.email, ...clientInfo(req.headers), metadata: { from: user.role, to: role } });
    return updated;
  }

  @Post(":id/disable")
  async disable(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    if (id === me.user.id) throw new BadRequestException({ code: "SELF", message: "You can't disable your own account" });
    const user = await this.find(id);
    if (user.role === "OWNER") await this.assertNotLastOwner(user.id);
    // Disabling ends every session at once.
    const [, ended] = await prisma.$transaction([
      prisma.user.update({ where: { id }, data: { status: "DISABLED" } }),
      prisma.session.deleteMany({ where: { userId: id } }),
    ]);
    await audit({ action: "STAFF_DISABLED", actorId: me.user.id, targetId: id, email: user.email, ...clientInfo(req.headers), metadata: { sessionsEnded: ended.count } });
    return { ok: true, sessionsEnded: ended.count };
  }

  @Post(":id/enable")
  async enable(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const user = await this.find(id);
    if (user.status !== "DISABLED") return { ok: true };
    const hasPassword = await prisma.account.count({ where: { userId: id, providerId: "credential", password: { not: null } } });
    await prisma.user.update({ where: { id }, data: { status: hasPassword ? "ACTIVE" : "INVITED" } });
    await audit({ action: "STAFF_ENABLED", actorId: me.user.id, targetId: id, email: user.email, ...clientInfo(req.headers) });
    return { ok: true };
  }

  @Delete(":id/sessions")
  async endSessions(@Param("id") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const user = await this.find(id);
    const ended = await prisma.session.deleteMany({ where: { userId: id } });
    await audit({ action: "STAFF_SESSIONS_ENDED", actorId: me.user.id, targetId: id, email: user.email, ...clientInfo(req.headers), metadata: { sessionsEnded: ended.count } });
    return { ok: true, sessionsEnded: ended.count };
  }

  private async find(id: string) {
    const user = await prisma.user.findUnique({ where: { id }, select: staffSelect });
    if (!user) throw new NotFoundException({ code: "NOT_FOUND", message: "Staff member not found" });
    return user;
  }

  private async assertNotLastOwner(userId: string) {
    const owners = await prisma.user.count({ where: { role: "OWNER", status: "ACTIVE", id: { not: userId } } });
    if (owners === 0) throw new BadRequestException({ code: "LAST_OWNER", message: "The store needs at least one active Owner" });
  }

  /** Invites reuse Better Auth's reset-password token, with a longer expiry. */
  private async sendInvite(userId: string, email: string, name: string, invitedBy: string) {
    const ctx = await auth.$context;
    const token = randomBytes(24).toString("base64url");
    await ctx.internalAdapter.createVerificationValue({
      identifier: `reset-password:${token}`,
      value: userId,
      expiresAt: new Date(Date.now() + config.INVITE_VALID_HOURS * 3_600_000),
    });
    const link = `${config.WEB_ORIGIN.split(",")[0]}/reset-password?token=${encodeURIComponent(token)}&invite=1`;
    const storeName = await getStoreName();
    await sendMail({
      to: email,
      subject: `[${storeName}] You're invited to the back office`,
      text:
        `Hi ${name},\n\n${invitedBy} invited you to the ${storeName} back office.\n\n` +
        `Choose your password here (valid for ${config.INVITE_VALID_HOURS} hours):\n${link}\n\n` +
        `After that you'll set up two-step sign-in: a code sent by email or text message, or one from an authenticator app.`,
    });
  }
}
