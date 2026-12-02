-- Class reminder tracking (LINE push 3h before class, or 21:00 the night before for classes before 10:00).
ALTER TABLE "Attendance" ADD COLUMN "reminderSentAt" TIMESTAMP(3),
ADD COLUMN "reminderError" TEXT;
