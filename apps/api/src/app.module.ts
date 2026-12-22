import { Controller, Get, Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { AuditController } from "./audit/audit.controller.js";
import { AuthGuard, Public } from "./auth/auth.guard.js";
import { MeController } from "./auth/me.controller.js";
import { TwoFactorController } from "./auth/two-factor.controller.js";
import { GroupsController } from "./catalog/groups.controller.js";
import { ImagesController } from "./catalog/images.controller.js";
import { ImportExportController } from "./catalog/import-export.controller.js";
import { InventoryController } from "./catalog/inventory.controller.js";
import { ProductTextController } from "./catalog/product-text.controller.js";
import { ProductsController } from "./catalog/products.controller.js";
import { BannersController } from "./content/banners.controller.js";
import { MediaController } from "./content/media.controller.js";
import { PagesController } from "./content/pages.controller.js";
import { PostsController } from "./content/posts.controller.js";
import { CustomersController } from "./customers/customers.controller.js";
import { DashboardController } from "./dashboard/dashboard.controller.js";
import { AffiliatesController } from "./marketing/affiliates.controller.js";
import { CampaignsController } from "./marketing/campaigns.controller.js";
import { DiscountsController } from "./marketing/discounts.controller.js";
import { EmailsController } from "./marketing/emails.controller.js";
import { EmailQueue } from "./marketing/emails.js";
import { EmailImagesController, ResendWebhookController, UnsubscribeController } from "./marketing/public.controller.js";
import { TemplatesController } from "./marketing/templates.controller.js";
import { OrdersController } from "./orders/orders.controller.js";
import { SavedViewsController } from "./saved-views/saved-views.controller.js";
import { prisma } from "./prisma/prisma.js";
import { ReportsController } from "./reports/reports.controller.js";
import { RolesController } from "./roles/roles.controller.js";
import { StaffController } from "./staff/staff.controller.js";
import { StaffNotifications } from "./store/staff-notifications.js";
import { PaymentsController } from "./store/payments.controller.js";
import { ServicesController } from "./store/services.controller.js";
import { ShippingController } from "./store/shipping.controller.js";
import { StoreController } from "./store/store.controller.js";
import { CannedRepliesController } from "./support/canned-replies.controller.js";
import { ReturnsController } from "./support/returns.controller.js";
import { TicketsController } from "./support/tickets.controller.js";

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
  controllers: [HealthController, MeController, TwoFactorController, StaffController, RolesController, StoreController, ShippingController, PaymentsController, ServicesController, AuditController, DashboardController, ProductsController, InventoryController, ProductTextController, ImagesController, GroupsController, ImportExportController, PagesController, BannersController, PostsController, MediaController, CustomersController, OrdersController, TicketsController, ReturnsController, CannedRepliesController, ReportsController, SavedViewsController, TemplatesController, EmailsController, DiscountsController, AffiliatesController, CampaignsController, EmailImagesController, UnsubscribeController, ResendWebhookController],
  // Every route requires a signed-in, active staff member unless marked @Public().
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }, EmailQueue, StaffNotifications],
})
export class AppModule {}
