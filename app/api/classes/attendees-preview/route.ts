import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { resolveAuthenticatedMember } from "@/lib/auth/member-request";
import { serverErrorResponse } from "@/lib/api/server-error";
import {
    ACTIVE_ATTENDANCE_STATUSES,
    shapeAttendeesResponse,
    toAttendeesPreview,
    type AttendeeRow,
    type AttendeesPreview,
} from "@/lib/attendees/shape";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const MAX_IDS = 60;

export type AttendeesPreviewResponse = { previews: Record<string, AttendeesPreview> };

/**
 * GET /api/classes/attendees-preview?ids=a,b,c
 * "Who's going" previews for the class cards in the schedule list, in one
 * request. Members only: guests get an empty map, and member data is never
 * queried for them (the list already shows spots left). Same privacy rules as
 * /api/classes/[occurrenceId]/attendees.
 */
export async function GET(request: NextRequest) {
    const ids = [
        ...new Set(
            (request.nextUrl.searchParams.get("ids") ?? "")
                .split(",")
                .map((id) => id.trim())
                .filter(Boolean),
        ),
    ];
    if (ids.length > MAX_IDS) {
        return NextResponse.json({ error: `At most ${MAX_IDS} ids` }, { status: 400, headers: NO_STORE });
    }

    try {
        const resolved = await resolveAuthenticatedMember(request);
        if (!resolved.ok && resolved.status === 500) {
            return NextResponse.json({ error: resolved.error }, { status: 500, headers: NO_STORE });
        }
        if (!resolved.ok || ids.length === 0) {
            const empty: AttendeesPreviewResponse = { previews: {} };
            return NextResponse.json(empty, { headers: NO_STORE });
        }

        const rows = await prisma.attendance.findMany({
            where: {
                classOccurrenceId: { in: ids },
                status: { in: [...ACTIVE_ATTENDANCE_STATUSES] },
            },
            orderBy: { createdAt: "asc" },
            select: {
                classOccurrenceId: true,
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

        const byClass = new Map<string, AttendeeRow[]>();
        for (const row of rows) {
            const list = byClass.get(row.classOccurrenceId) ?? [];
            list.push({ memberId: row.memberId, ...row.member });
            byClass.set(row.classOccurrenceId, list);
        }

        const viewer = resolved.member;
        const previews: Record<string, AttendeesPreview> = {};
        for (const [occurrenceId, classRows] of byClass) {
            const preview = toAttendeesPreview(
                shapeAttendeesResponse({
                    viewer: {
                        memberId: viewer.id,
                        showInAttendeeList: viewer.showInAttendeeList,
                        attendeeListNoticeAt: viewer.attendeeListNoticeAt,
                    },
                    // Capacity isn't part of the preview.
                    capacity: 0,
                    rows: classRows,
                }),
            );
            if (preview) previews[occurrenceId] = preview;
        }

        const body: AttendeesPreviewResponse = { previews };
        return NextResponse.json(body, { headers: NO_STORE });
    } catch (error) {
        const res = serverErrorResponse("api-class-attendees-preview", error);
        res.headers.set("Cache-Control", "private, no-store");
        return res;
    }
}
