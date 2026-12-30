import { NextResponse } from "next/server";
import { getCachedStudioSettings } from "@/lib/settings/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/studio-settings
 * Public endpoint: level names and thresholds, and bottom nav images.
 */
export async function GET() {
    try {
        return NextResponse.json({ settings: await getCachedStudioSettings() });
    } catch (error) {
        console.error("[api-studio-settings-get] Error loading settings:", error);
        return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
    }
}
