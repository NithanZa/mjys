/**
 * LINE profile picture URLs are stored only for the class "Who's going" list.
 * Only HTTPS URLs on LINE's profile CDN are accepted. Keep this host in sync
 * with images.remotePatterns in next.config.ts.
 */
export const LINE_PICTURE_HOST = "profile.line-scdn.net";

const MAX_URL_LENGTH = 2048;

/** The URL if it is a plain HTTPS link to LINE's profile CDN, otherwise null. */
export function normalizeLinePictureUrl(raw: unknown): string | null {
    if (typeof raw !== "string" || raw.length === 0 || raw.length >= MAX_URL_LENGTH) {
        return null;
    }
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        return null;
    }
    if (
        url.protocol !== "https:" ||
        url.hostname !== LINE_PICTURE_HOST ||
        url.username !== "" ||
        url.password !== "" ||
        url.port !== ""
    ) {
        return null;
    }
    return raw;
}
