import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEMBER_TIERS, getLevel, newlyReachedTiers, type MemberTier } from "@/lib/levels";
import { getUnseenUnlockedMilestones } from "@/lib/rewards";
import { classLevelsSchema, DEFAULT_STUDIO_SETTINGS, memberLevelsSchema, resolveStudioSettings } from "./schema";

function tiers(...at: number[]): MemberTier[] {
    return DEFAULT_MEMBER_TIERS.map((tier, i) => ({ ...tier, at: at[i] }));
}

describe("memberLevelsSchema", () => {
    test("accepts ascending counts from 0", () => {
        assert.equal(memberLevelsSchema.safeParse(tiers(0, 5, 10, 15)).success, true);
    });

    test("accepts added and removed levels", () => {
        const [cat] = tiers(0, 5, 10, 15);
        assert.equal(memberLevelsSchema.safeParse([cat]).success, true);
        assert.equal(
            memberLevelsSchema.safeParse([cat, { code: "level-1a", label: "Lion", at: 3 }]).success,
            true,
        );
    });

    for (const [name, value] of [
        ["not starting at 0", tiers(1, 5, 10, 15)],
        ["equal counts", tiers(0, 5, 5, 15)],
        ["descending counts", tiers(0, 20, 10, 30)],
        ["fractions", tiers(0, 5.5, 10, 15)],
        ["an empty list", []],
        ["repeated ids", tiers(0, 5, 10, 15).map((t) => ({ ...t, code: "cat" }))],
        ["a blank name", tiers(0, 5, 10, 15).map((t) => ({ ...t, label: "  " }))],
    ] as const) {
        test(`rejects ${name}`, () => {
            assert.equal(memberLevelsSchema.safeParse(value).success, false);
        });
    }
});

describe("classLevelsSchema", () => {
    for (const [name, value, ok] of [
        ["an added level", [{ code: "A", label: "All" }, { code: "ADV", label: "Advanced" }], true],
        ["a repeated code", [{ code: "A", label: "All" }, { code: "A", label: "Again" }], false],
        ["a lowercase code", [{ code: "a", label: "All" }], false],
        ["an empty list", [], false],
    ] as const) {
        test(`${ok ? "accepts" : "rejects"} ${name}`, () => {
            assert.equal(classLevelsSchema.safeParse(value).success, ok);
        });
    }
});

describe("resolveStudioSettings", () => {
    test("reads class levels saved in the first format", () => {
        const { classLevels } = resolveStudioSettings({
            memberLevels: null,
            classLevels: { A: "All", B: "Gentle", I: "Mid" },
            navIcons: null,
        });
        assert.deepEqual(classLevels, [
            { code: "A", label: "All" },
            { code: "B", label: "Gentle" },
            { code: "I", label: "Mid" },
        ]);
    });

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

    test("removed and starting levels have no milestone; added ones have none either", () => {
        const [, tiger, leopard] = edited;
        const added = { code: "level-1", label: "Lion", at: 7 };
        const unseen = getUnseenUnlockedMilestones(50, ["first_step", "steady"], [
            { ...tiger, at: 0 },
            added,
            leopard,
        ]);
        assert.deepEqual(unseen.map((m) => m.code), ["leopard"]);
    });

    test("a single level has no next level and isn't marked as the top", () => {
        const info = getLevel(40, [edited[0]]);
        assert.deepEqual([info.next, info.isTop, info.progress, info.tone], [null, false, 1, "base"]);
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
