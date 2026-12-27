-- Admins on LINE mark attendance after class (see lib/attendance).
ALTER TABLE "Member" ADD COLUMN "isAdmin" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "ClassOccurrence" ADD COLUMN "attendancePromptSentAt" TIMESTAMP(3),
ADD COLUMN "attendanceFollowUpSentAt" TIMESTAMP(3);

ALTER TABLE "Attendance" ADD COLUMN "markedBy" TEXT,
ADD COLUMN "markedAt" TIMESTAMP(3),
ADD COLUMN "creditReturnedAt" TIMESTAMP(3);
