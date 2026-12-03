import { NextRequest, NextResponse } from "next/server";
import { verifyQStashRequest } from "@/lib/qstash/verify";
import { sendDuePackageExpiryWarnings } from "@/lib/reminders/package-expiry";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/package-expiry-warnings
 * Called daily at 10:00 studio time by an Upstash QStash schedule
 * (see scripts/setup-package-expiry-schedule.ts). Only QStash-signed requests run.
 */
export async function POST(request: NextRequest) {
    const rejected = await verifyQStashRequest(request, "package-expiry");
    if (rejected) return rejected;

    try {
        const summary = await sendDuePackageExpiryWarnings();
        return NextResponse.json(summary);
    } catch (error) {
        console.error("[package-expiry] run failed:", error);
        return NextResponse.json({ error: "Expiry warning run failed" }, { status: 500 });
    }
}
