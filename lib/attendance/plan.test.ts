import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { fromZonedTime } from "date-fns-tz";
import { STUDIO_TZ } from "@/lib/dates";
import {
    buildFollowUpMessage,
    followUpTimeFor,
    isAutoAttendedDue,
    isEditable,
    isLateCancellation,
    outcomeOf,
    planAttendanceMessages,
    type AttendanceClass,
} from "./plan";

/** A studio-local time as a UTC Date. */
const at = (date: string, time: string) => fromZonedTime(`${date}T${time}:00`, STUDIO_TZ);

/** A 60-minute class on 1 Dec. */
function cls(id: string, start: string, extra: Partial<AttendanceClass> = {}): AttendanceClass {
    return {
        id,
        name: id,
        startsAt: at("2026-12-01", start),
        durationMin: 60,
        unmarked: 2,
        attendancePromptSentAt: null,
        attendanceFollowUpSentAt: null,
        ...extra,
    };
}
const ids = (classes: AttendanceClass[], now: Date) => {
    const plan = planAttendanceMessages(classes, now);
    return { followUp: plan.followUp.map((c) => c.id), prompts: plan.prompts.map((c) => c.id) };
};
const SENT = at("2026-12-01", "12:00");

describe("planAttendanceMessages", () => {
    test("prompts when the class ends, not before", () => {
        assert.deepEqual(ids([cls("A", "10:00")], at("2026-12-01", "10:59")).prompts, []);
        assert.deepEqual(ids([cls("A", "10:00")], at("2026-12-01", "11:00")).prompts, ["A"]);
    });

    test("skips fully marked and already prompted classes", () => {
        const now = at("2026-12-01", "12:00");
        assert.deepEqual(ids([cls("A", "10:00", { unmarked: 0 })], now), { followUp: [], prompts: [] });
        assert.deepEqual(ids([cls("A", "10:00", { attendancePromptSentAt: SENT })], now).prompts, []);
    });

    test("never prompts for old classes", () => {
        assert.deepEqual(ids([cls("A", "10:00")], at("2026-12-04", "21:00")), { followUp: [], prompts: [] });
    });

    test("at 21:00 the day's unfinished classes go in one follow-up", () => {
        const day = [
            cls("B", "18:00", { attendancePromptSentAt: SENT }),
            cls("A", "09:00", { attendancePromptSentAt: SENT }),
            cls("done", "11:00", { attendancePromptSentAt: SENT, unmarked: 0 }),
        ];
        assert.deepEqual(ids(day, at("2026-12-01", "20:59")).followUp, []);
        assert.deepEqual(ids(day, at("2026-12-01", "21:00")).followUp, ["A", "B"]);
    });

    test("a class ending at 21:00 goes in the follow-up only", () => {
        assert.deepEqual(ids([cls("A", "20:00")], at("2026-12-01", "21:00")), { followUp: ["A"], prompts: [] });
    });

    test("a class ending after 21:00 is prompted now and followed up the next evening", () => {
        const late = cls("A", "20:30");
        assert.deepEqual(ids([late], at("2026-12-01", "21:30")), { followUp: [], prompts: ["A"] });
        const prompted = { ...late, attendancePromptSentAt: at("2026-12-01", "21:30") };
        assert.deepEqual(ids([prompted], at("2026-12-02", "20:45")).followUp, []);
        assert.deepEqual(ids([prompted], at("2026-12-02", "21:00")).followUp, ["A"]);
    });

    test("follows up once", () => {
        const c = cls("A", "10:00", { attendancePromptSentAt: SENT, attendanceFollowUpSentAt: SENT });
        assert.deepEqual(ids([c], at("2026-12-02", "21:00")), { followUp: [], prompts: [] });
    });
});

describe("time limits", () => {
    const end = at("2026-12-01", "11:00");

    test("follow-up time", () => {
        assert.deepEqual(followUpTimeFor(end), at("2026-12-01", "21:00"));
        assert.deepEqual(followUpTimeFor(at("2026-12-01", "21:01")), at("2026-12-02", "21:00"));
    });
    test("auto-attended at 72 hours", () => {
        assert.equal(isAutoAttendedDue(end, at("2026-12-04", "10:59")), false);
        assert.equal(isAutoAttendedDue(end, at("2026-12-04", "11:00")), true);
    });
    test("editable from class end for 7 days", () => {
        assert.equal(isEditable(end, at("2026-12-01", "10:59")), false);
        assert.equal(isEditable(end, at("2026-12-08", "11:00")), true);
        assert.equal(isEditable(end, at("2026-12-08", "11:01")), false);
    });
    test("free cancellation until exactly 3 hours before", () => {
        const start = at("2026-12-01", "10:00");
        assert.equal(isLateCancellation(start, at("2026-12-01", "07:00")), false);
        assert.equal(isLateCancellation(start, at("2026-12-01", "07:01")), true);
    });
});

test("outcomeOf", () => {
    assert.equal(outcomeOf({ status: "BOOKED", creditReturnedAt: null }), null);
    assert.equal(outcomeOf({ status: "CHECKED_IN", creditReturnedAt: null }), "ATTENDED");
    assert.equal(outcomeOf({ status: "NO_SHOW", creditReturnedAt: null }), "NO_SHOW");
    assert.equal(outcomeOf({ status: "NO_SHOW", creditReturnedAt: SENT }), "EXCUSED");
});

test("follow-up message lists classes and dates only those from another day", () => {
    const text = JSON.stringify(
        buildFollowUpMessage([cls("Late", "20:30"), { ...cls("Flow", "10:00"), startsAt: at("2026-12-02", "10:00"), unmarked: 1 }], at("2026-12-02", "21:00"), "https://x"),
    );
    assert.match(text, /2 classes still need attendance/);
    assert.match(text, /1 Dec 20:30 Late: 2 people/);
    assert.match(text, /"10:00 Flow: 1 person"/);
});
