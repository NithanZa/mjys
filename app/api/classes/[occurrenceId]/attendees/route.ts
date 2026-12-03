import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { resolveAuthenticatedMember } from "@/lib/auth/member-request";
import { serverErrorResponse } from "@/lib/api/server-error";
import { ACTIVE_ATTENDANCE_STATUSES, shapeAttendeesResponse } from "@/lib/attendees/shape";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };

/**
 * "Who's going" for one class. Never cached: the response depends on the
 * viewer. Guests get only the count; members get first names and pictures of
 * visible attendees (see lib/attendees/shape.ts).
 */
export async function GET(
    request: NextRequest,
    ctx: RouteContext<"/api/classes/[occurrenceId]/attendees">,
) {
    const { occurrenceId } = await ctx.params;

    try {
        const occurrence = await prisma.classOccurrence.findUnique({
            where: { id: occurrenceId },
            select: { capacity: true },
        });
        if (!occurrence) {
            return NextResponse.json({ error: "Class not found" }, { status: 404, headers: NO_STORE });
        }

        const resolved = await resolveAuthenticatedMember(request);
        if (!resolved.ok && resolved.status === 500) {
            return NextResponse.json({ error: resolved.error }, { status: 500, headers: NO_STORE });
        }

        const where = {
            classOccurrenceId: occurrenceId,
            status: { in: [...ACTIVE_ATTENDANCE_STATUSES] },
        };

        if (!resolved.ok) {
            // Guests: count only. Member data is never queried.
            const count = await prisma.attendance.count({ where });
            return NextResponse.json(
                shapeAttendeesResponse({ viewer: null, capacity: occurrence.capacity, count }),
                { headers: NO_STORE },
            );
        }

        const rows = await prisma.attendance.findMany({
            where,
            orderBy: { createdAt: "asc" },
            select: {
                memberId: true,
                member: {
                    select: {
                        displayName: true,
                        pictureUrl: true,
                        showInAttendeeList: true,
                        attendeeListNoticeAt: true,
                    },
                },
            },
        });

        const viewer = resolved.member;
        return NextResponse.json(
            shapeAttendeesResponse({
                viewer: {
                    memberId: viewer.id,
                    showInAttendeeList: viewer.showInAttendeeList,
                    attendeeListNoticeAt: viewer.attendeeListNoticeAt,
                },
                capacity: occurrence.capacity,
                rows: rows.map((row) => ({ memberId: row.memberId, ...row.member })),
            }),
            { headers: NO_STORE },
        );
    } catch (error) {
        const res = serverErrorResponse("api-class-attendees", error);
        res.headers.set("Cache-Control", "private, no-store");
        return res;
    }
}
