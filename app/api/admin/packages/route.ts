import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { verifyAdmin } from "@/lib/admin-auth";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";
import { defaultExpiryWarningDays, parseExpiryWarningDays } from "@/lib/packages/expiry-warnings";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/packages
 * Fetches all PackageOffer rows sorted by display order.
 */
export async function GET(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    try {
        const offers = await prisma.packageOffer.findMany({
            orderBy: { sortOrder: "asc" },
        });
        return NextResponse.json({ offers });
    } catch (error) {
        console.error("[api-admin-packages-get] Error loading packages:", error);
        return NextResponse.json({ error: "Failed to load package offers" }, { status: 500 });
    }
}

/**
 * POST /api/admin/packages
 * Creates a new PackageOffer. `expiryWarningDays` is optional and defaults to
 * the formula in lib/packages/expiry-warnings.ts.
 */
export async function POST(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    try {
        const body = await request.json();
        const {
            name,
            type,
            priceTHB,
            discountPriceTHB,
            classCount,
            validityDays,
            tagline,
            perks,
            highlight,
            sortOrder,
            active,
            expiryWarningDays,
        } = body;

        // Validation
        if (!name || !type || priceTHB === undefined || !validityDays || !tagline || sortOrder === undefined || classCount === undefined) {
            return NextResponse.json(
                { error: "Missing required fields: name, type, priceTHB, classCount, validityDays, tagline, sortOrder" },
                { status: 400 },
            );
        }

        // Validate type is valid PackageType enum
        const validTypes = ["CLASSES_5", "CLASSES_10", "CLASSES_20", "WALK_IN"];
        if (!validTypes.includes(type)) {
            return NextResponse.json(
                { error: `Invalid package type. Must be one of: ${validTypes.join(", ")}` },
                { status: 400 },
            );
        }

        const parsedClassCount = Number(classCount);
        if (!Number.isInteger(parsedClassCount) || parsedClassCount < 1) {
            return NextResponse.json(
                { error: "classCount must be a positive integer" },
                { status: 400 },
            );
        }

        const validity = parseInt(validityDays, 10);
        let warningDays: number[];
        if (expiryWarningDays === undefined) {
            warningDays = defaultExpiryWarningDays(validity);
        } else {
            const parsed = parseExpiryWarningDays(expiryWarningDays, validity);
            if (!parsed.ok) {
                return NextResponse.json({ error: parsed.error }, { status: 400 });
            }
            warningDays = parsed.value;
        }

        const offer = await prisma.packageOffer.create({
            data: {
                name,
                type,
                priceTHB: parseInt(priceTHB, 10),
                discountPriceTHB: discountPriceTHB !== null && discountPriceTHB !== undefined && discountPriceTHB !== "" ? parseInt(discountPriceTHB, 10) : null,
                classCount: parsedClassCount,
                validityDays: validity,
                expiryWarningDays: warningDays,
                tagline,
                perks: Array.isArray(perks) ? perks : [],
                highlight: Boolean(highlight),
                sortOrder: parseInt(sortOrder, 10),
                active: active !== undefined ? Boolean(active) : true,
            },
        });

        expireCacheTags(CACHE_TAGS.packageOffers, CACHE_TAGS.memberStats);
        return NextResponse.json({ success: true, offer });
    } catch (error) {
        console.error("[api-admin-packages-post] Error creating package offer:", error);
        return NextResponse.json({ error: "Failed to create package offer" }, { status: 500 });
    }
}
