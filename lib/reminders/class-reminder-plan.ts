// When to send a class reminder and what it says. Pure (no Prisma, no fetch) so
// it can be unit tested; the run loop is in lib/reminders/class-reminder.ts.

import { startOfDay, setHours, subDays, subHours } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { FREE_CANCEL_HOURS } from "@/lib/attendance/plan";
import { STUDIO_TZ, formatTime, isSameStudioDay } from "@/lib/dates";

/** Leaves 2 hours to cancel for free (see FREE_CANCEL_HOURS). */
const HOURS_BEFORE = 5;
/** Classes before noon are reminded the evening before, so no reminder arrives before 07:00. */
const EARLY_CLASS_CUTOFF_HOUR = 12;
const EVENING_BEFORE_HOUR = 21;

/** Longest gap between reminder and class: an 11:59 class at 21:00 the evening before. */
export const MAX_LEAD_MINUTES = 15 * 60;

export function reminderTimeFor(startsAt: Date): Date {
    const local = toZonedTime(startsAt, STUDIO_TZ);
    if (local.getHours() < EARLY_CLASS_CUTOFF_HOUR) {
        const eveningBefore = setHours(subDays(startOfDay(local), 1), EVENING_BEFORE_HOUR);
        return fromZonedTime(eveningBefore, STUDIO_TZ);
    }
    return subHours(startsAt, HOURS_BEFORE);
}

/** Last moment a member can cancel and get the class back. */
export function freeCancelDeadline(startsAt: Date): Date {
    return subHours(startsAt, FREE_CANCEL_HOURS);
}

export function reminderText(
    c: { name: string; startsAt: Date; instructorName: string },
    now: Date,
    /** False when cancelling wouldn't give the class back (special class, walk-in, expiring pack). */
    refundable: boolean,
): string {
    const dayOf = (date: Date) => (isSameStudioDay(date, now) ? "today" : "tomorrow");
    const deadline = freeCancelDeadline(c.startsAt);
    const cancelLine =
        refundable && now < deadline
            ? [`Can't make it? Cancel by ${formatTime(deadline)} ${dayOf(deadline)} to keep your class.`, ""]
            : [];
    return [
        "⏰ Class reminder",
        "",
        `${c.name} with ${c.instructorName} starts ${dayOf(c.startsAt)} at ${formatTime(c.startsAt)}.`,
        "",
        ...cancelLine,
        "See you at the studio! 🐯",
    ].join("\n");
}
