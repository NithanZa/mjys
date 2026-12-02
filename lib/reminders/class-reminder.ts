// Class reminders over LINE.
//
// Rule: remind 3 hours before class, except classes starting before 10:00
// (studio time) are reminded at 21:00 the evening before. A booking made after
// its reminder time is reminded on the next run, as long as the class hasn't
// started. Each booking gets at most one reminder.

import { addMinutes, startOfDay, subDays, subHours, setHours } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { prisma } from "@/lib/db";
import { STUDIO_TZ, formatTime, isSameStudioDay } from "@/lib/dates";
import { pushMessage, retryKeyFor } from "@/lib/line/messaging";

const EARLY_CLASS_CUTOFF_HOUR = 10;
const EVENING_BEFORE_HOUR = 21;
const HOURS_BEFORE = 3;

// Longest gap between reminder and class: a 00:00 class is reminded 3h before;
// a 09:59 class at 21:00 the evening before (~13h). Bounds the candidate query.
const MAX_LEAD_MINUTES = 13 * 60;

const BATCH_LIMIT = 500;

export function reminderTimeFor(startsAt: Date): Date {
    const local = toZonedTime(startsAt, STUDIO_TZ);
    if (local.getHours() < EARLY_CLASS_CUTOFF_HOUR) {
        const eveningBefore = setHours(subDays(startOfDay(local), 1), EVENING_BEFORE_HOUR);
        return fromZonedTime(eveningBefore, STUDIO_TZ);
    }
    return subHours(startsAt, HOURS_BEFORE);
}

function reminderText(c: { name: string; startsAt: Date; instructorName: string }, now: Date): string {
    const day = isSameStudioDay(c.startsAt, now) ? "today" : "tomorrow";
    return [
        "⏰ Class reminder",
        "",
        `${c.name} with ${c.instructorName} starts ${day} at ${formatTime(c.startsAt)}.`,
        "",
        "See you at the studio! 🐯",
    ].join("\n");
}

export type ReminderRunSummary = {
    due: number;
    sent: number;
    failed: number;
    retryLater: number;
};

export async function sendDueClassReminders(now = new Date()): Promise<ReminderRunSummary> {
    const candidates = await prisma.attendance.findMany({
        where: {
            status: "BOOKED",
            reminderSentAt: null,
            classOccurrence: {
                isCancelled: false,
                startsAt: { gt: now, lte: addMinutes(now, MAX_LEAD_MINUTES) },
            },
        },
        select: {
            id: true,
            member: { select: { lineUserId: true } },
            classOccurrence: {
                select: { name: true, startsAt: true, instructor: { select: { name: true } } },
            },
        },
        orderBy: { classOccurrence: { startsAt: "asc" } },
        take: BATCH_LIMIT,
    });

    const due = candidates.filter((a) => reminderTimeFor(a.classOccurrence.startsAt) <= now);
    const summary: ReminderRunSummary = { due: due.length, sent: 0, failed: 0, retryLater: 0 };

    for (const a of due) {
        // Claim first so overlapping runs can't both send.
        const claimed = await prisma.attendance.updateMany({
            where: { id: a.id, reminderSentAt: null, status: "BOOKED" },
            data: { reminderSentAt: now },
        });
        if (claimed.count === 0) continue;

        const { classOccurrence: c } = a;
        const result = await pushMessage(
            a.member.lineUserId,
            [{ type: "text", text: reminderText({ ...c, instructorName: c.instructor.name }, now) }],
            retryKeyFor(`class-reminder:${a.id}:${c.startsAt.toISOString()}`),
        );

        if (result.ok) {
            summary.sent++;
        } else if (result.retryable) {
            summary.retryLater++;
            await prisma.attendance.update({ where: { id: a.id }, data: { reminderSentAt: null } });
        } else {
            // Not a friend of the OA, blocked, quota used up, etc. Recorded, not retried.
            summary.failed++;
            await prisma.attendance.update({ where: { id: a.id }, data: { reminderError: result.error } });
            console.warn(`[class-reminders] push failed for attendance ${a.id}: ${result.error}`);
        }
    }

    return summary;
}
