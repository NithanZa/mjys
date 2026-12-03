import { describe, test } from "node:test";
import assert from "node:assert/strict";
import {
    ACTIVE_ATTENDANCE_STATUSES,
    isVisibleToOthers,
    shapeAttendeesResponse,
    toAttendeesPreview,
    toPublicName,
    type AttendeeRow,
} from "./shape";

const NOTICED = new Date("2026-12-01T00:00:00Z");
/** Picture URLs don't contain the member ID, so ID leaks are detectable. */
const pic = (id: string) => `https://profile.line-scdn.net/pic-${id.slice(-1)}`;

function row(memberId: string, displayName: string, overrides: Partial<AttendeeRow> = {}): AttendeeRow {
    return {
        memberId,
        displayName,
        pictureUrl: pic(memberId),
        showInAttendeeList: true,
        attendeeListNoticeAt: NOTICED,
        ...overrides,
    };
}

const A = row("member_a", "Anong Visible");
const B = row("member_b", "Bua Optedout", { showInAttendeeList: false });
const C = row("member_c", "Chai Nonotice", { attendeeListNoticeAt: null });
const V = row("member_v", "Vee Viewer");

const viewerOf = (r: AttendeeRow) => ({
    memberId: r.memberId,
    showInAttendeeList: r.showInAttendeeList,
    attendeeListNoticeAt: r.attendeeListNoticeAt,
});

function assertNoTrace(json: string, rows: AttendeeRow[]) {
    for (const r of rows) {
        for (const part of r.displayName.split(" ")) {
            assert.ok(!json.includes(part), `leaked name part ${part}`);
        }
        assert.ok(!json.includes(r.memberId), `leaked ${r.memberId}`);
        if (r.pictureUrl) assert.ok(!json.includes(r.pictureUrl), `leaked picture of ${r.memberId}`);
    }
}

describe("toPublicName", () => {
    test("keeps only the first name", () => {
        assert.equal(toPublicName("Mint Saetang"), "Mint");
        assert.equal(toPublicName("  Ploy  "), "Ploy");
        assert.equal(toPublicName("🌸 Mint"), "Mint");
        assert.equal(toPublicName("นิธาน ซา"), "นิธาน");
    });

    test("falls back when no word has a letter", () => {
        assert.equal(toPublicName("🌸🌸"), "Member");
        assert.equal(toPublicName("   "), "Member");
    });

    test("cuts long names to 20 characters", () => {
        assert.equal(toPublicName("a".repeat(40)), "a".repeat(20));
    });
});

describe("isVisibleToOthers", () => {
    test("needs both the setting and the notice", () => {
        assert.equal(isVisibleToOthers({ showInAttendeeList: true, attendeeListNoticeAt: NOTICED }), true);
        assert.equal(isVisibleToOthers({ showInAttendeeList: true, attendeeListNoticeAt: null }), false);
        assert.equal(isVisibleToOthers({ showInAttendeeList: false, attendeeListNoticeAt: NOTICED }), false);
        assert.equal(isVisibleToOthers({ showInAttendeeList: false, attendeeListNoticeAt: null }), false);
    });
});

describe("shapeAttendeesResponse", () => {
    test("guests get only the count", () => {
        const res = shapeAttendeesResponse({ viewer: null, capacity: 12, count: 4, rows: [A, B, C, V] });
        assert.deepEqual(Object.keys(res).sort(), ["audience", "capacity", "count"]);
        assert.deepEqual(res, { audience: "guest", count: 4, capacity: 12 });
        assertNoTrace(JSON.stringify(res), [A, B, C, V]);
    });

    test("members see visible attendees and the viewer; hidden members are only counted", () => {
        const res = shapeAttendeesResponse({ viewer: viewerOf(V), capacity: 12, rows: [A, B, C, V] });
        assert.equal(res.audience, "member");
        if (res.audience !== "member") return;
        assert.equal(res.count, 4);
        assert.deepEqual(
            res.attendees.map((a) => [a.name, a.isYou]),
            [
                ["Vee", true],
                ["Anong", false],
            ],
        );
        assert.equal(res.othersCount, 2);
        assert.deepEqual(res.viewer, { booked: true, hiddenFromOthers: false });
        for (const a of res.attendees) {
            assert.deepEqual(Object.keys(a).sort(), ["isYou", "name", "pictureUrl"]);
        }
        const json = JSON.stringify(res);
        assertNoTrace(json, [B, C]);
        for (const r of [A, V]) assert.ok(!json.includes(r.memberId));
    });

    test("a hidden viewer still sees themselves, and others stay hidden", () => {
        const hiddenV = { ...V, showInAttendeeList: false };
        const res = shapeAttendeesResponse({ viewer: viewerOf(hiddenV), capacity: 12, rows: [A, B, C, hiddenV] });
        if (res.audience !== "member") return assert.fail("expected member shape");
        assert.deepEqual(res.attendees[0], { name: "Vee", pictureUrl: pic("member_v"), isYou: true });
        assert.equal(res.viewer.hiddenFromOthers, true);
        assert.equal(res.attendees.length, 2);
        assertNoTrace(JSON.stringify(res), [B, C]);
    });

    test("a viewer who isn't booked is not listed", () => {
        const res = shapeAttendeesResponse({ viewer: viewerOf(V), capacity: 12, rows: [A, B] });
        if (res.audience !== "member") return assert.fail("expected member shape");
        assert.equal(res.count, 2);
        assert.equal(res.othersCount, 1);
        assert.deepEqual(res.viewer, { booked: false, hiddenFromOthers: false });
    });

    test("duplicate bookings for one member count once", () => {
        const res = shapeAttendeesResponse({ viewer: viewerOf(V), capacity: 12, rows: [A, A, B, V] });
        if (res.audience !== "member") return assert.fail("expected member shape");
        assert.equal(res.count, 3);
        assert.equal(res.attendees.length, 2);
        assert.equal(res.othersCount, 1);
    });

    test("a stored picture off the LINE CDN comes out as null", () => {
        const evil = row("member_e", "Evil Host", { pictureUrl: "https://evil.com/x" });
        const res = shapeAttendeesResponse({ viewer: viewerOf(V), capacity: 12, rows: [evil] });
        if (res.audience !== "member") return assert.fail("expected member shape");
        assert.equal(res.attendees[0].pictureUrl, null);
    });

    test("active statuses are BOOKED and CHECKED_IN", () => {
        assert.deepEqual([...ACTIVE_ATTENDANCE_STATUSES], ["BOOKED", "CHECKED_IN"]);
    });
});

describe("toAttendeesPreview", () => {
    test("guests get no preview", () => {
        const res = shapeAttendeesResponse({ viewer: null, capacity: 15, count: 4 });
        assert.equal(toAttendeesPreview(res), null);
    });

    test("members get the count and at most 3 visible attendees, viewer first", () => {
        const rows = [A, B, C, row("member_d", "Dao X"), row("member_e", "Ek Y"), V];
        const res = shapeAttendeesResponse({
            viewer: { memberId: V.memberId, showInAttendeeList: true, attendeeListNoticeAt: NOTICED },
            capacity: 15,
            rows,
        });
        const preview = toAttendeesPreview(res);
        assert.ok(preview);
        assert.equal(preview.count, 6);
        assert.deepEqual(preview.attendees.map((a) => a.name), ["Vee", "Anong", "Dao"]);
        assert.ok(!JSON.stringify(preview).includes("Bua") && !JSON.stringify(preview).includes("Chai"));
    });
});
