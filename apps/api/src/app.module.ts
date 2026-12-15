import { Controller, Get, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuditController } from "./audit/audit.controller.js";
import { AuthGuard, Public } from "./auth/auth.guard.js";
import { MeController } from "./auth/me.controller.js";
import { TwoFactorController } from "./auth/two-factor.controller.js";
import { DashboardController } from "./dashboard/dashboard.controller.js";
import { prisma } from "./prisma/prisma.js";
import { RolesController } from "./roles/roles.controller.js";
import { StaffController } from "./staff/staff.controller.js";
import { StoreController } from "./store/store.controller.js";

@Controller("health")
class HealthController {
  @Get()
  @Public()
  async health() {
    await prisma.$queryRaw`SELECT 1`;
    return { status: "ok", time: new Date().toISOString() };
  }
}

@Module({
  controllers: [HealthController, MeController, TwoFactorController, StaffController, RolesController, StoreController, AuditController, DashboardController],
  // Every route requires a signed-in, active staff member unless marked @Public().
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
