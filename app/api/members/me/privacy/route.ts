import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { resolveAuthenticatedMember } from "@/lib/auth/member-request";
import { serverErrorResponse } from "@/lib/api/server-error";
import { privacyBodySchema } from "@/lib/attendees/privacy-body";
import type { Prisma } from "@/generated/prisma/client";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "no-store" };

/** Set the "Who's going" opt-out and/or acknowledge its notice. */
export async function PATCH(request: NextRequest) {
    const result = await resolveAuthenticatedMember(request);
    if (!result.ok) {
        return NextResponse.json(
            { error: result.error },
            { status: result.status, headers: NO_STORE },
        );
    }

    try {
        const parsed = privacyBodySchema.safeParse(await request.json());
        if (!parsed.success) {
            return NextResponse.json(
                { error: "Validation failed" },
                { status: 400, headers: NO_STORE },
            );
        }
        const body = parsed.data;

        const data: Prisma.MemberUpdateInput = {};
        if (body.showInAttendeeList !== undefined) {
            data.showInAttendeeList = body.showInAttendeeList;
            // An opted-out member's picture isn't kept.
            if (body.showInAttendeeList === false) data.pictureUrl = null;
        }
        // Acknowledging, or changing the toggle, both mean the member saw the explanation.
        if (result.member.attendeeListNoticeAt === null) {
            data.attendeeListNoticeAt = new Date();
        }

        const privacy = await prisma.member.update({
            where: { id: result.member.id },
            data,
            select: { showInAttendeeList: true, attendeeListNoticeAt: true, pictureUrl: true },
        });
        return NextResponse.json({ privacy }, { headers: NO_STORE });
    } catch (error) {
        const res = serverErrorResponse("api-members-privacy", error);
        res.headers.set("Cache-Control", "no-store");
        return res;
    }
}
