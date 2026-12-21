import { BadRequestException, Controller, Get, HttpCode, Post, Query, Req, StreamableFile } from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";
import { exportCsv, planImport, templateCsv } from "./import-export.js";
import { rethrowUnique, saveProduct } from "./products.js";

/** How many errors and changes to list; the counts always cover the whole file. */
const SHOWN = 100;

const count = (n: number, one: string) => `${n.toLocaleString("en")} ${one}${n === 1 ? "" : "s"}`;

const csvFile = (text: string, name: string) =>
  new StreamableFile(Buffer.from(text, "utf8"), { type: "text/csv; charset=utf-8", disposition: `attachment; filename="${name}"` });

@Controller("catalog")
export class ImportExportController {
  @Get("export")
  @RequirePermission("catalog", "view")
  async export() {
    return csvFile(await exportCsv(), `products-${new Date().toISOString().slice(0, 10)}.csv`);
  }

  @Get("import-template")
  @RequirePermission("catalog", "view")
  async template() {
    return csvFile(await templateCsv(), "products-template.csv");
  }

  /** The request body is the CSV file. Without ?apply=true it only reports what would change. */
  @Post("import")
  @HttpCode(200)
  @RequirePermission("catalog", "edit")
  async import(@Req() req: Request, @Query() query: unknown, @CurrentStaff() me: StaffContext) {
    const apply = parse(z.object({ apply: z.enum(["true", "false"]).default("false") }), query).apply === "true";
    const body: unknown = req.body;
    if (!Buffer.isBuffer(body) || !body.length) throw new BadRequestException({ code: "NO_FILE", message: "Choose a CSV file that isn't empty." });

    const plan = await planImport(body.toString("utf8"));
    const created = plan.changes.filter((c) => c.isNew).length;
    const summary = {
      applied: false,
      created,
      updated: plan.changes.length - created,
      unchanged: plan.unchanged,
      ignoredColumns: plan.ignoredColumns,
      errorCount: plan.errors.length,
      errors: plan.errors.slice(0, SHOWN),
      changes: plan.changes.slice(0, SHOWN).map(({ title, isNew, rows, newVariants }) => ({
        title, isNew, rows, newVariants,
        detail: `${count(rows, "row")}${!isNew && newVariants ? `, ${count(newVariants, "new variant")}` : ""}`,
      })),
    };
    if (!apply) return summary;
    if (plan.errors.length) throw new BadRequestException({ code: "IMPORT_HAS_ERRORS", message: "The file has errors, so nothing was imported. Check it again." });

    const actor = { actorId: me.user.id, ...clientInfo(req.headers) };
    await prisma
      .$transaction(
        async (tx) => {
          for (const { existing, input } of plan.changes) {
            await saveProduct(tx, existing && { product: existing, expectedUpdatedAt: existing.updatedAt }, input, plan.digits, actor, "import");
          }
        },
        { maxWait: 10_000, timeout: 240_000 },
      )
      .catch(rethrowUnique);
    if (plan.changes.length) await audit({ action: "CATALOG_IMPORTED", ...actor, metadata: { created, updated: summary.updated } });
    return { ...summary, applied: true };
  }
}
