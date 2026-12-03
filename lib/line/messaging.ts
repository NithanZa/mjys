// Minimal LINE Messaging API client (server-only). Uses the MitrJourney
// official account's channel access token.

import { createHash } from "node:crypto";

const PUSH_URL = "https://api.line.me/v2/bot/message/push";

// Minimal Flex typing: we only build bubbles; LINE validates the rest.
export type FlexBubble = { type: "bubble"; [key: string]: unknown };
export type LineMessage =
    | { type: "text"; text: string }
    | { type: "flex"; altText: string; contents: FlexBubble };

export type PushResult =
    | { ok: true }
    // retryable: worth trying again on a later run (rate limit, LINE outage, network).
    | { ok: false; retryable: boolean; status: number; error: string };

/**
 * Link that opens `path` inside the LINE MINI App, e.g. miniAppUrl("/book").
 * Uses each deployment's NEXT_PUBLIC_LIFF_ID.
 */
export function miniAppUrl(path: string): string {
    const liffId = process.env.NEXT_PUBLIC_LIFF_ID;
    if (!liffId) throw new Error("NEXT_PUBLIC_LIFF_ID is not configured");
    return `https://miniapp.line.me/${liffId}${path}`;
}

/**
 * Deterministic UUID for LINE's X-Line-Retry-Key, so retrying the same logical
 * push within 24h never delivers it twice.
 */
export function retryKeyFor(seed: string): string {
    const h = createHash("sha256").update(seed).digest("hex");
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export async function pushMessage(
    to: string,
    messages: LineMessage[],
    retryKey: string,
): Promise<PushResult> {
    const token = process.env.LINE_MESSAGING_ACCESS_TOKEN;
    if (!token) throw new Error("LINE_MESSAGING_ACCESS_TOKEN is not configured");

    let res: Response;
    try {
        res = await fetch(PUSH_URL, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
                "X-Line-Retry-Key": retryKey,
            },
            body: JSON.stringify({ to, messages }),
            cache: "no-store",
        });
    } catch (err) {
        return { ok: false, retryable: true, status: 0, error: String(err) };
    }

    // 409 = this retry key was already accepted, i.e. the message was delivered.
    if (res.ok || res.status === 409) return { ok: true };

    const body = await res.text().catch(() => "");
    let error = body;
    try {
        error = JSON.parse(body).message ?? body;
    } catch {}

    // 429 is either short-term rate limiting (retry) or the monthly quota (don't).
    const quotaExhausted = res.status === 429 && /monthly limit/i.test(error);
    const retryable = res.status >= 500 || (res.status === 429 && !quotaExhausted);
    return { ok: false, retryable, status: res.status, error: `${res.status} ${error}`.slice(0, 500) };
}
