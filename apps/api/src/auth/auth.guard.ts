import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  SetMetadata,
  UnauthorizedException,
  createParamDecorator,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { fromNodeHeaders } from "better-auth/node";
import type { Request } from "express";
import { audit, clientInfo } from "../audit/audit.js";
import type { ModuleKey, StaffRole } from "../common/permissions.js";
import { can } from "../common/rbac.js";
import { config } from "../config.js";
import { prisma } from "../prisma/prisma.js";
import { auth } from "./auth.js";

const IS_PUBLIC = "auth:public";
const ALLOW_2FA_SETUP = "auth:allow-2fa-setup";
const PERMISSION = "auth:permission";

/** Route does not need a signed-in staff member. */
export const Public = () => SetMetadata(IS_PUBLIC, true);
/** Route is reachable before the staff member has finished setting up 2FA. */
export const Allow2faSetup = () => SetMetadata(ALLOW_2FA_SETUP, true);
/** Route needs view or edit access to a back office module. */
export const RequirePermission = (module: ModuleKey, access: "view" | "edit" = "view") =>
  SetMetadata(PERMISSION, { module, access });

export interface StaffContext {
  sessionId: string;
  sessionToken: string;
  sessionCreatedAt: Date;
  sessionExpiresAt: Date;
  user: {
    id: string;
    name: string;
    email: string;
    role: StaffRole;
    status: string;
    twoFactorEnabled: boolean;
    image?: string | null;
  };
}

export const CurrentStaff = createParamDecorator((_: unknown, ctx: ExecutionContext): StaffContext => {
  return ctx.switchToHttp().getRequest<Request & { staff: StaffContext }>().staff;
});

/** Only write lastActiveAt once a minute to keep database writes low. */
const ACTIVITY_WRITE_INTERVAL_MS = 60_000;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const req = context.switchToHttp().getRequest<Request & { staff?: StaffContext }>();
    const result = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) });
    if (!result) throw new UnauthorizedException({ code: "NOT_SIGNED_IN", message: "Please sign in" });

    const { session, user } = result;
    const now = Date.now();

    // Disabled staff lose access immediately, even with a live cookie.
    if (user.status !== "ACTIVE") {
      await prisma.session.deleteMany({ where: { userId: user.id } });
      throw new UnauthorizedException({ code: "ACCOUNT_DISABLED", message: "This account is not active" });
    }

    // Idle timeout.
    const lastActive = new Date((session as { lastActiveAt?: Date | string }).lastActiveAt ?? session.createdAt).getTime();
    if (now - lastActive > config.SESSION_IDLE_MINUTES * 60_000) {
      await prisma.session.deleteMany({ where: { id: session.id } });
      await audit({ action: "SESSION_IDLE_TIMEOUT", actorId: user.id, email: user.email, ...clientInfo(req.headers) });
      throw new UnauthorizedException({ code: "SESSION_IDLE_TIMEOUT", message: "You were signed out after a period of inactivity" });
    }
    if (now - lastActive > ACTIVITY_WRITE_INTERVAL_MS) {
      await prisma.session.updateMany({ where: { id: session.id }, data: { lastActiveAt: new Date(now) } });
    }

    req.staff = {
      sessionId: session.id,
      sessionToken: session.token,
      sessionCreatedAt: new Date(session.createdAt),
      sessionExpiresAt: new Date(session.expiresAt),
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role as StaffRole,
        status: user.status as string,
        twoFactorEnabled: Boolean(user.twoFactorEnabled),
        image: user.image,
      },
    };

    // 2FA is required for every staff member before they can use the back office.
    const allowSetup = this.reflector.getAllAndOverride<boolean>(ALLOW_2FA_SETUP, targets);
    if (config.REQUIRE_2FA && !req.staff.user.twoFactorEnabled && !allowSetup) {
      throw new ForbiddenException({ code: "TWO_FACTOR_SETUP_REQUIRED", message: "Set up two-factor authentication to continue" });
    }

    const permission = this.reflector.getAllAndOverride<{ module: ModuleKey; access: "view" | "edit" }>(PERMISSION, targets);
    if (permission && !(await can(req.staff.user.role, permission.module, permission.access))) {
      throw new ForbiddenException({ code: "FORBIDDEN", message: "You don't have access to this area" });
    }
    return true;
  }
}
