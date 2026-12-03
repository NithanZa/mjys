import { NextRequest, NextResponse } from "next/server";
import { verifyQStashRequest } from "@/lib/qstash/verify";
import { sendDueClassReminders } from "@/lib/reminders/class-reminder";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/class-reminders
 * Called every 15 minutes by an Upstash QStash schedule
 * (see scripts/setup-reminder-schedule.ts). Only QStash-signed requests run.
 */
export async function POST(request: NextRequest) {
    const rejected = await verifyQStashRequest(request, "class-reminders");
    if (rejected) return rejected;

    try {
        const summary = await sendDueClassReminders();
        return NextResponse.json(summary);
    } catch (error) {
        console.error("[class-reminders] run failed:", error);
        return NextResponse.json({ error: "Reminder run failed" }, { status: 500 });
    }
}
