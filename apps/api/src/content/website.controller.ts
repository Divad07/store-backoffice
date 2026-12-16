import { Body, Controller, Get, Put, Req } from "@nestjs/common";
import type { WebsiteSettings } from "@prisma/client";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { changedConflict, versionSchema } from "./content.js";

/** The store's website will put this ID in a script, so only letters and digits get through. Empty turns it off. */
const schema = z.object({
  googleAnalyticsId: z
    .string()
    .trim()
    .toUpperCase()
    .nullable()
    .transform((v) => v || null)
    .refine((v) => v === null || /^G-[A-Z0-9]{4,20}$/.test(v), "Enter a Measurement ID that starts with G-, such as G-AB12CD34EF"),
});

const toDetail = ({ googleAnalyticsId, updatedAt }: WebsiteSettings) => ({ googleAnalyticsId, updatedAt });

/** Settings of the public website. The store's name and contact details are in StoreController. */
@Controller("content/website")
export class WebsiteController {
  @Get()
  @RequirePermission("content", "view")
  async get() {
    return toDetail(await this.load());
  }

  /** `updatedAt` is the version the person was editing. */
  @Put()
  @RequirePermission("content", "edit")
  async update(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const input = parse(schema, body);
    const { updatedAt } = parse(versionSchema, body);
    const current = await this.load();
    const { count } = await prisma.websiteSettings.updateMany({
      where: { id: 1, updatedAt: new Date(updatedAt) },
      data: { ...input, updatedById: me.user.id },
    });
    if (!count) throw changedConflict("the website settings");
    if (current.googleAnalyticsId !== input.googleAnalyticsId) {
      await audit({
        action: "WEBSITE_SETTINGS_CHANGED",
        actorId: me.user.id,
        ...clientInfo(req.headers),
        metadata: { changed: { googleAnalyticsId: [current.googleAnalyticsId, input.googleAnalyticsId] } },
      });
    }
    return toDetail(await this.load());
  }

  /** The row is created on first read. Later reads must not write: that could change `updatedAt`. */
  private async load() {
    return (await prisma.websiteSettings.findUnique({ where: { id: 1 } }))
      ?? prisma.websiteSettings.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  }
}
