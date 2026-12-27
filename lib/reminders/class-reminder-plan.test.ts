import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { fromZonedTime } from "date-fns-tz";
import { STUDIO_TZ } from "@/lib/dates";
import { MAX_LEAD_MINUTES, reminderText, reminderTimeFor } from "./class-reminder-plan";

const at = (date: string, time: string) => fromZonedTime(`${date}T${time}:00`, STUDIO_TZ);
const cls = (time: string) => ({ name: "Flow", instructorName: "Ex", startsAt: at("2026-12-02", time) });

describe("reminderTimeFor", () => {
    test("5 hours before from noon on", () => {
        assert.deepEqual(reminderTimeFor(at("2026-12-02", "18:00")), at("2026-12-02", "13:00"));
        assert.deepEqual(reminderTimeFor(at("2026-12-02", "12:00")), at("2026-12-02", "07:00"));
    });
    test("21:00 the evening before for morning classes", () => {
        assert.deepEqual(reminderTimeFor(at("2026-12-02", "11:59")), at("2026-12-01", "21:00"));
        assert.deepEqual(reminderTimeFor(at("2026-12-02", "07:00")), at("2026-12-01", "21:00"));
    });
    test("every reminder falls within the query window", () => {
        for (let minute = 0; minute < 24 * 60; minute++) {
            const start = new Date(at("2026-12-02", "00:00").getTime() + minute * 60_000);
            assert.ok(start.getTime() - reminderTimeFor(start).getTime() <= MAX_LEAD_MINUTES * 60_000);
        }
    });
});

describe("reminderText", () => {
    test("gives the cancel deadline and its day", () => {
        assert.match(reminderText(cls("18:00"), at("2026-12-02", "13:00"), true), /Cancel by 15:00 today to keep your class/);
        assert.match(reminderText(cls("09:00"), at("2026-12-01", "21:00"), true), /Cancel by 06:00 tomorrow to keep/);
    });
    test("leaves it out when too late or when nothing comes back", () => {
        assert.doesNotMatch(reminderText(cls("18:00"), at("2026-12-02", "15:00"), true), /Cancel/);
        assert.doesNotMatch(reminderText(cls("18:00"), at("2026-12-02", "13:00"), false), /Cancel/);
    });
});
