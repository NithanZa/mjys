-- Package expiry warnings over LINE: warning stages per offer and lot, plus one row per (lot, stage) sent.
-- AlterTable
ALTER TABLE "PackageOffer" ADD COLUMN     "expiryWarningDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- AlterTable
ALTER TABLE "Package" ADD COLUMN     "expiryWarningDays" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- CreateTable
CREATE TABLE "PackageExpiryWarning" (
    "id" TEXT NOT NULL,
    "packageId" TEXT NOT NULL,
    "leadDays" INTEGER NOT NULL,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "error" TEXT,

    CONSTRAINT "PackageExpiryWarning_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "PackageExpiryWarning_packageId_leadDays_key" ON "PackageExpiryWarning"("packageId", "leadDays");

-- AddForeignKey
ALTER TABLE "PackageExpiryWarning" ADD CONSTRAINT "PackageExpiryWarning_packageId_fkey" FOREIGN KEY ("packageId") REFERENCES "Package"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill offers with the default formula (see defaultExpiryWarningDays in lib/packages/expiry-warnings.ts).
UPDATE "PackageOffer" SET "expiryWarningDays" = CASE
  WHEN CEIL("validityDays" * 0.25)::int >= "validityDays" THEN ARRAY[]::INTEGER[]
  WHEN CEIL("validityDays" * 0.25)::int >= 14 THEN ARRAY[CEIL("validityDays" * 0.25)::int, 7]
  ELSE ARRAY[CEIL("validityDays" * 0.25)::int]
END;

-- Copy each offer's days onto its existing lots.
UPDATE "Package" p SET "expiryWarningDays" = o."expiryWarningDays"
FROM "PackageOffer" o WHERE p."packageOfferId" = o."id";

-- Launch floor: stages of usable lots whose due studio date is before the launch
-- (migration) date count as handled, so the first run has no catch-up burst.
-- Stages due on the launch date or later get no row and send normally.
INSERT INTO "PackageExpiryWarning" ("id", "packageId", "leadDays", "sentAt", "error")
SELECT gen_random_uuid()::text, p."id", d.lead, now(), 'skipped: before launch'
FROM "Package" p, unnest(p."expiryWarningDays") AS d(lead)
WHERE p."classesRemaining" > 0 AND p."expiresAt" >= now()
  AND ((p."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bangkok')::date - d.lead)
      < (now() AT TIME ZONE 'Asia/Bangkok')::date;
