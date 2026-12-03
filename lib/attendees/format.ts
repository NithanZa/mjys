import type { PublicAttendee } from "./shape";

function others(n: number): string {
    return `${n} ${n === 1 ? "other" : "others"}`;
}

/**
 * The names line under the avatar stack, e.g. "Mint, Ploy and 6 others".
 * Only the first two named attendees are used; the viewer is "You". Everyone
 * else, hidden members included, falls into "others".
 */
export function formatGoingLine(attendees: PublicAttendee[], count: number): string {
    const named = attendees.slice(0, 2).map((a) => (a.isYou ? "You" : a.name));
    if (named.length === 0) return `${count} going`;

    const rest = Math.max(0, count - named.length);
    if (rest === 0) {
        if (named.length === 1) return attendees[0].isYou ? "You're going" : `${named[0]} is going`;
        return `${named[0]} and ${named[1]}`;
    }
    if (named.length === 1) return `${named[0]} and ${others(rest)}`;
    return `${named[0]}, ${named[1]} and ${others(rest)}`;
}

/** The one-line caption on a schedule card, e.g. "Mint, Ploy and 6 others going". */
export function formatGoingCaption(attendees: PublicAttendee[], count: number): string {
    const line = formatGoingLine(attendees, count);
    return line.endsWith("going") ? line : `${line} going`;
}
