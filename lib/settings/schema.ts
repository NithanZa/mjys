// Studio settings: shape, validation and defaults. Safe on client and server.
import { z } from "zod";
import { DEFAULT_INTENSITY_LABELS, type IntensityLabels } from "@/lib/intensity";
import { DEFAULT_MEMBER_TIERS, TIER_CODES, type MemberTier } from "@/lib/levels";

export const NAV_KEYS = ["home", "book", "promotion", "about", "profile"] as const;
export type NavKey = (typeof NAV_KEYS)[number];
export type NavIcons = Record<NavKey, string>;

export const NAV_LABELS: Record<NavKey, string> = {
    home: "Home",
    book: "Book Classes",
    promotion: "Promotion",
    about: "About Mitr",
    profile: "Profile",
};

export const DEFAULT_NAV_ICONS: NavIcons = {
    home: "/tigers/nav-home.jpg",
    book: "/tigers/nav-book.jpg",
    promotion: "/tigers/LINE_ALBUM_tiger_260719_12.jpg",
    about: "/tigers/LINE_ALBUM_tiger_260719_13.jpg",
    profile: "/tigers/LINE_ALBUM_tiger_260719_14.jpg",
};

export interface StudioSettings {
    memberLevels: MemberTier[];
    classLevels: IntensityLabels;
    navIcons: NavIcons;
}

export const DEFAULT_STUDIO_SETTINGS: StudioSettings = {
    memberLevels: DEFAULT_MEMBER_TIERS,
    classLevels: DEFAULT_INTENSITY_LABELS,
    navIcons: DEFAULT_NAV_ICONS,
};

const label = z.string().trim().min(1, "Every level needs a name.").max(30, "Names can be up to 30 characters.");

export const memberLevelsSchema = z
    .array(
        z.object({
            code: z.enum(TIER_CODES),
            label,
            at: z
                .number({ error: "Class counts must be whole numbers." })
                .int("Class counts must be whole numbers.")
                .min(0, "Class counts can't be negative.")
                .max(10000, "Class counts can be up to 10,000."),
        }),
    )
    .refine(
        (tiers) =>
            tiers.length === TIER_CODES.length && tiers.every((tier, i) => tier.code === TIER_CODES[i]),
        "All four member levels are required, in order.",
    )
    .refine((tiers) => tiers[0]?.at === 0, "The first level must start at 0 classes.")
    .refine(
        (tiers) => tiers.every((tier, i) => i === 0 || tier.at > tiers[i - 1].at),
        "Each level must need more classes than the one before it.",
    );

export const classLevelsSchema = z.object({ A: label, B: label, I: label });

export const storedNavIconsSchema = z.partialRecord(z.enum(NAV_KEYS), z.string().min(1));
export type StoredNavIcons = z.infer<typeof storedNavIconsSchema>;

/** Fills in defaults for anything unset or unreadable in the stored row. */
export function resolveStudioSettings(
    row: { memberLevels: unknown; classLevels: unknown; navIcons: unknown } | null,
): StudioSettings {
    return {
        memberLevels: memberLevelsSchema.safeParse(row?.memberLevels).data ?? DEFAULT_MEMBER_TIERS,
        classLevels: classLevelsSchema.safeParse(row?.classLevels).data ?? DEFAULT_INTENSITY_LABELS,
        navIcons: {
            ...DEFAULT_NAV_ICONS,
            ...storedNavIconsSchema.safeParse(row?.navIcons).data,
        },
    };
}
