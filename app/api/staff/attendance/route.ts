import { NextRequest, NextResponse } from "next/server";
import { subDays } from "date-fns";
import { z } from "zod";
import { AttendanceError, applyOutcome, canReturnCredit } from "@/lib/attendance/mark";
import { EDIT_WINDOW_DAYS, classEndsAt, isEditable, outcomeOf } from "@/lib/attendance/plan";
import { resolveAuthenticatedMember } from "@/lib/auth/member-request";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

async function requireStaff(request: NextRequest) {
    const result = await resolveAuthenticatedMember(request);
    if (!result.ok) {
        return { rejected: NextResponse.json({ error: result.error }, { status: result.status, headers: NO_STORE }) };
    }
    if (!result.member.isAdmin) {
        return {
            rejected: NextResponse.json({ error: "This page is for studio admins." }, { status: 403, headers: NO_STORE }),
        };
    }
    return { admin: result.member };
}

/** GET: finished classes that can still be edited, newest first, with everyone booked. */
export async function GET(request: NextRequest) {
    const { admin, rejected } = await requireStaff(request);
    if (!admin) return rejected;

    try {
        const now = new Date();
        const classes = await prisma.classOccurrence.findMany({
            where: {
                isCancelled: false,
                // One extra day covers the class length; isEditable is the exact check.
                startsAt: { gt: subDays(now, EDIT_WINDOW_DAYS + 1), lte: now },
                attendances: { some: { status: { not: "CANCELLED" } } },
            },
            select: {
                id: true,
                name: true,
                startsAt: true,
                durationMin: true,
                instructor: { select: { name: true } },
                attendances: {
                    where: { status: { not: "CANCELLED" } },
                    select: {
                        id: true,
                        status: true,
                        markedBy: true,
                        creditReturnedAt: true,
                        member: { select: { displayName: true } },
                        consumedPackage: { select: { expiresAt: true, offer: { select: { type: true } } } },
                    },
                    orderBy: { createdAt: "asc" },
                },
            },
            orderBy: { startsAt: "desc" },
        });

        return NextResponse.json(
            {
                classes: classes
                    .filter((c) => isEditable(classEndsAt(c), now))
                    .map((c) => ({
                        id: c.id,
                        name: c.name,
                        startsAt: c.startsAt,
                        instructorName: c.instructor.name,
                        people: c.attendances.map((a) => ({
                            attendanceId: a.id,
                            name: a.member.displayName,
                            outcome: outcomeOf(a),
                            auto: a.markedBy === "auto",
                            canExcuse: canReturnCredit(a, now),
                        })),
                    })),
            },
            { headers: NO_STORE },
        );
    } catch (error) {
        console.error("[api-staff-attendance] Error loading classes:", error);
        return NextResponse.json({ error: "Failed to load classes" }, { status: 500 });
    }
}

const bodySchema = z.object({
    attendanceIds: z.array(z.string().min(1)).min(1).max(100),
    outcome: z.enum(["ATTENDED", "NO_SHOW", "EXCUSED"]),
    /** "Everyone else came": don't overwrite what another admin just marked. */
    onlyIfUnmarked: z.boolean().optional(),
});

/** POST: record an outcome for one or more people. Each is saved on its own; `errors` lists any that weren't. */
export async function POST(request: NextRequest) {
    const { admin, rejected } = await requireStaff(request);
    if (!admin) return rejected;

    const parsed = bodySchema.safeParse(await request.json().catch(() => null));
    if (!parsed.success) {
        return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }
    const { attendanceIds, outcome, onlyIfUnmarked } = parsed.data;

    const errors: { attendanceId: string; error: string }[] = [];
    for (const attendanceId of new Set(attendanceIds)) {
        try {
            await prisma.$transaction(async (tx) => {
                const booking = await tx.attendance.findUnique({
                    where: { id: attendanceId },
                    select: { classOccurrence: { select: { startsAt: true, durationMin: true, isCancelled: true } } },
                });
                if (!booking || booking.classOccurrence.isCancelled) throw new AttendanceError("Booking not found.");
                if (!isEditable(classEndsAt(booking.classOccurrence), new Date())) {
                    throw new AttendanceError(`Attendance can only be changed for ${EDIT_WINDOW_DAYS} days after class.`);
                }
                await applyOutcome(tx, { attendanceId, outcome, by: admin.id, onlyIfUnmarked });
            });
        } catch (error) {
            if (!(error instanceof AttendanceError)) {
                console.error(`[api-staff-attendance] Error marking ${attendanceId}:`, error);
            }
            errors.push({
                attendanceId,
                error: error instanceof AttendanceError ? error.message : "Couldn't save. Please try again.",
            });
        }
    }

    expireCacheTags(CACHE_TAGS.memberStats, CACHE_TAGS.staffStats);
    return NextResponse.json({ errors });
}
