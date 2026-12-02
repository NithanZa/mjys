import { NextRequest, NextResponse } from "next/server";
import { Receiver } from "@upstash/qstash";
import { sendDueClassReminders } from "@/lib/reminders/class-reminder";

export const dynamic = "force-dynamic";

/**
 * POST /api/cron/class-reminders
 * Called every 15 minutes by an Upstash QStash schedule
 * (see scripts/setup-reminder-schedule.ts). Only QStash-signed requests run.
 */
export async function POST(request: NextRequest) {
    const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
    const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
    if (!currentSigningKey || !nextSigningKey) {
        console.error("[class-reminders] QStash signing keys are not configured");
        return NextResponse.json({ error: "Not configured" }, { status: 500 });
    }

    const signature = request.headers.get("upstash-signature");
    const body = await request.text();
    const valid =
        signature !== null &&
        (await new Receiver({ currentSigningKey, nextSigningKey })
            .verify({ signature, body })
            .catch(() => false));
    if (!valid) {
        return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    try {
        const summary = await sendDueClassReminders();
        return NextResponse.json(summary);
    } catch (error) {
        console.error("[class-reminders] run failed:", error);
        return NextResponse.json({ error: "Reminder run failed" }, { status: 500 });
    }
}
