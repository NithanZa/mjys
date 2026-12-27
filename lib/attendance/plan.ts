// Attendance rules and LINE messages. Pure (no Prisma, no fetch) so it can be
// unit tested; the run loop is in lib/attendance/notify.ts.
//
//   - Class ends: every admin gets a message, unless everyone is already marked.
//   - 21:00 studio time: one follow-up listing that day's unfinished classes.
//     A class ending after 21:00 goes in the next evening's follow-up.
//   - 72h after class: anyone unmarked counts as attended.
//   - 7 days after class: the record locks.

import { addDays, addHours, addMinutes, setHours, startOfDay, subHours } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { STUDIO_TZ, formatDayMonth, formatTime, isSameStudioDay } from "@/lib/dates";

export const FOLLOW_UP_HOUR = 21;
export const AUTO_ATTENDED_HOURS = 72;
export const EDIT_WINDOW_DAYS = 7;
export const FREE_CANCEL_HOURS = 3;
/** How late the first message may still go out, so launch or an outage doesn't surface old classes. */
const PROMPT_WINDOW_HOURS = 12;

export type AttendanceOutcome = "ATTENDED" | "NO_SHOW" | "EXCUSED";

/** What staff recorded, or null while the booking is unmarked. */
export function outcomeOf(a: { status: string; creditReturnedAt: Date | null }): AttendanceOutcome | null {
    if (a.status === "CHECKED_IN") return "ATTENDED";
    if (a.status === "NO_SHOW") return a.creditReturnedAt ? "EXCUSED" : "NO_SHOW";
    return null;
}

/** Cancelling less than 3 hours before class still uses up the class. */
export function isLateCancellation(startsAt: Date, now: Date): boolean {
    return now > subHours(startsAt, FREE_CANCEL_HOURS);
}

export function classEndsAt(c: { startsAt: Date; durationMin: number }): Date {
    return addMinutes(c.startsAt, c.durationMin);
}

export function isEditable(endsAt: Date, now: Date): boolean {
    return endsAt <= now && now <= addDays(endsAt, EDIT_WINDOW_DAYS);
}

export function followUpTimeFor(endsAt: Date): Date {
    const local = toZonedTime(endsAt, STUDIO_TZ);
    const sameEvening = setHours(startOfDay(local), FOLLOW_UP_HOUR);
    return fromZonedTime(local <= sameEvening ? sameEvening : addDays(sameEvening, 1), STUDIO_TZ);
}

export type AttendanceClass = {
    id: string;
    name: string;
    startsAt: Date;
    durationMin: number;
    unmarked: number;
    attendancePromptSentAt: Date | null;
    attendanceFollowUpSentAt: Date | null;
};

/** Which classes to message about now. A class due for both only goes in the follow-up. */
export function planAttendanceMessages<T extends AttendanceClass>(
    classes: T[],
    now: Date,
): { followUp: T[]; prompts: T[] } {
    const isEvening = toZonedTime(now, STUDIO_TZ).getHours() >= FOLLOW_UP_HOUR;
    const followUp: T[] = [];
    const prompts: T[] = [];

    for (const c of [...classes].sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime())) {
        const endsAt = classEndsAt(c);
        if (c.unmarked === 0 || endsAt > now) continue;
        const isRecent = endsAt > subHours(now, PROMPT_WINDOW_HOURS);

        if (
            isEvening &&
            !c.attendanceFollowUpSentAt &&
            (c.attendancePromptSentAt || isRecent) &&
            followUpTimeFor(endsAt) <= now
        ) {
            followUp.push(c);
        } else if (!c.attendancePromptSentAt && isRecent) {
            prompts.push(c);
        }
    }
    return { followUp, prompts };
}

export function isAutoAttendedDue(endsAt: Date, now: Date): boolean {
    return addHours(endsAt, AUTO_ATTENDED_HOURS) <= now;
}

const STUDIO_ORANGE = "#dc7a3d"; // --color-primary-600 in app/globals.css
const MAX_ROWS = 12;

type MessageClass = Pick<AttendanceClass, "name" | "startsAt" | "unmarked">;

function people(n: number): string {
    return n === 1 ? "1 person" : `${n} people`;
}

function card(title: string, rows: string[], note: string, url: string) {
    return {
        type: "flex" as const,
        altText: title.slice(0, 400),
        contents: {
            type: "bubble" as const,
            body: {
                type: "box",
                layout: "vertical",
                spacing: "md",
                contents: [
                    { type: "text", text: "📝 Attendance", weight: "bold", size: "sm", color: STUDIO_ORANGE },
                    { type: "text", text: title, weight: "bold", size: "lg", wrap: true },
                    ...rows.map((text) => ({ type: "text", text, size: "md", wrap: true })),
                    { type: "text", text: note, size: "sm", color: "#666666", wrap: true },
                ],
            },
            footer: {
                type: "box",
                layout: "vertical",
                contents: [
                    {
                        type: "button",
                        style: "primary",
                        color: STUDIO_ORANGE,
                        action: { type: "uri", label: "Mark attendance", uri: url },
                    },
                ],
            },
        },
    };
}

export function buildPromptMessage(c: MessageClass, url: string) {
    return card(`Who came to ${c.name}?`, [], `${formatTime(c.startsAt)} class · ${people(c.unmarked)} to mark`, url);
}

export function buildFollowUpMessage(classes: MessageClass[], now: Date, url: string) {
    const title =
        classes.length === 1 ? "1 class still needs attendance" : `${classes.length} classes still need attendance`;
    const rows = classes.slice(0, MAX_ROWS).map((c) => {
        const day = isSameStudioDay(c.startsAt, now) ? "" : `${formatDayMonth(c.startsAt)} `;
        return `${day}${formatTime(c.startsAt)} ${c.name}: ${people(c.unmarked)}`;
    });
    if (classes.length > MAX_ROWS) rows.push(`+ ${classes.length - MAX_ROWS} more`);
    return card(title, rows, `Anyone left unmarked counts as attended ${AUTO_ATTENDED_HOURS} hours after class.`, url);
}
