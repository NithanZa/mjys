import { unstable_cache } from "next/cache";
import { CACHE_TAGS } from "@/lib/cache/tags";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/db";
import { resolveStudioSettings, type StudioSettings } from "@/lib/settings/schema";

export const STUDIO_SETTINGS_ID = "singleton";

export async function getStudioSettings(
    db: Prisma.TransactionClient = prisma,
): Promise<StudioSettings> {
    const row = await db.studioSettings.findUnique({ where: { id: STUDIO_SETTINGS_ID } });
    return resolveStudioSettings(row);
}

export const getCachedStudioSettings = unstable_cache(() => getStudioSettings(), ["studio-settings"], {
    revalidate: 3 * 60,
    tags: [CACHE_TAGS.studioSettings],
});
