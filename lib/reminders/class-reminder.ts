// Class reminders over LINE.
//
// Rule: remind 5 hours before class, except classes starting before noon
// (studio time) are reminded at 21:00 the evening before. A booking made after
// its reminder time is reminded on the next run, as long as the class hasn't
// started. Each booking gets at most one reminder. Timing and wording are in
// lib/reminders/class-reminder-plan.ts.

import { addMinutes } from "date-fns";
import { canReturnCredit } from "@/lib/attendance/mark";
import { prisma } from "@/lib/db";
import { pushMessage, retryKeyFor } from "@/lib/line/messaging";
import {
    MAX_LEAD_MINUTES,
    freeCancelDeadline,
    reminderText,
    reminderTimeFor,
} from "@/lib/reminders/class-reminder-plan";

const BATCH_LIMIT = 500;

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
                select: { name: true, startsAt: true, isSpecial: true, instructor: { select: { name: true } } },
            },
            consumedPackage: { select: { expiresAt: true, offer: { select: { type: true } } } },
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
        const refundable = !c.isSpecial && canReturnCredit(a, freeCancelDeadline(c.startsAt));
        const result = await pushMessage(
            a.member.lineUserId,
            [{ type: "text", text: reminderText({ ...c, instructorName: c.instructor.name }, now, refundable) }],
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
