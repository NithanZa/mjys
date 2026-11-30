import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyAdmin } from "@/lib/admin-auth";
import { CACHE_TAGS, expireCacheTag } from "@/lib/cache/tags";

export const dynamic = "force-dynamic";

export async function GET(
    request: NextRequest,
    props: { params: Promise<{ id: string }> },
) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    const { id } = await props.params;
    try {
        const roster = await prisma.attendance.findMany({
            where: {
                classOccurrenceId: id,
                status: "BOOKED",
            },
            include: {
                member: true,
            },
            orderBy: {
                createdAt: "asc",
            },
        });

        return NextResponse.json({ roster });
    } catch (error) {
        console.error("[api-admin-roster] Error loading roster:", error);
        return NextResponse.json({ error: "Failed to load class roster" }, { status: 500 });
    }
}

class RosterError extends Error {
    constructor(
        message: string,
        readonly status: number,
    ) {
        super(message);
    }
}

/**
 * POST /api/admin/classes/[id]/roster  { memberId }
 * Adds a member to a special class directly. Used when the member arranged
 * the booking with the studio (e.g. "contact admin" classes) instead of
 * paying in the app. No class-pack credit is consumed.
 */
export async function POST(
    request: NextRequest,
    props: { params: Promise<{ id: string }> },
) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    const { id } = await props.params;
    const body = await request.json().catch(() => ({}));
    const memberId = typeof body.memberId === "string" ? body.memberId : "";
    if (!memberId) {
        return NextResponse.json({ error: "memberId is required" }, { status: 400 });
    }

    try {
        const attendance = await prisma.$transaction(async (tx) => {
            const occurrence = await tx.classOccurrence.findUnique({ where: { id } });
            if (!occurrence) throw new RosterError("Class not found.", 404);
            if (!occurrence.isSpecial) {
                throw new RosterError("Members can only be added directly to special classes.", 400);
            }
            if (occurrence.isCancelled) throw new RosterError("This class has been cancelled.", 409);
            if (occurrence.bookedCount >= occurrence.capacity) {
                throw new RosterError("This class is full. Raise the capacity first.", 409);
            }

            const member = await tx.member.findUnique({ where: { id: memberId } });
            if (!member) throw new RosterError("Member not found.", 404);

            const duplicate = await tx.attendance.findFirst({
                where: { memberId, classOccurrenceId: id, status: { in: ["BOOKED", "CHECKED_IN"] } },
            });
            if (duplicate) throw new RosterError(`${member.displayName} is already on this class.`, 409);

            await tx.classOccurrence.update({
                where: { id },
                data: { bookedCount: { increment: 1 } },
            });
            return tx.attendance.create({
                data: { memberId, classOccurrenceId: id, status: "BOOKED" },
                include: { member: true },
            });
        });

        expireCacheTag(CACHE_TAGS.classes);
        return NextResponse.json({ success: true, attendance });
    } catch (error) {
        if (error instanceof RosterError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        console.error("[api-admin-roster] Error adding member:", error);
        return NextResponse.json({ error: "Failed to add member to class" }, { status: 500 });
    }
}

/**
 * DELETE /api/admin/classes/[id]/roster?attendanceId=...
 * Removes a booked member from a special class. Any refund is handled by the
 * studio outside the app.
 */
export async function DELETE(
    request: NextRequest,
    props: { params: Promise<{ id: string }> },
) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    const { id } = await props.params;
    const attendanceId = request.nextUrl.searchParams.get("attendanceId");
    if (!attendanceId) {
        return NextResponse.json({ error: "attendanceId is required" }, { status: 400 });
    }

    try {
        await prisma.$transaction(async (tx) => {
            const attendance = await tx.attendance.findUnique({
                where: { id: attendanceId },
                include: { classOccurrence: true },
            });
            if (!attendance || attendance.classOccurrenceId !== id || attendance.status !== "BOOKED") {
                throw new RosterError("Active booking not found.", 404);
            }
            if (!attendance.classOccurrence.isSpecial) {
                throw new RosterError("Members can only be removed directly from special classes.", 400);
            }

            await tx.attendance.update({
                where: { id: attendanceId },
                data: { status: "CANCELLED" },
            });
            await tx.classOccurrence.update({
                where: { id },
                data: { bookedCount: { decrement: 1 } },
            });
        });

        expireCacheTag(CACHE_TAGS.classes);
        return NextResponse.json({ success: true });
    } catch (error) {
        if (error instanceof RosterError) {
            return NextResponse.json({ error: error.message }, { status: error.status });
        }
        console.error("[api-admin-roster] Error removing member:", error);
        return NextResponse.json({ error: "Failed to remove member from class" }, { status: 500 });
    }
}
