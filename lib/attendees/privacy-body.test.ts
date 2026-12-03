import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { privacyBodySchema } from "./privacy-body";

describe("privacyBodySchema", () => {
    for (const body of [
        { showInAttendeeList: true },
        { showInAttendeeList: false },
        { acknowledgeAttendeeNotice: true },
        { showInAttendeeList: false, acknowledgeAttendeeNotice: true },
    ]) {
        test(`accepts ${JSON.stringify(body)}`, () => {
            assert.equal(privacyBodySchema.safeParse(body).success, true);
        });
    }

    for (const body of [
        {},
        { level: "LEOPARD" },
        { classesAttended: 9 },
        { showInAttendeeList: false, pictureUrl: "x" },
        { showInAttendeeList: true, attendeeListNoticeAt: "2026-01-01" },
        { acknowledgeAttendeeNotice: false },
        { showInAttendeeList: "no" },
        null,
        "showInAttendeeList",
    ]) {
        test(`rejects ${JSON.stringify(body)}`, () => {
            assert.equal(privacyBodySchema.safeParse(body).success, false);
        });
    }
});
