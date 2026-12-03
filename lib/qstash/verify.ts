import { NextRequest, NextResponse } from "next/server";
import { Receiver } from "@upstash/qstash";

/**
 * Checks a QStash schedule request's signature. Returns an error response
 * (500 when the signing keys are not configured, 401 when the signature is
 * missing or invalid), or null when the request may run. `tag` prefixes logs.
 */
export async function verifyQStashRequest(request: NextRequest, tag: string): Promise<NextResponse | null> {
    const currentSigningKey = process.env.QSTASH_CURRENT_SIGNING_KEY;
    const nextSigningKey = process.env.QSTASH_NEXT_SIGNING_KEY;
    if (!currentSigningKey || !nextSigningKey) {
        console.error(`[${tag}] QStash signing keys are not configured`);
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
    return null;
}
