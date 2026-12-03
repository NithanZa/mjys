# Who's Going

## Outcome

Unit tests cover the pure modules: privacy shaping, opt-out and notice gating, name shortening, the URL validator and the names line. The full feature, including the PDPA requirements (notice, opt-out, minimisation and deletion), has been checked by hand as a member, a hidden member, an unacknowledged member and a guest. The owner has signed off on the default, and the remaining open questions have answers.

The repo has no test runner today: `package.json` scripts are only `dev`, `build`, `start` and `lint`. This phase adds `vitest` for the pure modules only.

## Step-by-step

1. **Owner sign-off.** The owner confirms the default recommended in phase 1, step 2: on by default but gated on the notice, with a one-tap opt-out. The alternative is opt-in. If they pick opt-in, apply the changes listed in phase 1, step 2 and phase 3, step 12 before release.

2. **Open questions** (still undecided by this plan):
   - **Staff and test accounts.** `Member` has no staff or test flag, and none can be derived: staff use the admin login (`verifyAdmin`), the seed creates no members, and `app/api/dev/member` is a removed stub. Staff or testers who registered and booked appear like anyone else unless they opt out. Is that acceptable, or is a flag wanted (a schema change outside this plan)?
   - **Count source.** The card counts active `Attendance` rows, while `SlotsRemaining` uses `ClassOccurrence.bookedCount`. They agree while every route adjusts both. If they drift, the page shows conflicting numbers. Should the card use `bookedCount` instead?
   - **Standalone members.** Email/password accounts (`isStandaloneMode`, `lineUserId` starting with `sa_`) have no LINE picture and always show initials. Is that fine, or do they need an upload (out of scope)?
   - **LIFF scopes.** The `picture` claim is only in the ID token with the `openid` and `profile` scopes. `RegistrationForm` already calls `liff.getProfile()`, so `profile` is likely on. Confirm it for every channel ID in `LINE_CHANNEL_ID`.

3. **Add vitest.**
   - Run `pnpm add -D vitest`.
   - Add `"test": "vitest run"` to `package.json`.
   - Create `vitest.config.ts` with `resolve.alias` `{ "@": fileURLToPath(new URL(".", import.meta.url)) }`, which matches `"@/*": ["./*"]` in `tsconfig.json`, and `test.environment: "node"`.

4. **Create `lib/line/picture-url.test.ts`.** Cover the cases in phase 1, AC3, plus a port and an over-long input.

5. **Create `lib/attendees/shape.test.ts`.**
   - **`toPublicName`:**
     - `"Mint Saetang"` gives `"Mint"`;
     - `"  Ploy  "` gives `"Ploy"`;
     - `"🌸 Mint"` gives `"Mint"`;
     - `"นิธาน ซา"` gives `"นิธาน"`;
     - `"🌸🌸"` gives `"Member"`;
     - a 40-letter name is cut to 20 characters.
   - **`isVisibleToOthers`:** it is `true` only when `showInAttendeeList` is true and `attendeeListNoticeAt` is set. Test all four combinations.
   - **Guest** (`viewer: null`, with rows):
     - the keys are exactly `["audience", "capacity", "count"]`;
     - `JSON.stringify` contains no display name, picture URL or member ID.
   - **Member viewer, with rows A (visible), B (opted out), C (no notice) and V (the viewer, visible):**
     - `count === 4`;
     - `attendees` contains V then A;
     - `othersCount === 2`;
     - each attendee has exactly `["isYou", "name", "pictureUrl"]`;
     - `JSON.stringify` contains neither B's nor C's name or picture URL, and no member ID.
   - **Hidden viewer** (V opted out):
     - V is still first with `isYou: true`;
     - `viewer.hiddenFromOthers === true`;
     - B and C are still hidden.
   - **Other cases:**
     - a duplicate `memberId` is collapsed and `count` reflects it;
     - a stored `pictureUrl` of `https://evil.com/x` comes out as `null`;
     - `ACTIVE_ATTENDANCE_STATUSES` equals `["BOOKED", "CHECKED_IN"]`.

6. **Create `lib/attendees/format.test.ts`.** For `formatGoingLine`, cover every row of the table in phase 3, step 4, including 0 named with `count` 3 ("3 going") and the viewer only with `count` 4 ("You and 3 others").

7. **Create `lib/attendees/privacy-body.test.ts`.** Export the zod schema from `app/api/members/me/privacy/route.ts` into `lib/attendees/privacy-body.ts` so it can be tested without Next. Test that:
   - it accepts `{ showInAttendeeList: true }`, `{ showInAttendeeList: false }` and `{ acknowledgeAttendeeNotice: true }`;
   - it rejects `{}`, `{ level: "LEOPARD" }`, `{ classesAttended: 9 }`, `{ showInAttendeeList: false, pictureUrl: "x" }`, `{ acknowledgeAttendeeNotice: false }` and `{ showInAttendeeList: "no" }`.

8. **Manual API checks** against `pnpm dev`. Seed one class with bookings from:
   - a visible member;
   - an opted-out member;
   - a member with no notice;
   - the viewer;
   - one `CANCELLED` row and one `NO_SHOW` row.

   Also use an empty class. Then:
   - Work through phase 2, AC1 to AC11 with `curl -i`, using no cookie, an unregistered LINE cookie and member cookies.
   - Run `grep -E 'lineUserId|email|phone|memberId|<hidden member names>'` on every member response body and expect no output.

9. **Manual UI checks** in the LINE app (dev LIFF channel) and in a desktop browser for keyboard and screen-reader checks. Work through phase 3, AC1 to AC15, including:
   - the notice modal as a pre-existing member (set `attendeeListNoticeAt` to `NULL`);
   - both notice buttons;
   - dismissing the modal;
   - the Profile toggle on and off;
   - VoiceOver or TalkBack on one phone.

10. **PDPA checks.**
    - Before acknowledging the notice, an existing member doesn't appear by name to others (phase 2, AC4).
    - Opting out clears `pictureUrl`, and the next app open doesn't refill it (phase 1, AC5).
    - Deleting an account from the Profile Danger Zone (`DELETE /api/members/me`) removes the row, and with it the picture URL and settings. That member disappears from the class's count and list, and reopening the app with the old cookie stores nothing (phase 1, AC10).
    - `/privacy#whos-going` covers what is shown, to whom, why, the basis, the opt-out and the picture link (phase 3, AC12).
    - `pictureUrl` isn't read anywhere except `app/api/auth/line-session/route.ts`, `app/api/members/me/privacy/route.ts` and `app/api/classes/[occurrenceId]/attendees/route.ts`. Check with `graphify query "pictureUrl"`, then a grep. Admin routes may still return the whole `Member` row, but no admin UI should display the field.

11. **Picture checks.**
    - Open in LINE and confirm `pictureUrl` is written (phase 1, AC4).
    - Register a new LINE test user (phase 1, AC8).
    - Set one member's `pictureUrl` to `https://profile.line-scdn.net/stale-test`. They should show initials, and the next session exchange should restore the URL.

12. **Regression checks.**
    - Book and cancel a normal class.
    - Open a special class as a member in each admission state.
    - The `/book` schedule list and the home page still load.
    - `GET /api/classes` output is unchanged.
    - Instructor avatars still render.
    - `PATCH /api/members` behaves exactly as before; this plan doesn't touch it.

13. **Before merging:** run `pnpm test`, `pnpm lint` and `pnpm build`, then `graphify update .`. Add a "Who's going" note to `docs/deployment.md` covering the migration, the `next.config.ts` image host, the release order (migration, then code, with the privacy policy in the same deploy) and the LIFF scope check.

## Acceptance criteria

- [ ] AC1: The owner has signed off on the default (step 1), and each open question in step 2 has an answer, with any resulting change reflected in phases 1 to 3.
- [x] AC2: `pnpm test` runs `lib/line/picture-url.test.ts`, `lib/attendees/shape.test.ts`, `lib/attendees/format.test.ts` and `lib/attendees/privacy-body.test.ts`, and all of them pass. (Node test runner via `pnpm test`, not vitest)
- [x] AC3: A unit test fails if `shapeAttendeesResponse` ever outputs the name or picture of a member who opted out or hasn't seen the notice, or any member data for a guest.
- [x] AC4: A unit test fails if the privacy body schema accepts any key other than `showInAttendeeList` or `acknowledgeAttendeeNotice`.
- [ ] AC5: The manual API checks in step 8 pass, and the private-field `grep` prints nothing.
- [ ] AC6: The PDPA checks in step 10 all pass.
- [ ] AC7: All acceptance criteria in phases 1 to 3 are checked off after steps 9 and 11.
- [ ] AC8: The regression checks in step 12 pass with no new console errors.
- [ ] AC9: `pnpm lint` and `pnpm build` pass, and `docs/deployment.md` has the Who's going release notes.
