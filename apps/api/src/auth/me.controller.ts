import { Controller, Get, HttpCode, Post } from "@nestjs/common";
import { getRolePermissions, roleName } from "../common/rbac.js";
import { config } from "../config.js";
import { getStoreSettings } from "../store/store-settings.js";
import { Allow2faSetup, CurrentStaff, type StaffContext } from "./auth.guard.js";
import { getTwoFactorState, maskPhone } from "./two-factor-method.js";

@Controller("me")
export class MeController {
  /** The signed-in staff member, their permissions and session limits. */
  @Get()
  @Allow2faSetup()
  async me(@CurrentStaff() staff: StaffContext) {
    const twoFactor = await getTwoFactorState(staff.user.id);
    return {
      user: {
        ...staff.user,
        roleLabel: await roleName(staff.user.role),
        twoFactorMethod: twoFactor.method,
        phoneHint: maskPhone(twoFactor.phoneNumber),
      },
      permissions: await getRolePermissions(staff.user.role),
      session: {
        id: staff.sessionId,
        createdAt: staff.sessionCreatedAt,
        expiresAt: staff.sessionExpiresAt,
        idleTimeoutMinutes: config.SESSION_IDLE_MINUTES,
      },
      requireTwoFactor: config.REQUIRE_2FA,
      storeName: (await getStoreSettings()).name,
      currency: (await getStoreSettings()).currency,
      shipsFrom: (await getStoreSettings()).shipsFrom,
    };
  }

  /** Called by the dashboard while the person is actively using it, to keep the idle timer fresh. */
  @Post("heartbeat")
  @HttpCode(204)
  @Allow2faSetup()
  heartbeat() {
    return;
  }
}
