-- "Who's going" list: LINE picture URL, opt-out flag and when the member saw the notice.
-- Existing members get attendeeListNoticeAt = NULL, so nobody is shown until they have seen the notice.
-- AlterTable
ALTER TABLE "Member" ADD COLUMN     "attendeeListNoticeAt" TIMESTAMP(3),
ADD COLUMN     "pictureUrl" TEXT,
ADD COLUMN     "showInAttendeeList" BOOLEAN NOT NULL DEFAULT true;
