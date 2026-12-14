-- Custom roles: roles move from a fixed enum to a "role" table the Owner can add to.
-- The five built-in roles keep their ids, so every staff account and permission carries over.

-- CreateTable
CREATE TABLE "role" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "builtIn" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT,

    CONSTRAINT "role_pkey" PRIMARY KEY ("id")
);

-- Role names are unique, ignoring case.
CREATE UNIQUE INDEX "role_name_lower_key" ON "role" (lower("name"));

INSERT INTO "role" ("id", "name", "builtIn", "sortOrder") VALUES
  ('OWNER', 'Owner / Admin', true, 0),
  ('STORE_MANAGER', 'Store manager', true, 1),
  ('CATALOG_EDITOR', 'Catalog editor', true, 2),
  ('SUPPORT_AGENT', 'Support agent', true, 3),
  ('MARKETER', 'Marketer', true, 4);

-- user.role: enum -> text referencing role.id
ALTER TABLE "user" ALTER COLUMN "role" DROP DEFAULT;
ALTER TABLE "user" ALTER COLUMN "role" SET DATA TYPE TEXT USING "role"::text;
ALTER TABLE "user" ALTER COLUMN "role" SET DEFAULT 'SUPPORT_AGENT';
ALTER TABLE "user" ADD CONSTRAINT "user_role_fkey" FOREIGN KEY ("role") REFERENCES "role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- role_permission.role: enum -> text referencing role.id
ALTER TABLE "role_permission" ALTER COLUMN "role" SET DATA TYPE TEXT USING "role"::text;
ALTER TABLE "role_permission" ADD CONSTRAINT "role_permission_role_fkey" FOREIGN KEY ("role") REFERENCES "role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- DropEnum
DROP TYPE "StaffRole";
