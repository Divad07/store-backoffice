-- Sort names the way people expect (apple, Bag, Zebra). The database default puts all capitals first.
-- Prisma can't describe a collation in schema.prisma, so it is only set here.
ALTER TABLE "customer" ALTER COLUMN "name" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "order" ALTER COLUMN "customerName" TYPE TEXT COLLATE "und-x-icu";
ALTER TABLE "product" ALTER COLUMN "title" TYPE TEXT COLLATE "und-x-icu";
