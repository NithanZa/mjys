-- Dismissed non-level milestone cards.
ALTER TABLE "Member" ADD COLUMN "seenMilestones" TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Editable level names/thresholds and bottom nav images (/admin/settings).
CREATE TABLE "StudioSettings" (
    "id" TEXT NOT NULL DEFAULT 'singleton',
    "memberLevels" JSONB,
    "classLevels" JSONB,
    "navIcons" JSONB,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "StudioSettings_pkey" PRIMARY KEY ("id")
);

-- Only the server reads and writes this table (via Prisma), so no policies.
ALTER TABLE "StudioSettings" ENABLE ROW LEVEL SECURITY;
