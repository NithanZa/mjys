import { unstable_cache } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache/tags";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { resolveStudioSettings, type StudioSettings } from "@/lib/settings/schema";

export const STUDIO_SETTINGS_ID = "singleton";

function findRow(db: Prisma.TransactionClient) {
    return db.studioSettings.findUnique({ where: { id: STUDIO_SETTINGS_ID } });
}

export async function getStudioSettings(
    db: Prisma.TransactionClient = prisma,
): Promise<StudioSettings> {
    return resolveStudioSettings(await findRow(db));
}

const getCachedRow = unstable_cache(() => findRow(prisma), ["studio-settings-row"], {
    revalidate: 3 * 60,
    tags: [CACHE_TAGS.studioSettings],
});

/**
 * Caches the stored row, not the resolved settings: the cache outlives a deploy,
 * so new code must be able to read what old code cached.
 */
export async function getCachedStudioSettings(): Promise<StudioSettings> {
    return resolveStudioSettings(await getCachedRow());
}
