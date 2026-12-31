import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { parseISO } from "date-fns";
import { verifyAdmin } from "@/lib/admin-auth";
import { isClassLevel } from "@/lib/intensity";
import { getStudioSettings } from "@/lib/settings/server";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    try {
        const body = await request.json();
        const { name, description, tagline, intensity, isSpecial, specialPriceTHB, instructorId, startsAt, durationMin, capacity } = body;

        // Validation
        if (!name || !instructorId || !startsAt || !durationMin || !capacity) {
            return NextResponse.json(
                { error: "Missing required fields: name, instructorId, startsAt, durationMin, capacity" },
                { status: 400 },
            );
        }

        // A special class price is optional (no price = contact admin to book),
        // but when given it must be positive. Normal classes never have one.
        const hasSpecialPrice =
            isSpecial && specialPriceTHB !== undefined && specialPriceTHB !== null && String(specialPriceTHB).trim() !== "";
        const parsedSpecialPrice = hasSpecialPrice ? parseInt(specialPriceTHB, 10) : null;
        if (parsedSpecialPrice !== null && (Number.isNaN(parsedSpecialPrice) || parsedSpecialPrice <= 0)) {
            return NextResponse.json(
                { error: "Special class price must be a positive number, or empty for contact admin" },
                { status: 400 },
            );
        }

        const { classLevels } = await getStudioSettings();
        const classLevel = intensity ?? classLevels[0].code;
        if (!isClassLevel(classLevel, classLevels)) {
            return NextResponse.json({ error: "That class level no longer exists. Reload and pick another." }, { status: 400 });
        }

        // Validate instructor exists
        const instructor = await prisma.instructor.findUnique({ where: { id: instructorId } });
        if (!instructor) {
            return NextResponse.json({ error: "Instructor not found" }, { status: 404 });
        }

        const occurrence = await prisma.classOccurrence.create({
            data: {
                name,
                description: description ?? "",
                tagline: tagline ?? "",
                intensity: classLevel,
                isSpecial: Boolean(isSpecial),
                specialPriceTHB: parsedSpecialPrice,
                instructorId,
                startsAt: parseISO(startsAt),
                durationMin: parseInt(durationMin, 10),
                capacity: parseInt(capacity, 10),
                bookedCount: 0,
            },
            include: {
                instructor: true,
            },
        });

        expireCacheTags(CACHE_TAGS.classes, CACHE_TAGS.staffStats);
        return NextResponse.json({ success: true, occurrence });
    } catch (error) {
        console.error("[api-admin-classes-post] Error creating class occurrence:", error);
        return NextResponse.json({ error: "Failed to schedule class occurrence" }, { status: 500 });
    }
}
