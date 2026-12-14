/**
 * Role-based access control backed by the role and role_permission tables.
 * Both are small, so they are cached in memory and re-read after a change, or every
 * 30 seconds so several API instances stay in step.
 */
import { randomBytes } from "node:crypto";
import { prisma } from "../prisma/prisma.js";
import {
  DEFAULT_PERMISSIONS,
  EMPTY_PERMISSIONS,
  MODULES,
  allowedAccess,
  hasAccess,
  isBuiltInRole,
  sanitize,
  type Access,
  type ModuleKey,
  type Permissions,
  type StaffRole,
} from "./permissions.js";

export interface RoleInfo {
  id: StaffRole;
  name: string;
  builtIn: boolean;
  sortOrder: number;
  createdAt: Date;
}

const CACHE_MS = 30_000;
const NO_ACCESS = Object.fromEntries(MODULES.map((m) => [m, "none"])) as Permissions;
let cache: { roles: RoleInfo[]; matrix: Record<StaffRole, Permissions>; loadedAt: number } | null = null;

const toAccess = (a: string) => a.toLowerCase() as Access;
const toDb = (a: Access) => a.toUpperCase() as "NONE" | "VIEW" | "EDIT";

/** Plan default for a built-in role, or null for a custom role. */
export function planDefaults(role: StaffRole): Permissions | null {
  return isBuiltInRole(role) ? DEFAULT_PERMISSIONS[role] : null;
}

async function load() {
  if (cache && Date.now() - cache.loadedAt < CACHE_MS) return cache;
  const [roles, rows] = await Promise.all([
    prisma.role.findMany({ orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    prisma.rolePermission.findMany(),
  ]);
  const matrix: Record<StaffRole, Permissions> = {};
  for (const r of roles) matrix[r.id] = { ...(planDefaults(r.id) ?? NO_ACCESS) };
  for (const row of rows) {
    const module = row.module as ModuleKey;
    if (!matrix[row.role] || !MODULES.includes(module)) continue;
    const access = toAccess(row.access);
    // Never trust a row that breaks the rules (e.g. edited by hand in SQL).
    if (allowedAccess(row.role, module).includes(access)) matrix[row.role][module] = access;
  }
  cache = {
    roles: roles.map(({ id, name, builtIn, sortOrder, createdAt }) => ({ id, name, builtIn, sortOrder, createdAt })),
    matrix,
    loadedAt: Date.now(),
  };
  return cache;
}

export function invalidateRbacCache() {
  cache = null;
}

export async function getRoles(): Promise<RoleInfo[]> {
  return (await load()).roles;
}

export async function getRole(id: StaffRole): Promise<RoleInfo | undefined> {
  return (await getRoles()).find((r) => r.id === id);
}

export async function roleName(id: StaffRole): Promise<string> {
  return (await getRole(id))?.name ?? id;
}

/** The whole permission table, keyed by role id. */
export async function getPermissionMatrix(): Promise<Record<StaffRole, Permissions>> {
  return (await load()).matrix;
}

/** One role's permissions. An unknown role gets no access at all. */
export async function getRolePermissions(role: StaffRole): Promise<Permissions> {
  return (await getPermissionMatrix())[role] ?? NO_ACCESS;
}

export async function can(role: StaffRole, module: ModuleKey, needed: Exclude<Access, "none">): Promise<boolean> {
  return hasAccess((await getRolePermissions(role))[module], needed);
}

function writePermissions(role: StaffRole, permissions: Permissions, updatedById: string) {
  return MODULES.map((module) =>
    prisma.rolePermission.upsert({
      where: { role_module: { role, module } },
      create: { role, module, access: toDb(permissions[module]), updatedById },
      update: { access: toDb(permissions[module]), updatedById },
    }),
  );
}

/** Save one role's permissions. Returns the modules that changed, as { module: [from, to] }. */
export async function setRolePermissions(role: StaffRole, next: Permissions, updatedById: string) {
  const current = await getRolePermissions(role);
  const changed: Partial<Record<ModuleKey, [Access, Access]>> = {};
  for (const m of MODULES) if (current[m] !== next[m]) changed[m] = [current[m], next[m]];
  if (Object.keys(changed).length) await prisma.$transaction(writePermissions(role, next, updatedById));
  invalidateRbacCache();
  return changed;
}

/** Find a role whose name matches, ignoring case and surrounding spaces. */
export async function findRoleByName(name: string, exceptId?: string) {
  const wanted = name.trim().toLowerCase();
  return (await getRoles()).find((r) => r.name.trim().toLowerCase() === wanted && r.id !== exceptId);
}

/** Create a custom role, starting from another role's permissions or from dashboard-only access. */
export async function createRole(name: string, copyFrom: StaffRole | null, createdById: string): Promise<RoleInfo> {
  const id = `ROLE_${randomBytes(5).toString("hex").toUpperCase()}`;
  const start = sanitize(id, copyFrom ? await getRolePermissions(copyFrom) : EMPTY_PERMISSIONS);
  const last = await prisma.role.aggregate({ _max: { sortOrder: true } });
  await prisma.$transaction([
    prisma.role.create({ data: { id, name: name.trim(), builtIn: false, sortOrder: Math.max(100, (last._max.sortOrder ?? 0) + 1), createdById } }),
    ...writePermissions(id, start, createdById),
  ]);
  invalidateRbacCache();
  return (await getRole(id))!;
}

export async function renameRole(id: StaffRole, name: string) {
  await prisma.role.update({ where: { id }, data: { name: name.trim() } });
  invalidateRbacCache();
}

export async function deleteRole(id: StaffRole) {
  await prisma.role.delete({ where: { id } }); // permissions go with it (ON DELETE CASCADE)
  invalidateRbacCache();
}
