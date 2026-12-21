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
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { audit, clientInfo } from "../audit/audit.js";
import { CurrentStaff, RequirePermission, type StaffContext } from "../auth/auth.guard.js";
import { MODULES, OWNER_ROLE, allowedAccess, type Permissions } from "../common/permissions.js";
import {
  createRole,
  deleteRole,
  findRoleByName,
  getPermissionMatrix,
  getRole,
  getRoles,
  planDefaults,
  renameRole,
  setRolePermissions,
} from "../common/rbac.js";
import { parse } from "../common/zod.js";
import { prisma } from "../prisma/prisma.js";

const MAX_ROLES = 25;

const access = z.enum(["none", "view", "edit"]);
const permissionsSchema = z
  .object(Object.fromEntries(MODULES.map((m) => [m, access])) as Record<(typeof MODULES)[number], typeof access>)
  .strict();
const updateSchema = z.object({ permissions: permissionsSchema });
const nameSchema = z.string().trim().min(2, "Use at least 2 characters").max(40, "Use 40 characters or fewer");
const createSchema = z.object({ name: nameSchema, copyFrom: z.string().nullable().optional() });
const renameSchema = z.object({ name: nameSchema });

/** Role-based access control: roles and what each can do. Owner only (Settings: edit). */
@Controller("roles")
@RequirePermission("settings", "edit")
export class RolesController {
  @Get()
  async list() {
    const [roles, matrix, counts] = await Promise.all([
      getRoles(),
      getPermissionMatrix(),
      prisma.user.groupBy({ by: ["role"], where: { status: { not: "DISABLED" } }, _count: true }),
    ]);
    return {
      modules: MODULES,
      maxRoles: MAX_ROLES,
      roles: roles.map((r) => ({
        role: r.id,
        label: r.name,
        builtIn: r.builtIn,
        locked: r.id === OWNER_ROLE,
        staffCount: counts.find((c) => c.role === r.id)?._count ?? 0,
        permissions: matrix[r.id],
        defaults: planDefaults(r.id),
        allowed: Object.fromEntries(MODULES.map((m) => [m, allowedAccess(r.id, m)])),
      })),
    };
  }

  /** Create a custom role, optionally copying another role's permissions. */
  @Post()
  async create(@Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const { name, copyFrom } = parse(createSchema, body);
    if ((await getRoles()).length >= MAX_ROLES) {
      throw new BadRequestException({ code: "TOO_MANY_ROLES", message: `You can have up to ${MAX_ROLES} roles. Delete one you no longer use first.` });
    }
    if (await findRoleByName(name)) throw new ConflictException({ code: "ROLE_NAME_TAKEN", message: `There is already a role called "${name}".` });
    if (copyFrom && !(await getRole(copyFrom))) throw new BadRequestException({ code: "ROLE_NOT_FOUND", message: "The role to copy from doesn't exist." });

    const role = await createRole(name, copyFrom ?? null, me.user.id);
    await audit({
      action: "ROLE_CREATED",
      actorId: me.user.id,
      ...clientInfo(req.headers),
      metadata: { role: role.id, name: role.name, copiedFrom: copyFrom ?? null },
    });
    return { role: role.id, label: role.name };
  }

  /** Rename a custom role. Built-in roles keep the plan's names. */
  @Patch(":role")
  async rename(@Param("role") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const role = await this.findRole(id);
    if (role.builtIn) throw new BadRequestException({ code: "BUILT_IN_ROLE", message: "Built-in roles can't be renamed." });
    const { name } = parse(renameSchema, body);
    if (await findRoleByName(name, role.id)) throw new ConflictException({ code: "ROLE_NAME_TAKEN", message: `There is already a role called "${name}".` });
    if (name === role.name) return { role: role.id, label: role.name };
    await renameRole(role.id, name);
    await audit({ action: "ROLE_RENAMED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { role: role.id, from: role.name, to: name } });
    return { role: role.id, label: name };
  }

  /** Delete a custom role nobody has any more. */
  @Delete(":role")
  @HttpCode(204)
  async remove(@Param("role") id: string, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const role = await this.findRole(id);
    if (role.builtIn) throw new BadRequestException({ code: "BUILT_IN_ROLE", message: "Built-in roles can't be deleted." });
    // Disabled and invited accounts count too: their role must still exist.
    const holders = await prisma.user.findMany({ where: { role: role.id }, select: { name: true }, orderBy: { name: "asc" } });
    if (holders.length) {
      const names = holders.slice(0, 5).map((h) => h.name).join(", ") + (holders.length > 5 ? ` and ${holders.length - 5} more` : "");
      throw new ConflictException({
        code: "ROLE_IN_USE",
        message: `${role.name} is still given to ${names}. Move ${holders.length === 1 ? "them" : "everyone"} to another role in Settings → Users and permissions first.`,
      });
    }
    const permissions = (await getPermissionMatrix())[role.id];
    await deleteRole(role.id);
    await audit({ action: "ROLE_DELETED", actorId: me.user.id, ...clientInfo(req.headers), metadata: { role: role.id, name: role.name, permissions } });
  }

  /** Save one role's permissions. */
  @Put(":role")
  async update(@Param("role") id: string, @Body() body: unknown, @CurrentStaff() me: StaffContext, @Req() req: Request) {
    const role = await this.findRole(id);
    const { permissions } = parse(updateSchema, body) as { permissions: Permissions };

    const invalid = MODULES.filter((m) => !allowedAccess(role.id, m).includes(permissions[m]));
    if (invalid.length) {
      throw new BadRequestException({
        code: "ACCESS_NOT_ALLOWED",
        message: role.id === OWNER_ROLE
          ? "The Owner's access can't be changed."
          : `Not allowed for ${role.name}: ${invalid.map((m) => `${m} → ${permissions[m]}`).join(", ")}`,
      });
    }

    const changed = await setRolePermissions(role.id, permissions, me.user.id);
    if (Object.keys(changed).length) {
      await audit({
        action: "ROLE_PERMISSIONS_CHANGED",
        actorId: me.user.id,
        ...clientInfo(req.headers),
        metadata: { role: role.id, name: role.name, changed },
      });
    }
    return { role: role.id, permissions: (await getPermissionMatrix())[role.id], changed };
  }

  private async findRole(id: string) {
    const role = await getRole(id);
    if (!role) throw new NotFoundException({ code: "ROLE_NOT_FOUND", message: "No such role" });
    return role;
  }
}
