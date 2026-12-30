import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEMBER_TIERS, getLevel, newlyReachedTiers, type MemberTier } from "@/lib/levels";
import { getUnseenUnlockedMilestones } from "@/lib/rewards";
import { DEFAULT_STUDIO_SETTINGS, memberLevelsSchema, resolveStudioSettings } from "./schema";

function tiers(...at: number[]): MemberTier[] {
    return DEFAULT_MEMBER_TIERS.map((tier, i) => ({ ...tier, at: at[i] }));
}

describe("memberLevelsSchema", () => {
    test("accepts ascending counts from 0", () => {
        assert.equal(memberLevelsSchema.safeParse(tiers(0, 5, 10, 15)).success, true);
    });

    for (const [name, value] of [
        ["not starting at 0", tiers(1, 5, 10, 15)],
        ["equal counts", tiers(0, 5, 5, 15)],
        ["descending counts", tiers(0, 20, 10, 30)],
        ["fractions", tiers(0, 5.5, 10, 15)],
        ["a missing level", tiers(0, 5, 10, 15).slice(0, 3)],
        ["an empty list", []],
        ["reordered levels", tiers(0, 5, 10, 15).map((t, i, all) => ({ ...t, code: all[3 - i].code }))],
        ["a blank name", tiers(0, 5, 10, 15).map((t) => ({ ...t, label: "  " }))],
    ] as const) {
        test(`rejects ${name}`, () => {
            assert.equal(memberLevelsSchema.safeParse(value).success, false);
        });
    }
});

describe("resolveStudioSettings", () => {
    test("uses defaults without a row or with unreadable values", () => {
        assert.deepEqual(resolveStudioSettings(null), DEFAULT_STUDIO_SETTINGS);
        assert.deepEqual(
            resolveStudioSettings({ memberLevels: "x", classLevels: { A: "" }, navIcons: 3 }),
            DEFAULT_STUDIO_SETTINGS,
        );
    });

    test("keeps default icons for keys that aren't set", () => {
        const { navIcons } = resolveStudioSettings({
            memberLevels: null,
            classLevels: null,
            navIcons: { home: "https://x/y.jpg" },
        });
        assert.deepEqual(navIcons, { ...DEFAULT_STUDIO_SETTINGS.navIcons, home: "https://x/y.jpg" });
    });
});

describe("levels with edited class counts", () => {
    const edited = tiers(0, 5, 10, 15);

    test("getLevel follows the counts at each boundary", () => {
        const codes = [0, 4, 5, 9, 10, 14, 15, 99].map((n) => getLevel(n, edited).code);
        assert.deepEqual(codes, [
            "cat", "cat", "tiger", "tiger", "leopard", "leopard", "century", "century",
        ]);
        const info = getLevel(6, edited);
        assert.equal(info.remaining, 4);
        assert.equal(info.progress, 0.2);
    });

    test("newlyReachedTiers reports only the tier just reached", () => {
        assert.deepEqual(newlyReachedTiers(4, 5, edited).map((t) => t.code), ["tiger"]);
        assert.deepEqual(newlyReachedTiers(5, 6, edited), []);
        assert.deepEqual(newlyReachedTiers(0, 1, edited), []);
    });

    test("level milestones unlock at the edited count and use a changed name", () => {
        const renamed = edited.map((t) => (t.code === "tiger" ? { ...t, label: "Lion" } : t));
        const unseen = getUnseenUnlockedMilestones(5, ["first_step", "steady"], renamed);
        assert.deepEqual(unseen.map((m) => [m.code, m.name]), [["tiger", "Lion"]]);
    });
});
