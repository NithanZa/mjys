// Package expiry warnings over LINE. Once a day (10:00 studio time) each member
// with a warning stage due gets one Flex card listing their expiring lots. What
// is due is decided by planExpiryWarnings (lib/reminders/package-expiry-plan.ts);
// this file loads the lots, claims, pushes and records the outcome.

import { prisma } from "@/lib/db";
import { usableLotsWhere } from "@/lib/packages/balance";
import { miniAppUrl, pushMessage, retryKeyFor } from "@/lib/line/messaging";
import { buildExpiryWarningMessage, planExpiryWarnings, type ExpiryLot } from "@/lib/reminders/package-expiry-plan";

export type ExpiryWarningRunSummary = {
    members: number;
    items: number;
    sent: number;
    failed: number;
    retryLater: number;
    skipped: number;
};

export async function sendDuePackageExpiryWarnings(now = new Date()): Promise<ExpiryWarningRunSummary> {
    // No upper date bound: lead days have no cap, and the set of usable lots is small.
    const candidates = await prisma.package.findMany({
        where: { ...usableLotsWhere(now), NOT: { expiryWarningDays: { isEmpty: true } } },
        select: {
            id: true,
            memberId: true,
            classesRemaining: true,
            expiresAt: true,
            createdAt: true,
            expiryWarningDays: true,
            expiryWarnings: { select: { leadDays: true } },
            member: { select: { lineUserId: true } },
        },
    });

    const lineUserIds = new Map(candidates.map((c) => [c.memberId, c.member.lineUserId]));
    const lots: ExpiryLot[] = candidates.map((c) => ({
        id: c.id,
        memberId: c.memberId,
        classesRemaining: c.classesRemaining,
        expiresAt: c.expiresAt,
        createdAt: c.createdAt,
        expiryWarningDays: c.expiryWarningDays,
        sentLeadDays: c.expiryWarnings.map((w) => w.leadDays),
    }));

    const batches = planExpiryWarnings(lots, now);
    const summary: ExpiryWarningRunSummary = {
        members: batches.length,
        items: batches.reduce((n, b) => n + b.items.length, 0),
        sent: 0,
        failed: 0,
        retryLater: 0,
        skipped: 0,
    };
    if (batches.length === 0) return summary;

    const bookUrl = miniAppUrl("/book");

    for (const batch of batches) {
        // Claim every (lot, stage) in one statement, so it's all or nothing.
        // An overlapping run that got there first makes this hit the unique key.
        let claimedIds: string[];
        try {
            const claimed = await prisma.packageExpiryWarning.createManyAndReturn({
                data: batch.items.map((i) => ({ packageId: i.packageId, leadDays: i.leadDays, sentAt: now })),
                select: { id: true },
            });
            claimedIds = claimed.map((c) => c.id);
        } catch (error) {
            if ((error as { code?: unknown } | null)?.code === "P2002") {
                summary.skipped++;
                continue;
            }
            throw error;
        }

        // No date in the seed: retrying the same item set within LINE's 24h
        // window (QStash retry or next-day catch-up) can't deliver twice.
        const itemKeys = batch.items
            .map((i) => `${i.packageId}/${i.leadDays}`)
            .sort()
            .join(",");
        const result = await pushMessage(
            lineUserIds.get(batch.memberId)!,
            [buildExpiryWarningMessage(batch.lots, bookUrl)],
            retryKeyFor(`package-expiry:${batch.memberId}:${itemKeys}`),
        );

        if (result.ok) {
            summary.sent++;
        } else if (result.retryable) {
            // Un-claim; the next run catches up through "due today or earlier".
            summary.retryLater++;
            await prisma.packageExpiryWarning.deleteMany({ where: { id: { in: claimedIds } } });
        } else {
            // Not a friend of the OA, blocked, quota used up, etc. Recorded, not retried.
            summary.failed++;
            await prisma.packageExpiryWarning.updateMany({
                where: { id: { in: claimedIds } },
                data: { error: result.error },
            });
            console.warn(`[package-expiry] push failed for member ${batch.memberId}: ${result.error}`);
        }
    }

    return summary;
}
