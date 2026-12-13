-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "visitDetail" TEXT;

-- Backfill: orders placed since tracking began take the link tags of the visit they came from
UPDATE "Order" o
SET "visitDetail" = d.detail
FROM (
  SELECT DISTINCT ON ("sessionId") "sessionId", "sourceDetail" AS detail
  FROM "AnalyticsEvent"
  WHERE type = 'pageview' AND "sessionId" IS NOT NULL AND coalesce("sourceDetail", '') <> ''
  ORDER BY "sessionId", "createdAt"
) d
WHERE o."visitId" = d."sessionId" AND o."visitDetail" IS NULL;
