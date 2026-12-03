import { normalizeLinePictureUrl } from "../line/picture-url";

/**
 * Pure shaping for the class "Who's going" list. No Prisma or Next imports, so
 * the privacy rules here are unit tested in shape.test.ts.
 */

/** Attendance statuses that count as going. Check-in moves BOOKED to CHECKED_IN. */
export const ACTIVE_ATTENDANCE_STATUSES = ["BOOKED", "CHECKED_IN"] as const;

export interface PublicAttendee {
    /** First name only. */
    name: string;
    /** Re-validated LINE CDN URL, or null. */
    pictureUrl: string | null;
    isYou: boolean;
}

export type AttendeesResponse =
    | { audience: "guest"; count: number; capacity: number }
    | {
          audience: "member";
          /** Every active booking, hidden members included. */
          count: number;
          capacity: number;
          /** Visible members, plus the viewer if booked. */
          attendees: PublicAttendee[];
          /** count - attendees.length: hidden members, never named. */
          othersCount: number;
          viewer: { booked: boolean; hiddenFromOthers: boolean };
      };

export interface AttendeeVisibility {
    showInAttendeeList: boolean;
    attendeeListNoticeAt: Date | null;
}

export interface AttendeeRow extends AttendeeVisibility {
    memberId: string;
    displayName: string;
    pictureUrl: string | null;
}

export interface ShapeAttendeesInput {
    viewer: null | ({ memberId: string } & AttendeeVisibility);
    capacity: number;
    count?: number;
    rows?: AttendeeRow[];
}

const MAX_NAME_LENGTH = 20;
const FALLBACK_NAME = "Member";

/** The first word of a display name that contains a letter, cut to 20 characters. */
export function toPublicName(displayName: string): string {
    const first = displayName
        .trim()
        .split(/\s+/)
        .find((token) => /\p{L}/u.test(token));
    if (!first) return FALLBACK_NAME;
    // Drop leading symbols such as emoji so "🌸Mint" is not shown as-is.
    const fromLetter = first.slice(first.search(/\p{L}/u));
    return Array.from(fromLetter).slice(0, MAX_NAME_LENGTH).join("") || FALLBACK_NAME;
}

/** Shown to other members only after the notice, and only while not opted out. */
export function isVisibleToOthers(m: AttendeeVisibility): boolean {
    return m.showInAttendeeList && m.attendeeListNoticeAt !== null;
}

export function shapeAttendeesResponse(input: ShapeAttendeesInput): AttendeesResponse {
    const { viewer, capacity } = input;

    if (viewer === null) {
        return { audience: "guest", count: input.count ?? 0, capacity };
    }

    // A member can hold both a BOOKED and a CHECKED_IN row; count them once.
    const seen = new Set<string>();
    const rows = (input.rows ?? []).filter((row) => {
        if (seen.has(row.memberId)) return false;
        seen.add(row.memberId);
        return true;
    });
    const count = rows.length;

    // Hidden rows are dropped before any of their fields are read for output.
    const kept = rows.filter((row) => row.memberId === viewer.memberId || isVisibleToOthers(row));
    const attendees: PublicAttendee[] = kept.map((row) => ({
        name: toPublicName(row.displayName),
        pictureUrl: normalizeLinePictureUrl(row.pictureUrl),
        isYou: row.memberId === viewer.memberId,
    }));
    // Viewer first; Array.prototype.sort is stable, so the booking order is kept.
    attendees.sort((a, b) => Number(b.isYou) - Number(a.isYou));

    return {
        audience: "member",
        count,
        capacity,
        attendees,
        othersCount: count - attendees.length,
        viewer: {
            booked: attendees.some((a) => a.isYou),
            hiddenFromOthers: !isVisibleToOthers(viewer),
        },
    };
}

/** Compact "Who's going" for a class card in the schedule list. */
export interface AttendeesPreview {
    count: number;
    /** Up to PREVIEW_SIZE visible attendees, viewer first. */
    attendees: PublicAttendee[];
}

export const PREVIEW_SIZE = 3;

/** Trims a member response for a list card. Guests never get a preview. */
export function toAttendeesPreview(res: AttendeesResponse): AttendeesPreview | null {
    if (res.audience !== "member") return null;
    return { count: res.count, attendees: res.attendees.slice(0, PREVIEW_SIZE) };
}
