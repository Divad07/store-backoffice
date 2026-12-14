/**
 * Roles, modules and access levels for role-based access control (RBAC).
 * The live permission table is stored in the database (role_permission) and edited by the
 * Owner in Settings → Roles and permissions; see rbac.ts. DEFAULT_PERMISSIONS is the plan's
 * table, used to seed the database and as "reset to defaults" for the built-in roles.
 * Roles themselves live in the role table: five built-in ones plus any custom roles.
 * Keep the types and labels in sync with apps/web/src/lib/permissions.ts.
 */
/** A role id: one of the built-in ids below, or a generated id for a custom role. */
export type StaffRole = string;
export type BuiltInRole = "OWNER" | "STORE_MANAGER" | "CATALOG_EDITOR" | "SUPPORT_AGENT" | "MARKETER";
/** The Owner role is fixed: full access, can't be renamed, deleted or reduced. */
export const OWNER_ROLE = "OWNER";
export type Access = "none" | "view" | "edit";
export type ModuleKey =
  | "dashboard"
  | "catalog"
  | "content"
  | "orders"
  | "customers"
  | "marketing"
  | "support"
  | "reports"
  | "settings";
export type Permissions = Record<ModuleKey, Access>;

export const BUILT_IN_ROLES: BuiltInRole[] = ["OWNER", "STORE_MANAGER", "CATALOG_EDITOR", "SUPPORT_AGENT", "MARKETER"];
export const MODULES: ModuleKey[] = ["dashboard", "catalog", "content", "orders", "customers", "marketing", "support", "reports", "settings"];

/** The plan's table, for the built-in roles. Custom roles have no plan default. */
export const DEFAULT_PERMISSIONS: Record<BuiltInRole, Permissions> = {
  OWNER: {
    dashboard: "view", catalog: "edit", content: "edit", orders: "edit", customers: "edit",
    marketing: "edit", support: "edit", reports: "view", settings: "edit",
  },
  STORE_MANAGER: {
    dashboard: "view", catalog: "edit", content: "edit", orders: "edit", customers: "edit",
    marketing: "edit", support: "edit", reports: "view", settings: "none",
  },
  CATALOG_EDITOR: {
    dashboard: "view", catalog: "edit", content: "edit", orders: "none", customers: "none",
    marketing: "none", support: "none", reports: "none", settings: "none",
  },
  SUPPORT_AGENT: {
    dashboard: "view", catalog: "view", content: "none", orders: "edit", customers: "edit",
    marketing: "none", support: "edit", reports: "none", settings: "none",
  },
  MARKETER: {
    dashboard: "view", catalog: "view", content: "edit", orders: "none", customers: "view",
    marketing: "edit", support: "none", reports: "view", settings: "none",
  },
};

/**
 * Which access levels a role may be given for a module.
 * - The Owner always keeps the plan's full access, so nobody can lock the store out.
 * - Settings (staff, roles, payments, tax) is Owner only, as the plan requires.
 * - Dashboard and Reports are read-only screens, so they are none or view.
 */
export function allowedAccess(role: StaffRole, module: ModuleKey): Access[] {
  if (role === OWNER_ROLE) return [DEFAULT_PERMISSIONS.OWNER[module]];
  if (module === "settings") return ["none"];
  if (module === "dashboard" || module === "reports") return ["none", "view"];
  return ["none", "view", "edit"];
}

export function hasAccess(access: Access | undefined, needed: Exclude<Access, "none">): boolean {
  if (needed === "view") return access === "view" || access === "edit";
  return access === "edit";
}

/** Names of the built-in roles (the live names are in the role table). */
export const ROLE_LABELS: Record<BuiltInRole, string> = {
  OWNER: "Owner / Admin",
  STORE_MANAGER: "Store manager",
  CATALOG_EDITOR: "Catalog editor",
  SUPPORT_AGENT: "Support agent",
  MARKETER: "Marketer",
};

/** A starting point for a new custom role with nothing copied: dashboard only. */
export const EMPTY_PERMISSIONS: Permissions = {
  dashboard: "view", catalog: "none", content: "none", orders: "none", customers: "none",
  marketing: "none", support: "none", reports: "none", settings: "none",
};

export function isBuiltInRole(role: string): role is BuiltInRole {
  return (BUILT_IN_ROLES as string[]).includes(role);
}

/** Keep only access levels the role is allowed to have (others become the closest allowed level). */
export function sanitize(role: StaffRole, permissions: Permissions): Permissions {
  return Object.fromEntries(
    MODULES.map((m) => {
      const allowed = allowedAccess(role, m);
      const wanted = permissions[m];
      const value = allowed.includes(wanted) ? wanted : wanted === "edit" && allowed.includes("view") ? "view" : allowed[0];
      return [m, value];
    }),
  ) as Permissions;
}
