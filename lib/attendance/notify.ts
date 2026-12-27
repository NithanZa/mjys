// Runs every 15 minutes: messages admins about unmarked classes and marks
// anyone still unmarked after 72 hours as attended. Timing rules are in plan.ts.

import { subDays, subHours } from "date-fns";
import { prisma } from "@/lib/db";
import { applyOutcome } from "@/lib/attendance/mark";
import {
    AUTO_ATTENDED_HOURS,
    EDIT_WINDOW_DAYS,
    buildFollowUpMessage,
    buildPromptMessage,
    classEndsAt,
    isAutoAttendedDue,
    planAttendanceMessages,
} from "@/lib/attendance/plan";
import { miniAppUrl, pushMessage, retryKeyFor, type LineMessage } from "@/lib/line/messaging";

const AUTO_MARK_LIMIT = 200;

export type AttendanceRunSummary = {
    prompts: number;
    followUpClasses: number;
    failedPushes: number;
    retryLater: number;
    autoAttended: number;
};

export async function runAttendanceChecks(now = new Date()): Promise<AttendanceRunSummary> {
    const summary: AttendanceRunSummary = {
        prompts: 0,
        followUpClasses: 0,
        failedPushes: 0,
        retryLater: 0,
        autoAttended: 0,
    };
    // First, so an auto-marked class never also gets a message.
    await autoMarkAttended(now, summary);
    await sendMessages(now, summary);
    return summary;
}

async function autoMarkAttended(now: Date, summary: AttendanceRunSummary) {
    const candidates = await prisma.attendance.findMany({
        where: {
            status: "BOOKED",
            classOccurrence: {
                isCancelled: false,
                // Only classes admins were asked about: older history stays untouched.
                attendancePromptSentAt: { not: null },
                startsAt: { lte: subHours(now, AUTO_ATTENDED_HOURS) },
            },
        },
        select: { id: true, classOccurrence: { select: { startsAt: true, durationMin: true } } },
        orderBy: { classOccurrence: { startsAt: "asc" } },
        take: AUTO_MARK_LIMIT,
    });

    for (const a of candidates) {
        if (!isAutoAttendedDue(classEndsAt(a.classOccurrence), now)) continue;
        try {
            const { changed } = await prisma.$transaction((tx) =>
                applyOutcome(tx, { attendanceId: a.id, outcome: "ATTENDED", by: "auto", onlyIfUnmarked: true }),
            );
            if (changed) summary.autoAttended++;
        } catch (error) {
            console.error(`[attendance-checks] auto-mark failed for attendance ${a.id}:`, error);
        }
    }
}

async function sendMessages(now: Date, summary: AttendanceRunSummary) {
    const admins = await prisma.member.findMany({
        // "sa_" accounts signed up by email and have no LINE account to message.
        where: { isAdmin: true, NOT: { lineUserId: { startsWith: "sa_" } } },
        select: { id: true, lineUserId: true },
    });
    if (admins.length === 0) return;

    const rows = await prisma.classOccurrence.findMany({
        where: {
            isCancelled: false,
            startsAt: { gt: subDays(now, EDIT_WINDOW_DAYS), lte: now },
            attendanceFollowUpSentAt: null,
            attendances: { some: { status: "BOOKED" } },
        },
        select: {
            id: true,
            name: true,
            startsAt: true,
            durationMin: true,
            attendancePromptSentAt: true,
            attendanceFollowUpSentAt: true,
            _count: { select: { attendances: { where: { status: "BOOKED" } } } },
        },
    });
    const { followUp, prompts } = planAttendanceMessages(
        rows.map(({ _count, ...c }) => ({ ...c, unmarked: _count.attendances })),
        now,
    );
    if (followUp.length === 0 && prompts.length === 0) return;

    const url = miniAppUrl("/staff/attendance");

    /** False when any push should be retried. Admins already reached are skipped by LINE's retry key. */
    const pushToAdmins = async (message: LineMessage, seed: string): Promise<boolean> => {
        const results = await Promise.all(
            admins.map((admin) => pushMessage(admin.lineUserId, [message], retryKeyFor(`${seed}:${admin.id}`))),
        );
        let delivered = true;
        results.forEach((result, i) => {
            if (result.ok) return;
            if (result.retryable) {
                delivered = false;
                return;
            }
            // Not a friend of the OA, blocked, quota used up, etc. Not retried.
            summary.failedPushes++;
            console.warn(`[attendance-checks] push failed for admin ${admins[i].id}: ${result.error}`);
        });
        if (!delivered) summary.retryLater++;
        return delivered;
    };

    // Claim first so overlapping runs can't both send.
    const claimed: typeof followUp = [];
    for (const c of followUp) {
        const claim = await prisma.classOccurrence.updateMany({
            where: { id: c.id, attendanceFollowUpSentAt: null },
            data: { attendanceFollowUpSentAt: now, attendancePromptSentAt: c.attendancePromptSentAt ?? now },
        });
        if (claim.count > 0) claimed.push(c);
    }
    if (claimed.length > 0) {
        const seed = `attendance-follow-up:${claimed.map((c) => c.id).sort().join(",")}`;
        if (await pushToAdmins(buildFollowUpMessage(claimed, now, url), seed)) {
            summary.followUpClasses = claimed.length;
        } else {
            for (const c of claimed) {
                await prisma.classOccurrence.update({
                    where: { id: c.id },
                    data: { attendanceFollowUpSentAt: null, attendancePromptSentAt: c.attendancePromptSentAt },
                });
            }
        }
    }

    for (const c of prompts) {
        const claim = await prisma.classOccurrence.updateMany({
            where: { id: c.id, attendancePromptSentAt: null },
            data: { attendancePromptSentAt: now },
        });
        if (claim.count === 0) continue;

        const seed = `attendance-prompt:${c.id}:${c.startsAt.toISOString()}`;
        if (await pushToAdmins(buildPromptMessage(c, url), seed)) {
            summary.prompts++;
        } else {
            await prisma.classOccurrence.update({ where: { id: c.id }, data: { attendancePromptSentAt: null } });
        }
    }
}
