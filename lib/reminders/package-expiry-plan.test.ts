import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { fromZonedTime } from "date-fns-tz";
import { STUDIO_TZ } from "@/lib/dates";
import {
    buildExpiryWarningMessage,
    planExpiryWarnings,
    shiftDateKey,
    type ExpiryLot,
    type ExpiryWarningItem,
} from "./package-expiry-plan";

/** A studio-local time as a UTC Date. */
const at = (date: string, time = "12:00") => fromZonedTime(`${date}T${time}:00`, STUDIO_TZ);
/** A run at 10:00 studio time on `date`. */
const runOn = (date: string) => at(date, "10:00");
const NOW = runOn("2026-12-01");

function lot(id: string, expires: string, days: number[], extra: Partial<ExpiryLot> = {}): ExpiryLot {
    return {
        id,
        memberId: "m1",
        classesRemaining: 3,
        expiresAt: at(expires),
        createdAt: at("2026-10-01"),
        expiryWarningDays: days,
        sentLeadDays: [],
        ...extra,
    };
}

/** Items of the single batch for `memberId`, or null when there is none. */
function itemsFor(lots: ExpiryLot[], now: Date, memberId = "m1"): ExpiryWarningItem[] | null {
    return planExpiryWarnings(lots, now).find((b) => b.memberId === memberId)?.items ?? null;
}

describe("planExpiryWarnings", () => {
    test("E1: each stage sends on its own due day", () => {
        const a = lot("A", "2026-12-16", [15, 7]);
        assert.deepEqual(itemsFor([a], NOW), [{ packageId: "A", leadDays: 15 }]);
        assert.equal(itemsFor([{ ...a, sentLeadDays: [15] }], runOn("2026-12-08")), null);
        assert.deepEqual(itemsFor([{ ...a, sentLeadDays: [15] }], runOn("2026-12-09")), [
            { packageId: "A", leadDays: 7 },
        ]);
    });

    test("E2: two lots due the same day go in one batch, sorted by expiry", () => {
        const a = lot("A", "2026-12-09", [8]);
        const b = lot("B", "2026-12-16", [15, 7]);
        const batches = planExpiryWarnings([b, a], NOW);
        assert.equal(batches.length, 1);
        assert.deepEqual(batches[0].items, [
            { packageId: "A", leadDays: 8 },
            { packageId: "B", leadDays: 15 },
        ]);
        assert.deepEqual(batches[0].lots.map((l) => l.id), ["A", "B"]);
    });

    test("E3: a stage due tomorrow is pulled into today's push", () => {
        const a = lot("A", "2026-12-09", [8]); // due 1 Dec
        const b = lot("B", "2026-12-10", [8]); // due 2 Dec
        assert.deepEqual(itemsFor([a, b], NOW), [
            { packageId: "A", leadDays: 8 },
            { packageId: "B", leadDays: 8 },
        ]);
        const sent = [
            { ...a, sentLeadDays: [8] },
            { ...b, sentLeadDays: [8] },
        ];
        assert.equal(itemsFor(sent, runOn("2026-12-02")), null);
    });

    test("E4: the look-ahead does not chain to the day after tomorrow", () => {
        const a = lot("A", "2026-12-09", [8]); // due 1 Dec
        const b = lot("B", "2026-12-10", [8]); // due 2 Dec
        const c = lot("C", "2026-12-11", [8]); // due 3 Dec
        const dec1 = itemsFor([a, b, c], NOW);
        assert.deepEqual(dec1, [
            { packageId: "A", leadDays: 8 },
            { packageId: "B", leadDays: 8 },
        ]);
        assert.ok(!dec1!.some((i) => i.packageId === "C"));

        const afterDec1 = [
            { ...a, sentLeadDays: [8] },
            { ...b, sentLeadDays: [8] },
            c,
        ];
        assert.deepEqual(planExpiryWarnings(afterDec1, runOn("2026-12-02")), []);
        assert.deepEqual(itemsFor(afterDec1, runOn("2026-12-03")), [{ packageId: "C", leadDays: 8 }]);
    });

    test("E5: no batch for a member who only has stages due tomorrow", () => {
        const b = lot("B", "2026-12-10", [8]); // due 2 Dec
        const c = lot("C", "2026-12-11", [8]); // due 3 Dec
        assert.deepEqual(planExpiryWarnings([b], NOW), []);
        assert.deepEqual(itemsFor([b, c], runOn("2026-12-02")), [
            { packageId: "B", leadDays: 8 },
            { packageId: "C", leadDays: 8 },
        ]);
    });

    test("E6: missed stages are caught up together and the lot is listed once", () => {
        const a = lot("A", "2026-12-09", [15, 7]); // due 24 Nov and 2 Dec
        const batches = planExpiryWarnings([a], runOn("2026-12-02"));
        assert.equal(batches.length, 1);
        assert.deepEqual(batches[0].items, [
            { packageId: "A", leadDays: 15 },
            { packageId: "A", leadDays: 7 },
        ]);
        assert.deepEqual(batches[0].lots.map((l) => l.id), ["A"]);
    });

    test("E7: of the stages past at creation, only the nearest is kept", () => {
        const a = lot("A", "2026-12-20", [30, 15, 7], { createdAt: at("2026-12-10", "09:00") });
        assert.deepEqual(itemsFor([a], runOn("2026-12-10")), [{ packageId: "A", leadDays: 15 }]);
        const sent15 = { ...a, sentLeadDays: [15] };
        assert.equal(itemsFor([sent15], runOn("2026-12-11")), null);
        assert.equal(itemsFor([sent15], runOn("2026-12-12")), null);
        assert.deepEqual(itemsFor([sent15], runOn("2026-12-13")), [{ packageId: "A", leadDays: 7 }]);
    });

    test("E8: a used-up lot gets no warning", () => {
        const a = lot("A", "2026-12-09", [8], { classesRemaining: 0 });
        assert.deepEqual(planExpiryWarnings([a], NOW), []);
    });

    test("E9: a lot that expired earlier today gets no warning", () => {
        const a = lot("A", "2026-12-01", [8], { expiresAt: at("2026-12-01", "09:00") });
        assert.deepEqual(planExpiryWarnings([a], NOW), []);
    });

    test("E10: a stage with a failed row counts as sent", () => {
        const a = lot("A", "2026-12-09", [8], { sentLeadDays: [8] });
        assert.deepEqual(planExpiryWarnings([a], NOW), []);
    });

    test("E11: a launch-floor row is never sent, even though it is overdue", () => {
        // Migration on 1 Dec inserted A/15 (due 24 Nov) as 'skipped: before launch'.
        const a = lot("A", "2026-12-09", [15, 7], { sentLeadDays: [15] });
        assert.deepEqual(planExpiryWarnings([a], NOW), []);
        assert.deepEqual(itemsFor([a], runOn("2026-12-02")), [{ packageId: "A", leadDays: 7 }]);
    });

    test("E12: a stage due on launch day sends that day, with the look-ahead", () => {
        const a = lot("A", "2026-12-09", [8]); // due 1 Dec, no floor row
        const b = lot("B", "2026-12-10", [8]); // due 2 Dec
        assert.deepEqual(itemsFor([a, b], NOW), [
            { packageId: "A", leadDays: 8 },
            { packageId: "B", leadDays: 8 },
        ]);
    });

    test("expiry date uses the studio calendar day, not UTC", () => {
        // 2026-12-10T01:00+07:00 is 2026-12-09T18:00Z: expiry date 10 Dec, so stage 7 is due 3 Dec.
        const a = lot("A", "2026-12-10", [7], { expiresAt: new Date("2026-12-09T18:00:00Z") });
        assert.deepEqual(planExpiryWarnings([a], runOn("2026-12-02")), []);
        assert.deepEqual(itemsFor([a], runOn("2026-12-03")), [{ packageId: "A", leadDays: 7 }]);
    });

    test("two members due the same day get two batches, sorted by member", () => {
        const a = lot("A", "2026-12-09", [8], { memberId: "m2" });
        const b = lot("B", "2026-12-09", [8], { memberId: "m1" });
        const batches = planExpiryWarnings([a, b], NOW);
        assert.deepEqual(
            batches.map((x) => [x.memberId, x.items]),
            [
                ["m1", [{ packageId: "B", leadDays: 8 }]],
                ["m2", [{ packageId: "A", leadDays: 8 }]],
            ],
        );
    });

    test("shiftDateKey crosses month and year ends", () => {
        assert.equal(shiftDateKey("2026-12-31", 1), "2027-01-01");
        assert.equal(shiftDateKey("2026-03-01", -1), "2026-02-28");
    });
});

describe("buildExpiryWarningMessage", () => {
    const BOOK_URL = "https://miniapp.line.me/test-liff/book";
    const body = (m: ReturnType<typeof buildExpiryWarningMessage>) =>
        (m.contents.body as { contents: { text: string }[] }).contents.map((c) => c.text);

    test("single lot with 1 class", () => {
        const m = buildExpiryWarningMessage([{ classesRemaining: 1, expiresAt: at("2026-12-09") }], BOOK_URL);
        assert.equal(m.altText, "1 class expires on 9 Dec");
        assert.equal(body(m)[0], "1 class expires on 9 Dec");
    });

    test("single lot with 3 classes", () => {
        const m = buildExpiryWarningMessage([{ classesRemaining: 3, expiresAt: at("2026-12-09") }], BOOK_URL);
        assert.equal(m.altText, "3 classes expire on 9 Dec");
        assert.deepEqual(body(m), [
            "3 classes expire on 9 Dec",
            "Book a class before then so they don't go to waste. 🐯",
        ]);
    });

    test("several lots are listed in the order given", () => {
        const m = buildExpiryWarningMessage(
            [
                { classesRemaining: 3, expiresAt: at("2026-12-09") },
                { classesRemaining: 10, expiresAt: at("2026-12-16") },
            ],
            BOOK_URL,
        );
        assert.deepEqual(body(m).slice(0, 3), ["Your classes expire soon", "3 classes · 9 Dec", "10 classes · 16 Dec"]);
        assert.equal(m.altText, "Classes expiring: 3 on 9 Dec, 10 on 16 Dec");
    });

    test("the button opens the given booking URL", () => {
        const m = buildExpiryWarningMessage([{ classesRemaining: 3, expiresAt: at("2026-12-09") }], BOOK_URL);
        const footer = m.contents.footer as { contents: { action: { type: string; uri: string; label: string } }[] };
        assert.deepEqual(footer.contents[0].action, { type: "uri", label: "Book a class", uri: BOOK_URL });
    });

    test("altText stays within LINE's 400 characters for 30 lots", () => {
        const lots = Array.from({ length: 30 }, (_, i) => ({
            classesRemaining: 10 + i,
            expiresAt: at(shiftDateKey("2026-12-01", i)),
        }));
        const m = buildExpiryWarningMessage(lots, BOOK_URL);
        assert.ok(m.altText.length <= 400, `altText is ${m.altText.length} characters`);
    });
});
