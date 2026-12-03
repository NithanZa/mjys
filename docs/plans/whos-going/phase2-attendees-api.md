# Who's Going

## Outcome

Two member APIs exist.

**1. `GET /api/classes/[occurrenceId]/attendees`** returns who is going to a class, shaped server-side from the session cookie:

```ts
// lib/attendees/shape.ts (re-exported from lib/api/attendees.ts)
export interface PublicAttendee {
    name: string;              // first name only (decided)
    pictureUrl: string | null; // re-validated LINE CDN URL or null
    isYou: boolean;
}

export type AttendeesResponse =
    | { audience: "guest"; count: number; capacity: number }
    | {
          audience: "member";
          count: number;            // every active booking, hidden members included
          capacity: number;
          attendees: PublicAttendee[]; // visible members, plus the viewer if booked
          othersCount: number;      // count - attendees.length: hidden members, never named
          viewer: { booked: boolean; hiddenFromOthers: boolean };
      };
```

- Guests (no session, or a LINE session without a `Member` row) get only `count` and `capacity`, and member data is never queried for them.
- A member is **visible** to other members only when `showInAttendeeList === true` and `attendeeListNoticeAt !== null`. Hidden members add to `count` and `othersCount` but contribute nothing else: no name, no picture, no position in the list.
- The viewer always appears as themselves (`isYou: true`) when booked, even if hidden. `viewer.hiddenFromOthers` drives the hint in the UI.
- No response ever contains member IDs, attendance IDs, `lineUserId`, `email`, `phone` or the full `displayName`, and nothing is cached.

**2. `PATCH /api/members/me/privacy`** sets `showInAttendeeList` and acknowledges the notice through a strict allowlist. `PATCH /api/members` is not touched; it is being fixed separately.

## Step-by-step

1. **Keep attendees out of the occurrence fetch.**
   - `GET /api/classes` serves `getCachedClassOccurrences` (`lib/cache/classes.ts`). That is one `unstable_cache` entry shared by all viewers under `CACHE_TAGS.classes`, and the client persists it to `localStorage` (`lib/cache/client-schedule.ts`), which would break the "no member data on device" rule in `docs/plans/temp-storage/06-shared-bookings-state.md`.
   - `POST /api/classes` (`fetchOccurrence` in `lib/api/classes.ts`) returns the raw row to everyone.
   - So the attendees response gets its own endpoint, which must not go through `unstable_cache`. Every request reads the DB through `@@index([classOccurrenceId])` on `Attendance`, so there's nothing to invalidate.

2. **Pure shaping module.** Create `lib/attendees/shape.ts`. It imports only `lib/line/picture-url.ts` and has no Prisma or Next imports.
   - `export const ACTIVE_ATTENDANCE_STATUSES = ["BOOKED", "CHECKED_IN"] as const;`. `AttendanceStatus` is `BOOKED | CHECKED_IN | CANCELLED | NO_SHOW`. Check-in (`app/api/admin/scanner/verify/route.ts`) moves a row from `BOOKED` to `CHECKED_IN` and keeps `bookedCount`.
   - **`export function toPublicName(displayName: string): string`. Decided: first names only.** Trim the name, split it on `/\s+/`, and take the first token that contains a letter (`/\p{L}/u`). Cut it to 20 characters with `Array.from(...).slice(0, 20).join("")`, and fall back to `"Member"`. This is the minimum needed to recognise a classmate. Surnames never leave the server.
   - `export function isVisibleToOthers(m: { showInAttendeeList: boolean; attendeeListNoticeAt: Date | null }): boolean` returns `m.showInAttendeeList && m.attendeeListNoticeAt !== null`.
   - `export function shapeAttendeesResponse(input)`, where the input is:
     ```ts
     {
         viewer: null | { memberId: string; showInAttendeeList: boolean; attendeeListNoticeAt: Date | null };
         capacity: number;
         count?: number;
         rows?: {
             memberId: string;
             displayName: string;
             pictureUrl: string | null;
             showInAttendeeList: boolean;
             attendeeListNoticeAt: Date | null;
         }[];
     }
     ```
     - **`viewer === null`** returns `{ audience: "guest", count, capacity }` and ignores `rows`.
     - **Otherwise:**
       1. Dedupe `rows` by `memberId`, keeping the first. The booking `POST` only rejects duplicate `BOOKED` rows, so a member can have a `BOOKED` row and a `CHECKED_IN` row.
       2. Set `count` to the deduped length.
       3. Keep a row if `row.memberId === viewer.memberId || isVisibleToOthers(row)`.
       4. Map each kept row with an explicit literal: `{ name: toPublicName(row.displayName), pictureUrl: normalizeLinePictureUrl(row.pictureUrl), isYou: row.memberId === viewer.memberId }`.
       5. Sort the viewer first, then keep the input order (oldest booking first).
       6. Set `othersCount = count - attendees.length`.
       7. Set `viewer = { booked: attendees.some((a) => a.isYou), hiddenFromOthers: !isVisibleToOthers(viewer) }`.
     - Hidden rows are dropped before any field is read for output, so their names and pictures can't leak through any path.

3. **Attendees route.** Create `app/api/classes/[occurrenceId]/attendees/route.ts`:
   - `export const dynamic = "force-dynamic";`, matching the repo convention. `GET` handlers are dynamic by default since v15 (`node_modules/next/dist/docs/01-app/03-api-reference/03-file-conventions/route.md`).
   - Signature: `export async function GET(request: NextRequest, ctx: RouteContext<"/api/classes/[occurrenceId]/attendees">)`, then `const { occurrenceId } = await ctx.params;`.
   - Load `prisma.classOccurrence.findUnique({ where: { id: occurrenceId }, select: { capacity: true } })`. If it's missing, return `404`.
   - Resolve the viewer with `resolveAuthenticatedMember(request)` (`lib/auth/member-request.ts`):
     - `ok` means a member;
     - a failure with status `500` returns `500`;
     - any other failure (`401`, `404`, `503`) means a guest.
   - **Guest path:** call only `prisma.attendance.count({ where: { classOccurrenceId, status: { in: [...ACTIVE_ATTENDANCE_STATUSES] } } })`.
   - **Member path:** call `prisma.attendance.findMany` with the same `where`, `orderBy: { createdAt: "asc" }` and `select: { memberId: true, member: { select: { displayName: true, pictureUrl: true, showInAttendeeList: true, attendeeListNoticeAt: true } } }`. Flatten the rows and pass them to `shapeAttendeesResponse` with the resolved member as `viewer`.
   - Every response, errors included, has `Cache-Control: private, no-store`.
   - On an unexpected throw, return `serverErrorResponse("api-class-attendees", error)` from `lib/api/server-error.ts`.

4. **Privacy settings route.** Create `app/api/members/me/privacy/route.ts` with `export const dynamic = "force-dynamic";` and a `PATCH` handler:
   - Authenticate with `resolveAuthenticatedMember`. On failure, return its status.
   - Validate the body with a strict zod schema that rejects unknown keys and requires at least one field. Export it as `privacyBodySchema` from `lib/attendees/privacy-body.ts` so phase 4 can test it:
     ```ts
     z.object({
         showInAttendeeList: z.boolean().optional(),
         acknowledgeAttendeeNotice: z.literal(true).optional(),
     }).strict().refine((b) => Object.keys(b).length > 0)
     ```
   - Build `data` explicitly:
     - `showInAttendeeList` is set when present;
     - when it is `false`, also set `pictureUrl: null` (minimisation: an opted-out member's picture isn't kept);
     - set `attendeeListNoticeAt: new Date()` when it is still `null` and the request either acknowledges the notice or changes the toggle (both mean the member has seen the explanation).
   - Run `prisma.member.update({ where: { id: member.id }, data, select: { showInAttendeeList: true, attendeeListNoticeAt: true, pictureUrl: true } })`, and return `{ privacy: <that object> }` with `Cache-Control: no-store`.
   - Turning the setting back on doesn't fetch the picture server-side; the next session exchange refills it (phase 1, step 5). Phase 3 triggers that exchange right away.
   - No cache tag is needed, because the attendees endpoint is uncached.

5. **Client helpers.** Create `lib/api/attendees.ts` with `fetchAttendees(occurrenceId, signal?)`, which calls `fetch(\`/api/classes/${encodeURIComponent(occurrenceId)}/attendees\`, { cache: "no-store", signal })` and throws when the response is not OK. Re-export the types. Add `updateAttendeePrivacy(body: { showInAttendeeList?: boolean; acknowledgeAttendeeNotice?: true })` to `lib/profile/use-member.ts` on `UseMemberResult`. It calls the privacy route and merges the returned fields into the member state via the existing `setMember`. Never write attendee data to `localStorage`.

6. **Which accounts appear.** Any member with an active booking who passes `isVisibleToOthers`. There is no staff or test flag on `Member` (see phase 4, open questions).

7. **Invalidation.**
   - Booking, cancellation, admin roster changes (`app/api/admin/classes/[id]/roster/route.ts`) and special-class approvals (`app/api/admin/purchases/route.ts`) already expire `CACHE_TAGS.classes` for the schedule.
   - The attendees endpoint is uncached. The client refetches after the viewer books, cancels or changes the privacy toggle (phase 3).
   - Other people's changes show up on the next load. There is no polling.

8. Run `pnpm lint` and `pnpm build`, then `graphify update .`.

## Acceptance criteria

- [ ] AC1: With no cookie, `GET /api/classes/<id>/attendees` returns exactly the keys `audience`, `count` and `capacity`, with `audience: "guest"`. An unregistered LINE session gets the same.
- [ ] AC2: With a member cookie, every item in `attendees` has exactly the keys `name`, `pictureUrl` and `isYou`. The raw body contains no `lineUserId`, `email`, `phone`, `memberId` or `id` keys.
- [ ] AC3: `count` includes `BOOKED` and `CHECKED_IN` rows and excludes `CANCELLED` and `NO_SHOW` rows.
- [ ] AC4: Test class: 5 bookings. A and B are visible, C has `showInAttendeeList = false`, and D has `attendeeListNoticeAt IS NULL`. Viewed by E (visible, booked), the response is `count: 5`, `attendees` = [E (You), A, B], `othersCount: 2`. The raw body contains neither C's nor D's first name nor any part of their picture URL.
- [ ] AC5: Viewed by C, the same class returns C first with `isYou: true` and C's name, `viewer.hiddenFromOthers: true`, and D still hidden.
- [x] AC6: A member whose `displayName` is `"Mint Saetang"` appears as `"Mint"`. (unit test of `toPublicName`)
- [ ] AC7: An unknown `occurrenceId` returns `404`. Every response has `Cache-Control: private, no-store`.
- [ ] AC8: `PATCH /api/members/me/privacy` with `{ "showInAttendeeList": false }` sets the flag to `false`, sets `pictureUrl` to `NULL`, and sets `attendeeListNoticeAt` if it was `NULL`.
- [x] AC9: `PATCH /api/members/me/privacy` returns `400` for `{ "level": "LEOPARD" }`, `{ "classesAttended": 99 }`, `{ "showInAttendeeList": false, "pictureUrl": "x" }`, `{}` and `{ "acknowledgeAttendeeNotice": false }`, and leaves the DB unchanged. (unit tests of `privacyBodySchema`; the route returns 400 before any write)
- [ ] AC10: `PATCH /api/members/me/privacy` without a member session returns `401` or `404`.
- [ ] AC11: After the viewer books or cancels, the next `GET` reflects it. `GET /api/classes` and `POST /api/classes` contain no attendee data.
