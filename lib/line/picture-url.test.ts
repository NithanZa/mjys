import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { LINE_PICTURE_HOST, normalizeLinePictureUrl } from "./picture-url";

describe("normalizeLinePictureUrl", () => {
    test("accepts an HTTPS URL on the LINE profile CDN", () => {
        assert.equal(LINE_PICTURE_HOST, "profile.line-scdn.net");
        assert.equal(
            normalizeLinePictureUrl("https://profile.line-scdn.net/abc"),
            "https://profile.line-scdn.net/abc",
        );
    });

    for (const raw of [
        "http://profile.line-scdn.net/abc",
        "https://evil.com/x",
        "https://profile.line-scdn.net.evil.com/x",
        "https://u:p@profile.line-scdn.net/x",
        "https://profile.line-scdn.net:8443/x",
        "not a url",
        "",
        undefined,
        null,
        42,
        { href: "https://profile.line-scdn.net/abc" },
    ]) {
        test(`rejects ${JSON.stringify(raw) ?? String(raw)}`, () => {
            assert.equal(normalizeLinePictureUrl(raw), null);
        });
    }

    test("rejects an over-long URL", () => {
        const raw = `https://profile.line-scdn.net/${"a".repeat(2048)}`;
        assert.equal(normalizeLinePictureUrl(raw), null);
    });
});
