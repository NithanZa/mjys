import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { defaultExpiryWarningDays, parseExpiryWarningDays } from "./expiry-warnings";

describe("defaultExpiryWarningDays", () => {
    const cases: [number, number[]][] = [
        [1, []],
        [7, [2]],
        [30, [8]],
        [55, [14, 7]], // the 14-day boundary
        [60, [15, 7]],
        [120, [30, 7]],
    ];
    for (const [validity, expected] of cases) {
        test(`${validity} days → [${expected.join(", ")}]`, () => {
            assert.deepEqual(defaultExpiryWarningDays(validity), expected);
        });
    }

    test("the seed's PACKAGE_OFFERS literals match the formula", () => {
        // Copied from prisma/seed.ts (importing it would connect to the database).
        const seeded: [number, number[]][] = [
            [7, [2]], // pkg_walkin
            [30, [8]], // pkg_5
            [60, [15, 7]], // pkg_10
            [120, [30, 7]], // pkg_20
        ];
        for (const [validity, days] of seeded) {
            assert.deepEqual(defaultExpiryWarningDays(validity), days, `validityDays ${validity}`);
        }
    });
});

describe("parseExpiryWarningDays", () => {
    const rejected: [string, unknown][] = [
        ["zero", [0]],
        ["equal to validity", [60]],
        ["duplicates", [7, 7]],
        ["a fraction", [1.5]],
        ["a string", "7"],
        ["a string inside the array", ["7"]],
        ["not an array", null],
    ];
    for (const [name, input] of rejected) {
        test(`rejects ${name}`, () => {
            const result = parseExpiryWarningDays(input, 60);
            assert.equal(result.ok, false);
        });
    }

    test("sorts accepted days descending", () => {
        assert.deepEqual(parseExpiryWarningDays([7, 15], 60), { ok: true, value: [15, 7] });
    });

    test("accepts an empty list (no warnings)", () => {
        assert.deepEqual(parseExpiryWarningDays([], 60), { ok: true, value: [] });
    });

    test("the error names the validity limit", () => {
        const result = parseExpiryWarningDays([15, 7], 10);
        assert.equal(result.ok, false);
        if (!result.ok) assert.match(result.error, /10/);
    });
});
