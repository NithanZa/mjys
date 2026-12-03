# Who's Going

## Outcome

**Class page.** `app/(shell)/book/[occurrenceId]/page.tsx` shows a "Who's going" card directly above the slots/book card. The layout is Layout A from `docs/plans/whos-going/layout-a-mockup.html`; only the two panels labelled "A" are approved.

- **Members** see:
  - a header with `count / capacity`;
  - up to 5 overlapping avatars of the *visible* attendees, plus a `+N` chip;
  - a names line such as "Mint, Ploy and 6 others";
  - a bottom sheet listing the visible attendees, followed by an "N others" row for everyone hidden.
- **Hidden members** are never shown by name or picture, only counted.
- **The viewer** always appears as "You". If they're hidden, the "You" row shows "Hidden from others" with a link to change it.
- **Guests** see only "8 going".
- **States:** zero bookings shows "Be the first to book", loading shows a skeleton, and errors show a retry button. None of these block booking. The card updates after the viewer books, cancels or changes the setting.

**Privacy UI (PDPA).**
- The Profile page gets a "Show me in Who's going" toggle.
- Existing members see a one-time notice on their next app open and are hidden until they've seen it.
- Registration shows the notice next to the terms.
- `/privacy` describes the feature.
- The Profile page's "only visible to you" line is corrected.

## Step-by-step

### A. Attendee card

1. **Data hook.** In `lib/api/attendees.ts`, add `useOccurrenceAttendees(occurrenceId: string, enabled: boolean, viewerKey: string)`, returning `{ data: AttendeesResponse | null; status: "loading" | "ready" | "error"; refresh: () => Promise<void> }`.
   - Fetch with `fetchAttendees` in a `useEffect` keyed on `[occurrenceId, enabled, viewerKey]`, aborting the previous request with an `AbortController`.
   - Ignore out-of-order responses with a request counter, as `BookingsProvider` does (`requestId` in `lib/api/bookings.ts`).
   - `refresh()` keeps the current `data` visible. On failure it sets `"error"` and keeps the last good `data`.
   - Keep state in memory only.

2. **Wait for the viewer.** In the page, call `useOccurrenceAttendees(occurrenceId, account.kind !== "loading", \`${member?.id ?? "guest"}:${member?.showInAttendeeList}\`)` next to the other hooks and before the early returns. Take `account` from the existing `useMember()` call. This avoids fetching before `LiffProvider` finishes the session exchange, which would return the guest shape to a member. Because `viewerKey` includes the toggle, the card also refetches when the member changes the setting.

3. **Sheet labelling.** Reuse `components/ui/Sheet.tsx`. Add an optional `ariaLabel?: string` prop and pass it to the `role="dialog"` element as `aria-label`.

4. **Names line.** Create `lib/attendees/format.ts` with `formatGoingLine(attendees: PublicAttendee[], count: number): string`. It is pure and has no React import. Only the first two named attendees are used; the viewer is shown as "You"; `rest = count - namedShown`, so hidden members fall into "others".

   | Named attendees | Total `count` | Line |
   |---|---|---|
   | 1 | 1 | "Mint is going" / "You're going" |
   | 2 | 2 | "Mint and Ploy" / "You and Mint" |
   | 1+ | more than named | "Mint, Ploy and {rest} other(s)" / "You and {rest} other(s)" |
   | 0 | 1 or more | "{count} going" |

5. **Component.** Create `components/booking/WhosGoing.tsx` (`"use client"`) and export it and `WhosGoingProps` from `components/booking/index.ts`. Props: `{ data: AttendeesResponse | null; status: "loading" | "ready" | "error"; onRetry: () => void; className?: string }`.
   - **Container and header.**
     - Use `Card` from `@/components/ui`.
     - Header: `h2` "Who's going" in `font-display text-h3 font-medium text-neutral-ink`, with `count / capacity` in `font-sans text-caption text-neutral-text-3`.
   - **Loading** (`data === null`):
     - three overlapping `Skeleton` circles (`h-8 w-8 rounded-full -ml-2`) and a `Skeleton` bar (`h-3 w-32`);
     - `aria-busy="true"`.
   - **Error with no data:** the caption "Couldn't load who's going" and a `Button variant="ghost" size="sm"` labelled "Try again" that calls `onRetry`. No error boundary.
   - **`count === 0`:** "Be the first to book".
   - **Guest, `count > 0`:** "{count} going", with no button or sheet.
   - **Member, `count > 0`, `attendees.length === 0`** (everyone hidden, viewer not booked): render the static text "{count} going", with no button or sheet.
   - **Member with at least one named attendee:** render one `<button type="button">` with:
     - `aria-haspopup="dialog"`, `aria-expanded`, and `aria-label={\`See who's going, ${count} people\`}`;
     - classes `w-full text-left rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500`.
     - **Stack.** The first 5 `attendees` as `Avatar size="sm" decorative src={a.pictureUrl} alt={a.name} fallback={a.name}`. Each avatar after the first gets `-ml-2 ring-2 ring-neutral-card`.
     - **`+N` chip.** `N = count - shownAvatars` when `N > 0`, with the same size and ring, in `bg-primary-100 text-primary-800 font-display text-caption` (tokens from `app/globals.css` that match the mockup's `--p1`/`--p8`).
     - **Chevron.** `ChevronRight` from `lucide-react`, `ml-auto h-4 w-4 text-neutral-text-3`, `aria-hidden`.
     - **Names line.** `formatGoingLine(...)` in `font-sans text-body-sm text-neutral-text-2`.
   - **Sheet.** `<Sheet title={\`${count} going\`} ariaLabel={\`${count} going\`}>`, with `onClose` wrapped in `useCallback`. It contains a `<ul>`:
     - **Attendee rows.** One `<li>` per item in `attendees`: `flex items-center gap-3 py-2`, a `border-t border-neutral-line/40` divider, `Avatar size="sm" decorative`, and the name in `font-sans text-body text-neutral-ink`.
     - **Viewer's row.** Add `<Badge tone="primary" className="ml-auto">You</Badge>`. When `data.viewer.hiddenFromOthers` is true, also show under the name the caption "Hidden from others ·" followed by `<Link href="/profile#privacy">Change</Link>`, in `text-caption text-neutral-text-3`.
     - **Others row.** When `othersCount > 0`, a final muted row with a `Users` icon in an avatar-sized circle and "{othersCount} other(s)" (as in the mockup's "2 more" row). It has no names and no pictures.
   - **Failed refresh with data:** keep rendering `data` and add a small "Couldn't refresh · Try again" button.

6. **Wire into the page.**
   - Render `<WhosGoing />` between the "Your instructor" card and the "Slots + book CTA" card, and hide it when `occurrence.isCancelled`.
   - In `refreshOccurrence`, which runs after `onBook` and `onCancel`, also call `void refreshAttendees()`. `book` and `cancel` in `lib/api/bookings.ts` don't throw.
   - The card uses `count` and `capacity` from the attendees response. `SlotsRemaining` keeps using `bookedCount` (see phase 4, open questions).

7. **Pictures.** `Avatar` (phase 1) shows initials for a `null` or broken `pictureUrl`.

### B. Opt-out toggle on Profile

8. **Where it goes.** `app/(shell)/profile/page.tsx` has no settings or preferences area today. Its sections are the hero, stats, level, recent classes, `MemberQRCard`, a privacy note (section "9") and a Danger Zone. Add a new `components/profile/AttendeeVisibilityCard.tsx`, export it from `components/profile/index.ts`, and render it between `MemberQRCard` and the privacy note, wrapped in `<section id="privacy">` so `/profile#privacy` links land on it.

9. **Card content.**
   - Title: "Privacy".
   - Row label: "Show me in "Who's going"".
   - Description: "Other signed-in members who open a class you're booked into see your first name and LINE profile picture. Guests only see how many people are going."
   - A link to `/privacy#whos-going`.
   - A switch built as `<button type="button" role="switch" aria-checked={value} aria-labelledby=...>`; there is no `Switch` in `components/ui`, so keep it local. Use a 44px-tall hit area and the `primary-500` on-state.
   - On toggle, update optimistically and call `updateAttendeePrivacy({ showInAttendeeList: next })` (phase 2). On error, revert and show the error caption.
   - After turning the setting **on** in LINE mode, call `void startServerSession(liff)` (`lib/liff/auth.ts`) so the picture is stored again right away.
   - In standalone mode, replace "first name and LINE profile picture" with "first name".

10. **Correct the existing privacy note.** The note in `app/(shell)/profile/page.tsx` currently reads "Your profile and class history are private — only visible to you." That becomes untrue. Change it to: "Your profile and class history are private. Other members can see your first name and picture on classes you've booked unless you turn that off above."

### C. Notices

11. **Registration notice.** In `components/profile/RegistrationForm.tsx`, directly above the terms checkbox, which already links `/terms` and `/privacy`, add a plain paragraph: "Members booked into the same class can see your first name and LINE profile picture. You can turn this off at any time in Profile." Use "first name" only in standalone mode. The server records `attendeeListNoticeAt` on create (phase 1, step 7). This is a notice, not a checkbox.

12. **One-time notice for existing members.** Create `components/profile/AttendeeListNotice.tsx` using `Modal` from `@/components/ui` and mount it once in `app/(shell)/layout.tsx` inside the existing providers. It shows when `account.kind === "member" && member.attendeeListNoticeAt === null`.
    - **Title:** "New: see who's going to class".
    - **Body:** "Members booked into the same class can now see each other's first name and LINE profile picture. Guests only see a count. You can change this at any time in Profile." Include a link to `/privacy#whos-going`.
    - **"Got it"** calls `updateAttendeePrivacy({ acknowledgeAttendeeNotice: true })`.
    - **"Don't show me"** calls `updateAttendeePrivacy({ showInAttendeeList: false })`, which also records the notice (phase 2, step 4).
    - **Closing without choosing** (backdrop or Escape) sets a `sessionStorage` flag (`mjys.attendeeNoticeDismissed`, wrapped in try/catch like `readGuestFlag` in `lib/profile/use-member.ts`) so it doesn't reappear this session. The member stays hidden, because the API requires `attendeeListNoticeAt`, and the notice returns on the next open.
    - If the owner chooses opt-in (phase 1, step 2), the buttons become "Show me" (`{ showInAttendeeList: true }`) and "Not now" (`{ acknowledgeAttendeeNotice: true }`), with the default flipped to `false`.

13. **When the feature reaches existing members.** Phases 1 to 3 ship in one release. Run the migration (`pnpm exec prisma migrate deploy`) before the code goes out. From the release onward:
    - members who register see the registration notice and are shown at once;
    - existing members see the modal on their next app open and are shown only after "Got it";
    - until then they count only as "others".

### D. Privacy policy

14. **Update `app/(legal)/privacy/page.tsx`.**
    - **"What we collect", LINE bullet:** "your LINE user ID, display name and the link to your LINE profile picture."
    - **New section** `<h2 id="whos-going">Who's going</h2>` after "Why we use it", stating:
      - **What:** your first name (the first word of the name on your profile) and your LINE profile picture.
      - **Who sees it:** other signed-in members who open the page of a class you're booked into. People who aren't signed in only see how many are going. We never show your surname, contact details or LINE ID.
      - **Why:** so members can see who is coming to class.
      - **Legal basis:** our legitimate interest in running a friendly class community. You're not shown until you've seen this notice in the app.
      - **How to opt out:** turn off "Show me in Who's going" in Profile, or contact us. It takes effect immediately, and we delete the stored picture link.
      - **Purpose limit:** we keep and refresh the picture link only for this list, only while you're shown in it, and update it each time you sign in.
      - **Cached copies:** our hosting provider may keep a resized copy of the picture in its image cache for a few hours.
    - **"Why we use it":** add the bullet "To show your first name and LINE picture to other members of the same class (see Who's going)". Extend the basis sentence to say this uses legitimate interest and that you can object at any time.
    - **"How long we keep it":** add "We delete your picture link when you opt out of Who's going or delete your account."
    - **"Your rights":** add "You can stop being shown in Who's going from your profile page."
    - Bump `policyDate` in `app/(legal)/studio.ts` (currently "22 October 2026").

15. **Terms.** `app/(legal)/terms/page.tsx` needs no change. Its "Your data" section defers to the Privacy Policy, and its "Changes" section covers policy updates. The in-app notice (step 12) is how members are told.

16. Run `pnpm lint` and `pnpm build`, then `graphify update .`.

## Acceptance criteria

- [ ] AC1: As a visible member on a class with 8 active visible bookings and capacity 12, the card shows "8 / 12", 5 avatars, "+3" and "Mint, Ploy and 6 others". The sheet titled "8 going" lists 8 rows, and Escape or a backdrop tap closes it.
- [ ] AC2: On a class with 6 bookings where 2 members are hidden, a third member sees 4 named rows and a final "2 others" row in the sheet. The page DOM (inspect and search) contains neither hidden member's name nor picture URL.
- [ ] AC3: When the viewer is booked, the line starts with "You" and the viewer's sheet row is first with a "You" badge. When the viewer has opted out, that row also shows "Hidden from others · Change", and "Change" opens `/profile#privacy`.
- [ ] AC4: As a guest (signed out, or LINE-signed-in but unregistered), the card shows only "8 going" and "8 / 12", with no avatars, names or button.
- [ ] AC5: An empty class shows "Be the first to book". Throttled loading shows skeleton circles. With the endpoint blocked, the card shows "Couldn't load who's going" and "Try again", and booking still works throughout.
- [ ] AC6: After the viewer books or cancels, the card updates without a reload.
- [ ] AC7: Turning the Profile toggle off persists across reloads, sets the DB `pictureUrl` to `NULL`, and removes the member from another member's sheet on that member's next load (the count is unchanged). Turning it back on restores their name, and in LINE their picture, without reopening the app.
- [ ] AC8: The toggle is reachable by keyboard, is announced as a switch with its on/off state, and reverts with an error message when the API fails.
- [ ] AC9: A member with `attendeeListNoticeAt = NULL` sees the notice modal on app open. "Got it" sets it and the modal never returns. "Don't show me" sets it and turns `showInAttendeeList` off. Dismissing the modal leaves the member hidden and shows the modal again next session.
- [ ] AC10: Guests and unregistered users never see the notice modal.
- [x] AC11: The registration form shows the Who's going notice above the terms checkbox, mentioning "LINE profile picture" only in LINE mode. (verified in code)
- [x] AC12: `/privacy` has a `#whos-going` section stating what is shown, to whom, why, the legal basis, how to opt out and what happens to the picture link. The LINE bullet mentions the picture link, and `policyDate` is updated. (verified in code)
- [x] AC13: The profile privacy note no longer says "only visible to you". (verified in code)
- [ ] AC14: With a keyboard, the member card can be focused (visible ring) and opened with Enter or Space. It is announced as "See who's going, 8 people", and the sheet as a dialog named "8 going".
- [ ] AC15: On a cold load in LINE, a member makes exactly one attendees request, after the member has loaded, and never sees the guest shape.
