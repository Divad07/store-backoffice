-- Role-based access control: per-role, per-module access stored in the database.

-- CreateEnum
CREATE TYPE "ModuleAccess" AS ENUM ('NONE', 'VIEW', 'EDIT');

-- CreateTable
CREATE TABLE "role_permission" (
    "role" "StaffRole" NOT NULL,
    "module" TEXT NOT NULL,
    "access" "ModuleAccess" NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,

    CONSTRAINT "role_permission_pkey" PRIMARY KEY ("role","module")
);

-- Defaults from the back office plan's "User roles and permissions" table.
INSERT INTO "role_permission" ("role", "module", "access") VALUES
  ('OWNER', 'dashboard', 'VIEW'), ('OWNER', 'catalog', 'EDIT'), ('OWNER', 'content', 'EDIT'),
  ('OWNER', 'orders', 'EDIT'), ('OWNER', 'customers', 'EDIT'), ('OWNER', 'marketing', 'EDIT'),
  ('OWNER', 'support', 'EDIT'), ('OWNER', 'reports', 'VIEW'), ('OWNER', 'settings', 'EDIT'),

  ('STORE_MANAGER', 'dashboard', 'VIEW'), ('STORE_MANAGER', 'catalog', 'EDIT'), ('STORE_MANAGER', 'content', 'EDIT'),
  ('STORE_MANAGER', 'orders', 'EDIT'), ('STORE_MANAGER', 'customers', 'EDIT'), ('STORE_MANAGER', 'marketing', 'EDIT'),
  ('STORE_MANAGER', 'support', 'EDIT'), ('STORE_MANAGER', 'reports', 'VIEW'), ('STORE_MANAGER', 'settings', 'NONE'),

  ('CATALOG_EDITOR', 'dashboard', 'VIEW'), ('CATALOG_EDITOR', 'catalog', 'EDIT'), ('CATALOG_EDITOR', 'content', 'EDIT'),
  ('CATALOG_EDITOR', 'orders', 'NONE'), ('CATALOG_EDITOR', 'customers', 'NONE'), ('CATALOG_EDITOR', 'marketing', 'NONE'),
  ('CATALOG_EDITOR', 'support', 'NONE'), ('CATALOG_EDITOR', 'reports', 'NONE'), ('CATALOG_EDITOR', 'settings', 'NONE'),

  ('SUPPORT_AGENT', 'dashboard', 'VIEW'), ('SUPPORT_AGENT', 'catalog', 'VIEW'), ('SUPPORT_AGENT', 'content', 'NONE'),
  ('SUPPORT_AGENT', 'orders', 'EDIT'), ('SUPPORT_AGENT', 'customers', 'EDIT'), ('SUPPORT_AGENT', 'marketing', 'NONE'),
  ('SUPPORT_AGENT', 'support', 'EDIT'), ('SUPPORT_AGENT', 'reports', 'NONE'), ('SUPPORT_AGENT', 'settings', 'NONE'),

  ('MARKETER', 'dashboard', 'VIEW'), ('MARKETER', 'catalog', 'VIEW'), ('MARKETER', 'content', 'EDIT'),
  ('MARKETER', 'orders', 'NONE'), ('MARKETER', 'customers', 'VIEW'), ('MARKETER', 'marketing', 'EDIT'),
  ('MARKETER', 'support', 'NONE'), ('MARKETER', 'reports', 'VIEW'), ('MARKETER', 'settings', 'NONE');
