import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { decodeMemberPassSecure } from "@/lib/qr";
import { applyOutcome } from "@/lib/attendance/mark";
import { newlyReachedTiers } from "@/lib/levels";
import { getStudioSettings } from "@/lib/settings/server";
import { studioToday } from "@/lib/dates";
import { addDays } from "date-fns";
import { verifyAdmin } from "@/lib/admin-auth";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/scanner/verify
 * Scans a customer's Member Pass QR token, verifies their booking,
 * and performs an atomic on-day check-in.
 * Supports manual check-in via forceMemberId.
 */
export async function POST(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    try {
        const { token, forceMemberId } = await request.json();
        let memberId: string | null = null;

        if (forceMemberId) {
            // Manual check-in override
            memberId = forceMemberId;
        } else if (token) {
            // Secure QR decoding
            memberId = await decodeMemberPassSecure(token);
        }

        if (!memberId) {
            return NextResponse.json(
                { error: "Invalid or expired QR Member Pass token. Please try again." },
                { status: 400 },
            );
        }

        const { memberLevels } = await getStudioSettings();

        // Run the entire check-in workflow inside a safe database transaction
        const checkInResult = await prisma.$transaction(async (tx) => {
            // 1. Resolve member
            const member = await tx.member.findUnique({
                where: { id: memberId },
            });

            if (!member) throw new Error("MEMBER_NOT_FOUND");

            // 2. Look up today's scheduled classes for this member's booking
            const today = studioToday();
            const tomorrow = addDays(today, 1);

            const booking = await tx.attendance.findFirst({
                where: {
                    memberId: member.id,
                    status: "BOOKED",
                    classOccurrence: {
                        startsAt: {
                            gte: today,
                            lt: tomorrow,
                        },
                    },
                },
                include: {
                    classOccurrence: {
                        include: {
                            instructor: true,
                        },
                    },
                },
                orderBy: {
                    classOccurrence: {
                        startsAt: "asc",
                    },
                },
            });

            if (!booking) throw new Error("NO_BOOKINGS_TODAY");

            // 3. Check in: attendance, class count, level and milestones
            const marked = await applyOutcome(tx, {
                attendanceId: booking.id,
                outcome: "ATTENDED",
                by: "scanner",
                checkedInAt: new Date(),
            });

            const newTier = newlyReachedTiers(
                member.classesAttended,
                marked.member.classesAttended,
                memberLevels,
            ).at(-1);

            return {
                member: marked.member,
                booking: marked.attendance,
                classOccurrence: booking.classOccurrence,
                unlockedMilestones: marked.unlockedMilestones,
                newLevelCrossed: newTier?.label ?? null,
            };
        });

        expireCacheTags(CACHE_TAGS.memberStats, CACHE_TAGS.staffStats);
        return NextResponse.json({
            success: true,
            ...checkInResult,
        });
    } catch (error: any) {
        console.error("[api-scanner-verify] Check-In failure:", error);
        const msg = error.message;
        if (msg === "MEMBER_NOT_FOUND") {
            return NextResponse.json({ error: "Customer profile not registered." }, { status: 404 });
        }
        if (msg === "NO_BOOKINGS_TODAY") {
            return NextResponse.json(
                { error: "No active booking found for today. Please ask the member to book the class first." },
                { status: 404 },
            );
        }
        return NextResponse.json({ error: "Check-in transaction aborted. Database issue." }, { status: 500 });
    }
}
