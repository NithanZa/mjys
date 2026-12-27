import { NextRequest, NextResponse } from "next/server";
import { runAttendanceChecks } from "@/lib/attendance/notify";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";
import { verifyQStashRequest } from "@/lib/qstash/verify";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/attendance-checks
 * Called every 15 minutes by an Upstash QStash schedule
 * (see scripts/setup-attendance-schedule.ts). Only QStash-signed requests run.
 */
export async function POST(request: NextRequest) {
    const rejected = await verifyQStashRequest(request, "attendance-checks");
    if (rejected) return rejected;

    try {
        const summary = await runAttendanceChecks();
        if (summary.autoAttended > 0) expireCacheTags(CACHE_TAGS.memberStats, CACHE_TAGS.staffStats);
        return NextResponse.json(summary);
    } catch (error) {
        console.error("[attendance-checks] run failed:", error);
        return NextResponse.json({ error: "Attendance run failed" }, { status: 500 });
    }
}
