// The one place that records whether a booked member came to class, used by the
// QR scanner, the staff attendance page and the 72-hour auto-mark. Keeps the
// member's class count, level, milestones and pack balance in step.

import type { Prisma } from "@/generated/prisma/client";
import { outcomeOf, type AttendanceOutcome } from "@/lib/attendance/plan";
import { getLevel, newlyReachedTiers } from "@/lib/levels";
import { syncLotStatus } from "@/lib/packages/balance";
import { getStudioSettings } from "@/lib/settings/server";

export class AttendanceError extends Error {}

type CreditSource = {
    consumedPackage: { expiresAt: Date; offer: { type: string } } | null;
};

/** Same refund rules as cancelling early: walk-ins and expired packs get nothing back. */
export function canReturnCredit(a: CreditSource, now: Date): boolean {
    const lot = a.consumedPackage;
    return lot !== null && lot.offer.type !== "WALK_IN" && lot.expiresAt >= now;
}

export async function applyOutcome(
    tx: Prisma.TransactionClient,
    input: {
        attendanceId: string;
        outcome: AttendanceOutcome;
        /** "scanner", "auto" or the admin's member id. */
        by: string;
        /** Leave the booking alone if someone has already marked it. */
        onlyIfUnmarked?: boolean;
        /** Defaults to the class start time. */
        checkedInAt?: Date;
    },
) {
    const now = new Date();
    const { memberId } = await tx.attendance
        .findUniqueOrThrow({ where: { id: input.attendanceId }, select: { memberId: true } })
        .catch(() => {
            throw new AttendanceError("Booking not found.");
        });

    // Two admins can tap the same person at once; take turns, then read the current state.
    await tx.$queryRaw`SELECT "id" FROM "Member" WHERE "id" = ${memberId} FOR UPDATE`;
    const member = await tx.member.findUniqueOrThrow({ where: { id: memberId } });
    const attendance = await tx.attendance.findUniqueOrThrow({
        where: { id: input.attendanceId },
        include: {
            classOccurrence: { select: { startsAt: true } },
            consumedPackage: { include: { offer: { select: { type: true } } } },
        },
    });
    if (attendance.status === "CANCELLED") throw new AttendanceError("This booking was cancelled.");

    const current = outcomeOf(attendance);
    if (current === input.outcome || (input.onlyIfUnmarked && current)) {
        return { changed: false, member, attendance, unlockedMilestones: [] as string[] };
    }

    const lotId = attendance.consumedPackageId;
    if (input.outcome === "EXCUSED") {
        if (!lotId || !canReturnCredit(attendance, now)) {
            throw new AttendanceError("This class can't be given back: the pack has expired or was a walk-in.");
        }
        await tx.package.update({
            where: { id: lotId },
            data: { classesRemaining: { increment: 1 }, status: "ACTIVE" },
        });
    } else if (current === "EXCUSED" && lotId) {
        const debit = await tx.package.updateMany({
            where: { id: lotId, classesRemaining: { gt: 0 } },
            data: { classesRemaining: { decrement: 1 } },
        });
        if (debit.count === 0) {
            throw new AttendanceError("The class was given back and has already been used, so this can't be changed.");
        }
        const lot = await tx.package.findUniqueOrThrow({ where: { id: lotId } });
        await tx.package.update({ where: { id: lotId }, data: { status: syncLotStatus(lot, now) } });
    }

    const attended = input.outcome === "ATTENDED";
    const updatedAttendance = await tx.attendance.update({
        where: { id: attendance.id },
        data: {
            status: attended ? "CHECKED_IN" : "NO_SHOW",
            checkedInAt: attended ? (input.checkedInAt ?? attendance.classOccurrence.startsAt) : null,
            creditReturnedAt: input.outcome === "EXCUSED" ? now : null,
            markedBy: input.by,
            markedAt: now,
        },
    });

    const before = member.classesAttended;
    const after = Math.max(0, before + Number(attended) - Number(current === "ATTENDED"));
    if (after === before) {
        return { changed: true, member, attendance: updatedAttendance, unlockedMilestones: [] as string[] };
    }

    const { memberLevels } = await getStudioSettings(tx);
    const updatedMember = await tx.member.update({
        where: { id: memberId },
        data: { classesAttended: after, level: getLevel(after, memberLevels).level },
    });

    const lost = newlyReachedTiers(after, before, memberLevels).map((tier): string => tier.code);
    if (lost.length > 0) {
        await tx.memberMilestone.deleteMany({
            where: { memberId, redeemedAt: null, milestone: { code: { in: lost } } },
        });
    }

    const gained = newlyReachedTiers(before, after, memberLevels).map((tier): string => tier.code);
    const unlocked =
        gained.length === 0
            ? []
            : await tx.milestone.findMany({
                  // A redeemed milestone survives a correction, so don't award it twice.
                  where: { code: { in: gained }, memberMilestones: { none: { memberId } } },
              });
    if (unlocked.length > 0) {
        await tx.memberMilestone.createMany({
            data: unlocked.map((m) => ({ memberId, milestoneId: m.id, unlockedAt: now })),
        });
    }

    return {
        changed: true,
        member: updatedMember,
        attendance: updatedAttendance,
        unlockedMilestones: unlocked.map((m) => m.name),
    };
}
