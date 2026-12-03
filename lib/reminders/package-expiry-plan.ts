// Package expiry warnings: which (lot, stage) pairs to send today, and the LINE
// message. Pure (no Prisma, no fetch) so it can be unit tested; the run loop is
// in lib/reminders/package-expiry.ts.
//
// All dates are studio calendar dates (yyyy-MM-dd keys). A stage with lead N is
// due on expiryDate - N. Rules, in order:
//   1. Only usable lots (classesRemaining > 0, expiresAt >= now).
//   2. A stage with a PackageExpiryWarning row is done (sent, failed, or the
//      launch floor's 'skipped: before launch').
//   3. Stages due before the lot's creation date: keep only the nearest one.
//   4. Due today or earlier (catch-up after missed runs).
//   5. If a member has anything due, also send their stages due tomorrow.
//   6. Never look further than tomorrow.
//   7. One batch per member; the message lists each lot once.

import { addDays, format, parseISO } from "date-fns";
import { formatDayMonth, studioDateKey } from "@/lib/dates";

export type ExpiryLot = {
    id: string;
    memberId: string;
    classesRemaining: number;
    expiresAt: Date;
    createdAt: Date;
    expiryWarningDays: number[];
    sentLeadDays: number[]; // leadDays of existing PackageExpiryWarning rows
};
export type ExpiryWarningItem = { packageId: string; leadDays: number };
export type MemberExpiryBatch = {
    memberId: string;
    items: ExpiryWarningItem[];
    lots: ExpiryLot[];
};

/** Shift a yyyy-MM-dd key by whole calendar days (no timezone involved). */
export function shiftDateKey(key: string, days: number): string {
    return format(addDays(parseISO(key), days), "yyyy-MM-dd");
}

type DueStage = { leadDays: number; due: string };

/** Unsent stages of a lot with their due dates, after the stale-stage skip. */
function pendingStages(lot: ExpiryLot): DueStage[] {
    const expiryDate = studioDateKey(lot.expiresAt);
    const createdDate = studioDateKey(lot.createdAt);
    const stages = lot.expiryWarningDays.map((leadDays) => ({ leadDays, due: shiftDateKey(expiryDate, -leadDays) }));

    // Of the stages already past at creation, only the nearest (smallest lead) counts.
    const stale = stages.filter((s) => s.due < createdDate);
    const nearestStale = stale.length > 0 ? Math.min(...stale.map((s) => s.leadDays)) : null;
    const kept = stages.filter((s) => s.due >= createdDate || s.leadDays === nearestStale);

    const sent = new Set(lot.sentLeadDays);
    return kept.filter((s) => !sent.has(s.leadDays));
}

function compareLots(a: ExpiryLot, b: ExpiryLot): number {
    return a.expiresAt.getTime() - b.expiresAt.getTime() || a.createdAt.getTime() - b.createdAt.getTime();
}

export function planExpiryWarnings(lots: ExpiryLot[], now: Date): MemberExpiryBatch[] {
    const today = studioDateKey(now);
    const tomorrow = shiftDateKey(today, 1);

    const byMember = new Map<string, ExpiryLot[]>();
    for (const lot of lots) {
        if (lot.classesRemaining <= 0 || lot.expiresAt < now) continue;
        const list = byMember.get(lot.memberId) ?? [];
        list.push(lot);
        byMember.set(lot.memberId, list);
    }

    const batches: MemberExpiryBatch[] = [];
    for (const [memberId, memberLots] of byMember) {
        const sorted = [...memberLots].sort(compareLots);
        const staged = sorted.map((lot) => ({ lot, stages: pendingStages(lot) }));

        const hasToday = staged.some(({ stages }) => stages.some((s) => s.due <= today));
        if (!hasToday) continue;

        const items: ExpiryWarningItem[] = [];
        const batchLots: ExpiryLot[] = [];
        for (const { lot, stages } of staged) {
            const picked = stages
                .filter((s) => s.due <= tomorrow)
                .sort((a, b) => b.leadDays - a.leadDays);
            if (picked.length === 0) continue;
            batchLots.push(lot);
            for (const s of picked) items.push({ packageId: lot.id, leadDays: s.leadDays });
        }
        batches.push({ memberId, items, lots: batchLots });
    }

    return batches.sort((a, b) => (a.memberId < b.memberId ? -1 : a.memberId > b.memberId ? 1 : 0));
}

// ---------------------------------------------------------------------------
// LINE message
// ---------------------------------------------------------------------------

const STUDIO_ORANGE = "#dc7a3d"; // --color-primary-600 in app/globals.css
const ALT_TEXT_MAX = 400; // LINE's altText limit
const BODY_TEXT = "Book a class before then so they don't go to waste. 🐯";

function classesPhrase(n: number): string {
    return n === 1 ? "1 class" : `${n} classes`;
}

type MessageLot = Pick<ExpiryLot, "classesRemaining" | "expiresAt">;

/** A LINE Flex message (assignable to LineMessage in lib/line/messaging.ts). */
export type ExpiryWarningMessage = {
    type: "flex";
    altText: string;
    contents: { type: "bubble"; [key: string]: unknown };
};

/**
 * One Flex card listing the member's expiring lots (in the order given, which
 * the planner sorts by expiry). Uses the real expiry date and the current
 * classesRemaining, never the stage's lead days.
 */
export function buildExpiryWarningMessage(lots: MessageLot[], bookUrl: string): ExpiryWarningMessage {
    const single = lots.length === 1;
    const headline = single
        ? `${classesPhrase(lots[0].classesRemaining)} ${lots[0].classesRemaining === 1 ? "expires" : "expire"} on ${formatDayMonth(lots[0].expiresAt)}`
        : "Your classes expire soon";
    const altText = single
        ? headline
        : `Classes expiring: ${lots.map((l) => `${l.classesRemaining} on ${formatDayMonth(l.expiresAt)}`).join(", ")}`;

    const rows = single
        ? []
        : lots.map((l) => ({
              type: "text",
              text: `${classesPhrase(l.classesRemaining)} · ${formatDayMonth(l.expiresAt)}`,
              size: "md",
              wrap: true,
          }));

    return {
        type: "flex",
        altText: altText.length > ALT_TEXT_MAX ? `${altText.slice(0, ALT_TEXT_MAX - 1)}…` : altText,
        contents: {
            type: "bubble",
            header: {
                type: "box",
                layout: "vertical",
                contents: [
                    { type: "text", text: "⏳ Classes expiring soon", weight: "bold", size: "sm", color: STUDIO_ORANGE },
                ],
            },
            body: {
                type: "box",
                layout: "vertical",
                spacing: "md",
                contents: [
                    { type: "text", text: headline, weight: "bold", size: "lg", wrap: true },
                    ...rows,
                    { type: "text", text: BODY_TEXT, size: "sm", color: "#666666", wrap: true },
                ],
            },
            footer: {
                type: "box",
                layout: "vertical",
                contents: [
                    {
                        type: "button",
                        style: "primary",
                        color: STUDIO_ORANGE,
                        action: { type: "uri", label: "Book a class", uri: bookUrl },
                    },
                ],
            },
        },
    };
}
