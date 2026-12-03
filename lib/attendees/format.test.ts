import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { formatGoingCaption, formatGoingLine } from "./format";
import type { PublicAttendee } from "./shape";

const p = (name: string, isYou = false): PublicAttendee => ({ name, pictureUrl: null, isYou });
const you = p("Vee", true);

describe("formatGoingLine", () => {
    test("one named attendee and nobody else", () => {
        assert.equal(formatGoingLine([p("Mint")], 1), "Mint is going");
        assert.equal(formatGoingLine([you], 1), "You're going");
    });

    test("two named attendees and nobody else", () => {
        assert.equal(formatGoingLine([p("Mint"), p("Ploy")], 2), "Mint and Ploy");
        assert.equal(formatGoingLine([you, p("Mint")], 2), "You and Mint");
    });

    test("named attendees plus others", () => {
        assert.equal(formatGoingLine([p("Mint"), p("Ploy"), p("Nat")], 8), "Mint, Ploy and 6 others");
        assert.equal(formatGoingLine([p("Mint"), p("Ploy")], 3), "Mint, Ploy and 1 other");
        assert.equal(formatGoingLine([you], 4), "You and 3 others");
        assert.equal(formatGoingLine([you], 2), "You and 1 other");
        assert.equal(formatGoingLine([you, p("Mint")], 5), "You, Mint and 3 others");
    });

    test("nobody named", () => {
        assert.equal(formatGoingLine([], 3), "3 going");
    });
});

describe("formatGoingCaption", () => {
    const a = (name: string, isYou = false) => ({ name, pictureUrl: null, isYou });
    test("adds 'going' only when the line doesn't already say it", () => {
        assert.equal(formatGoingCaption([a("Mint"), a("Ploy")], 8), "Mint, Ploy and 6 others going");
        assert.equal(formatGoingCaption([a("Mint"), a("Ploy")], 2), "Mint and Ploy going");
        assert.equal(formatGoingCaption([a("Mint")], 1), "Mint is going");
        assert.equal(formatGoingCaption([a("Me", true)], 1), "You're going");
        assert.equal(formatGoingCaption([], 4), "4 going");
    });
});
