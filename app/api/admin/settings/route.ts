import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { verifyAdmin } from "@/lib/admin-auth";
import { CACHE_TAGS, expireCacheTags } from "@/lib/cache/tags";
import { prisma } from "@/lib/db";
import { classLevelLabel, isClassLevel } from "@/lib/intensity";
import {
    classLevelsSchema,
    memberLevelsSchema,
    NAV_KEYS,
    resolveStudioSettings,
    storedNavIconsSchema,
} from "@/lib/settings/schema";
import { getStudioSettings, STUDIO_SETTINGS_ID } from "@/lib/settings/server";
import { BANNER_BUCKET, extractBannerPath, getBannerPublicUrl } from "@/lib/storage";
import { supabase } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const updateSchema = z.union([
    z.strictObject({ memberLevels: memberLevelsSchema }),
    // `moveTo` maps each removed level's code to the level its classes get instead.
    z.strictObject({
        classLevels: classLevelsSchema,
        moveTo: z.record(z.string(), z.string()).optional(),
    }),
    // A null url goes back to the built-in image.
    z.strictObject({
        navIcon: z.strictObject({ key: z.enum(NAV_KEYS), url: z.string().nullable() }),
    }),
]);

/** A problem the admin can fix; its message is shown to them. */
class SettingsError extends Error {}

/** GET /api/admin/settings: current settings, uncached. */
export async function GET(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    try {
        return NextResponse.json({ settings: await getStudioSettings() });
    } catch (error) {
        console.error("[api-admin-settings-get] Error loading settings:", error);
        return NextResponse.json({ error: "Failed to load settings" }, { status: 500 });
    }
}

/**
 * PATCH /api/admin/settings
 * Updates one section: memberLevels, classLevels or a single navIcon.
 * Removing a class level moves its classes to the level named in `moveTo`.
 */
export async function PATCH(request: NextRequest) {
    const authError = await verifyAdmin(request);
    if (authError) return authError;

    const body = await request.json().catch(() => null);
    const parsed = updateSchema.safeParse(body);
    if (!parsed.success) {
        return NextResponse.json({ error: validationMessage(body) }, { status: 400 });
    }
    const input = parsed.data;

    if ("navIcon" in input && input.navIcon.url && !input.navIcon.url.startsWith(getBannerPublicUrl(""))) {
        return NextResponse.json({ error: "Upload the image first." }, { status: 400 });
    }

    try {
        const { row, replacedUrl } = await prisma.$transaction(async (tx) => {
            const where = { id: STUDIO_SETTINGS_ID };
            await tx.studioSettings.upsert({ where, update: {}, create: where });
            // Lock the row so two saves can't work from the same old values.
            await tx.$queryRaw`SELECT id FROM "StudioSettings" WHERE id = ${STUDIO_SETTINGS_ID} FOR UPDATE`;
            const current = await tx.studioSettings.findUniqueOrThrow({ where });

            if ("navIcon" in input) {
                const { key, url } = input.navIcon;
                const navIcons = { ...storedNavIconsSchema.safeParse(current.navIcons).data };
                const previous = navIcons[key];
                if (url) navIcons[key] = url;
                else delete navIcons[key];
                const row = await tx.studioSettings.update({ where, data: { navIcons } });
                return { row, replacedUrl: previous !== url ? previous : undefined };
            }

            if ("classLevels" in input) {
                const { classLevels, moveTo } = input;
                const saved = resolveStudioSettings(current).classLevels;
                for (const { code } of saved.filter((level) => !isClassLevel(level.code, classLevels))) {
                    const target = moveTo?.[code];
                    if (isClassLevel(target, classLevels)) {
                        await tx.classOccurrence.updateMany({
                            where: { intensity: code },
                            data: { intensity: target },
                        });
                    } else if ((await tx.classOccurrence.count({ where: { intensity: code } })) > 0) {
                        throw new SettingsError(
                            `Choose which level the ${classLevelLabel(code, saved)} classes should move to.`,
                        );
                    }
                }
                const row = await tx.studioSettings.update({ where, data: { classLevels } });
                return { row, replacedUrl: undefined };
            }

            const row = await tx.studioSettings.update({
                where,
                data: { memberLevels: input.memberLevels },
            });
            return { row, replacedUrl: undefined };
        });

        if (replacedUrl) {
            const { error } = await supabase.storage
                .from(BANNER_BUCKET)
                .remove([extractBannerPath(replacedUrl)]);
            if (error) console.error("[api-admin-settings-patch] Failed to delete old image:", error);
        }

        expireCacheTags(CACHE_TAGS.studioSettings);
        if ("classLevels" in input) expireCacheTags(CACHE_TAGS.classes);
        return NextResponse.json({ settings: resolveStudioSettings(row) });
    } catch (error) {
        if (error instanceof SettingsError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        console.error("[api-admin-settings-patch] Error saving settings:", error);
        return NextResponse.json({ error: "Failed to save settings" }, { status: 500 });
    }
}

/** The union hides which rule failed, so re-check the section that was sent. */
function validationMessage(body: unknown): string {
    const sent = (body ?? {}) as Record<string, unknown>;
    const section = sent.memberLevels
        ? memberLevelsSchema.safeParse(sent.memberLevels)
        : sent.classLevels
          ? classLevelsSchema.safeParse(sent.classLevels)
          : null;
    return section?.error?.issues[0]?.message ?? "Invalid settings";
}
