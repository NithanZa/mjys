# Who's Going

## Outcome

`Member` gains three fields:
- `pictureUrl`: the LINE profile picture URL, stored only so other members can see it in the "Who's going" list;
- `showInAttendeeList`: the opt-out;
- `attendeeListNoticeAt`: when the member was told about the list.

The picture URL is written server-side from the verified LINE ID token on every session exchange and right after signup, and only while the member is shown in the list. Only `https://profile.line-scdn.net/...` URLs are stored. Deleting an account removes the URL with the row. `Avatar` falls back to initials when there is no picture or it fails to load, and `next/image` is allowed to load LINE profile pictures.

Members in standalone mode (email/password, `lineUserId` starting with `sa_`) have no LINE picture and always show initials.

## Step-by-step

1. **Schema.** In `prisma/schema.prisma`, add these fields to `model Member` after `displayName`:
   ```prisma
   // LINE profile picture URL. Used only for the class "Who's going" list.
   // Refreshed on session exchange while showInAttendeeList is true; cleared on opt-out.
   pictureUrl           String?
   // Opt-out for the "Who's going" list (PDPA right to object). See docs/plans/whos-going.
   showInAttendeeList   Boolean   @default(true)
   // When the member was shown the "Who's going" notice (registration or one-time notice).
   // Until it is set, the member is never shown to others, whatever showInAttendeeList says.
   attendeeListNoticeAt DateTime?
   ```
   Create the migration with `pnpm exec prisma migrate dev --name add_member_attendee_list`, following `docs/deployment.md` and the existing naming (e.g. `prisma/migrations/20261201090000_add_attendance_reminder`). Existing rows get `pictureUrl = NULL`, `showInAttendeeList = true` and `attendeeListNoticeAt = NULL`. Because of the notice rule, no existing member appears by name until they have seen the notice (phase 3).

2. **Default (owner sign-off needed).** The plan recommends **on by default, gated on notice, with a one-tap opt-out**, rather than opt-in.
   - **Basis.** Showing a first name and picture to other signed-in members of the same class isn't needed to deliver bookings, so contract (PDPA s.24(3)) doesn't cover it. It fits legitimate interest (s.24(5)): it serves a small studio community, the data is minimal (first name and the picture the member already shows across LINE), and the audience is limited to signed-in members viewing the same class. That basis requires a clear notice before processing and an easy right to object, which is what `attendeeListNoticeAt` and `showInAttendeeList` provide.
   - **Why the notice gate.** Existing members joined under a policy that didn't mention this, and the profile page currently tells them their class history is "only visible to you". So nobody is shown until they have seen the notice.
   - **Opt-in alternative.** Default `showInAttendeeList` to `false` and turn it on only from the notice's "Show me" button. This is safer legally, but the list would start nearly empty.
   - **Flipping the default.** If the owner picks opt-in, change the default in this migration and the notice buttons in phase 3, and nothing else.

3. **URL validator.** Create `lib/line/picture-url.ts` with no Prisma or Next imports, so it can be unit tested:
   - `export const LINE_PICTURE_HOST = "profile.line-scdn.net";`
   - `export function normalizeLinePictureUrl(raw: unknown): string | null`. It returns the URL string only when `raw` is a string under 2048 chars, parses with `new URL`, has `protocol === "https:"` and `hostname === LINE_PICTURE_HOST`, and has no username, password or port. Otherwise it returns `null`.
   - Before you ship, check the host against real tokens from the dev channel. If LINE uses another `*.line-scdn.net` host, add it here **and** in `next.config.ts` (step 7). The two lists must match.

4. **Expose the claim.** In `lib/line/verify-id-token.ts`, `LineVerifySuccessResponse` already declares `picture?: string`. Add `pictureUrl?: string` to the return type of `verifyLineIdToken` and return `pictureUrl: data.picture`.

5. **Refresh on session exchange, only for opted-in members.** In `app/api/auth/line-session/route.ts` `POST`, after `claims` is verified:
   ```ts
   const pictureUrl = normalizeLinePictureUrl(claims.pictureUrl);
   try {
       await prisma.member.updateMany({
           where: {
               lineUserId: claims.lineUserId,
               showInAttendeeList: true,
               OR: [{ pictureUrl: null }, { pictureUrl: { not: pictureUrl } }],
           },
           data: { pictureUrl },
       });
   } catch (error) {
       console.error("[api-line-session] Failed to sync LINE picture:", error);
   }
   ```
   - Use `updateMany`, which is a no-op when there's no `Member` row: an unregistered user, or an account that was deleted while its LINE cookie lives on.
   - `showInAttendeeList: true` means a member who opted out never has their picture stored again (purpose limitation).
   - A failed write never fails the login.
   - This runs whenever `LiffProvider` (`lib/liff/provider.tsx`) calls `startServerSession` (`lib/liff/auth.ts`) with a token that hasn't expired, which is on every app open.

6. **Capture at signup.** `POST /api/members` (`app/api/members/route.ts`) authenticates by cookie and has no ID token. In `register` in `lib/profile/use-member.ts`, which already has `liff` from `useLiff()`, call `void startServerSession(liff)` right after `setMember(data.member)`, when `!isStandaloneMode && liff`. Step 5 then writes the picture. If the cached token is too old, the picture arrives on the next app open. No client-supplied picture URL is accepted anywhere.

7. **Record the notice at registration.** Phase 3 adds the "Who's going" notice next to the terms checkbox in `components/profile/RegistrationForm.tsx`. In `POST /api/members`, set `attendeeListNoticeAt: new Date()` in both `prisma.member.create` calls (the standalone path and the LINE path). Members who register after this change have seen the notice. Don't add any other field to `RegistrationSchema`.

8. **Allow the image host.** In `next.config.ts`, add `{ protocol: "https", hostname: "profile.line-scdn.net" }` to `images.remotePatterns` (`node_modules/next/dist/docs/01-app/03-api-reference/02-components/image.md`, `remotePatterns`). Pictures then go through the image optimizer, so viewers' browsers fetch them from our host, not from LINE. One side effect: the optimizer keeps a resized copy for `minimumCacheTTL` (4 hours by default) or the upstream max-age, whichever is longer. The privacy text in phase 3 says so.

9. **Initials fallback on load failure.** In `components/ui/Avatar.tsx`:
   - Add `"use client"`. `onError` requires a client component; server components such as `app/(shell)/instructors/[slug]/page.tsx` can still render it.
   - Keep `const [failedSrc, setFailedSrc] = useState<string | null>(null)`. Render `<Image>` only when `src && src !== failedSrc`, with `onError={() => setFailedSrc(src)}`. Otherwise render the initials `<span>`.
   - Add `decorative?: boolean`. When it's true, render `aria-hidden` on the wrapper and use `alt=""`.

10. **Account deletion.** `DELETE /api/members/me` (`app/api/members/me/route.ts`, called by `deleteAccount` in `lib/profile/use-member.ts` from the Danger Zone card in `app/(shell)/profile/page.tsx`) already runs `prisma.member.delete`. That removes `pictureUrl`, `showInAttendeeList` and `attendeeListNoticeAt` with the row, and `Attendance` rows cascade, so the member drops out of every list. No code change is needed. Phase 4 verifies that a later app open with the leftover `mjys_line_sid` cookie doesn't recreate anything; step 5's `updateMany` matches no row.

11. **Client type.** Add `pictureUrl: string | null; showInAttendeeList: boolean; attendeeListNoticeAt: string | null;` to the `Member` interface in `lib/profile/use-member.ts`.

12. Run `pnpm lint` and `pnpm build`, then `graphify update .`.

## Acceptance criteria

- [ ] AC1: The migration adds only `"pictureUrl" TEXT NULL`, `"showInAttendeeList" BOOLEAN NOT NULL DEFAULT true` and `"attendeeListNoticeAt" TIMESTAMP(3) NULL` to `"Member"`, and `pnpm exec prisma migrate status` reports no drift.
- [ ] AC2: After migrating a copy of production data, every existing member has `attendeeListNoticeAt IS NULL`.
- [x] AC3: `normalizeLinePictureUrl` returns the input for `https://profile.line-scdn.net/abc`, and returns `null` for `http://profile.line-scdn.net/abc`, `https://evil.com/x`, `https://profile.line-scdn.net.evil.com/x`, `https://u:p@profile.line-scdn.net/x`, `""`, `undefined` and `42`. (unit tests in `lib/line/picture-url.test.ts`)
- [ ] AC4: Opening the app in LINE as a member with `showInAttendeeList = true` and `pictureUrl IS NULL` sets `pictureUrl` to their LINE picture.
- [ ] AC5: Opening the app as a member with `showInAttendeeList = false` leaves `pictureUrl` `NULL`.
- [ ] AC6: Opening the app as a signed-in LINE user without a `Member` row returns `200 { ok: true }` and creates no row.
- [ ] AC7: If the picture write throws, `POST /api/auth/line-session` still returns `200` and sets the cookie.
- [ ] AC8: A newly registered member (LINE or standalone) has `attendeeListNoticeAt` set, and in LINE mode has `pictureUrl` set without reopening the app when the token is fresh.
- [x] AC9: `POST /api/members` ignores `pictureUrl`, `showInAttendeeList` and `attendeeListNoticeAt` in the request body. (verified in code: `RegistrationSchema` strips unknown keys and both `create` calls list fields explicitly)
- [ ] AC10: After `DELETE /api/members/me`, no `Member` row exists for that `lineUserId`, and opening the app again with the old cookie doesn't recreate one or store a picture.
- [ ] AC11: An `Avatar` with `src="https://profile.line-scdn.net/does-not-exist"` shows initials after the load error.
- [ ] AC12: `pnpm lint` and `pnpm build` pass.
