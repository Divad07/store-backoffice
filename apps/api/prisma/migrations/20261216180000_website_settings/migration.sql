-- Website settings: a single row (id = 1), edited in Content → Website settings.

-- CreateTable
CREATE TABLE "website_settings" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "googleAnalyticsId" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedById" TEXT,

    CONSTRAINT "website_settings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "website_settings_single_row" CHECK ("id" = 1)
);
