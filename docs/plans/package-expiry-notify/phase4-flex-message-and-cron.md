# Package Expiry Notifications

## Outcome

A QStash-verified route, `POST /api/cron/package-expiry-warnings`, runs the planner from phase 3 and handles each member in turn:

1. claims all of the member's items in one insert;
2. sends one LINE Flex card listing their expiring lots, with a "Book a class" button that opens `/book` in the MINI App;
3. records the outcome the same way class reminders do.

A setup script creates a daily QStash schedule for 10:00 studio time, for `www` only.

## Step-by-step

1. **Add Flex support to `LineMessage`** in `lib/line/messaging.ts`:
   ```ts
   // Minimal Flex typing: we only build bubbles; LINE validates the rest.
   export type FlexBubble = { type: "bubble"; [key: string]: unknown };
   export type LineMessage =
       | { type: "text"; text: string }
       | { type: "flex"; altText: string; contents: FlexBubble };
   ```
   - Don't add `@line/bot-sdk`.
   - `pushMessage` already serialises `messages` as given, so its body needs no change.
   - Add `miniAppUrl(path: string): string`. It returns `https://miniapp.line.me/${NEXT_PUBLIC_LIFF_ID}${path}` and throws if `NEXT_PUBLIC_LIFF_ID` is unset.
   - On `www`, that ID is the Published channel ID `2010065171-UAFYjWRq`, per the environment table in `docs/deployment.md`. So the button URL is `https://miniapp.line.me/2010065171-UAFYjWRq/book`.
   - The LIFF endpoint URL is the domain root, so `/book` resolves to `app/(shell)/book/page.tsx`.
2. **Build the message** with `buildExpiryWarningMessage(lots, bookUrl): LineMessage` in `lib/reminders/package-expiry-plan.ts`. Keep it pure so it can be tested, and pass in `bookUrl`.
   - Add a date helper `formatDayMonth(date)` to `lib/dates.ts`, using `"d MMM"` in `STUDIO_TZ` (e.g. "9 Dec").
   - Copy is in English, matching `reminderText` in `lib/reminders/class-reminder.ts`. The repo has no Thai copy convention for LINE messages.
   - For **one lot**:
     - header "⏳ Classes expiring soon";
     - headline `"{n} classes expire on {d MMM}"` (`"1 class expires on …"` when `n === 1`);
     - body "Book a class before then so they don't go to waste. 🐯";
     - footer: a primary button with label "Book a class" and action `{ type: "uri", uri: bookUrl }`. Use the studio orange `#dc7a3d` (`--color-primary-600` in `app/globals.css`).
     - `altText` is the same as the headline.
   - For **several lots**:
     - headline "Your classes expire soon";
     - one row per lot in `expiresAt` order, e.g. `"3 classes · 9 Dec"` and `"10 classes · 16 Dec"`;
     - the same body and button;
     - `altText` like `"Classes expiring: 3 on 9 Dec, 10 on 16 Dec"`, cut to 400 characters (LINE's limit).
   - `n` is the lot's `classesRemaining` at send time.
3. **Write the run loop** in `lib/reminders/package-expiry.ts`, modelled on `sendDueClassReminders`:
   ```ts
   export type ExpiryWarningRunSummary = {
       members: number; items: number; sent: number; failed: number; retryLater: number; skipped: number;
   };
   export async function sendDuePackageExpiryWarnings(now = new Date()): Promise<ExpiryWarningRunSummary>
   ```
   1. Load the candidate lots with `prisma.package.findMany`:
      - `where: { ...usableLotsWhere(now), NOT: { expiryWarningDays: { isEmpty: true } } }`;
      - select `id, memberId, classesRemaining, expiresAt, createdAt, expiryWarningDays`, `expiryWarnings: { select: { leadDays: true } }` and `member: { select: { lineUserId: true } }`.

      There's no upper date bound, because lead days have no cap. The studio's set of usable lots is small.
   2. Map the lots to `ExpiryLot` (`sentLeadDays` comes from `expiryWarnings`) and call `planExpiryWarnings(lots, now)`.
   3. For each batch, **claim** first. Call `prisma.packageExpiryWarning.createManyAndReturn({ data: items.map(i => ({ packageId: i.packageId, leadDays: i.leadDays, sentAt: now })), select: { id: true } })`.
      - It's one statement, so either every item is claimed or none is.
      - On a `P2002` unique violation (another run already claimed it), increment `skipped` and `continue`. Check it the way `app/api/members/route.ts` does: `error.code === "P2002"`.
   4. **Push** with `pushMessage(lineUserId, [buildExpiryWarningMessage(batch.lots, miniAppUrl("/book"))], retryKeyFor(...))`.
      - The retry key seed is `` `package-expiry:${memberId}:${sortedItemKeys}` ``, where `sortedItemKeys` is `"packageId/leadDays"` joined by `,`.
      - Leave the date out of the seed. Then a retry of the same item set within LINE's 24-hour window can't deliver twice, even across QStash retries or a next-day catch-up.
   5. **Record the outcome:**
      - `ok`: increment `sent`.
      - `retryable`: increment `retryLater` and `deleteMany({ where: { id: { in: claimedIds } } })` to un-claim. The next run (a QStash retry or tomorrow's run) catches up through the "due today or earlier" rule.
      - Permanent failure: increment `failed`, run `updateMany({ where: { id: { in: claimedIds } }, data: { error: result.error } })`, and log `console.warn("[package-expiry] push failed for member …")`. As with `Attendance.reminderError`, these rows are never retried.
4. **Share the QStash check.** Move the signature check from `app/api/cron/class-reminders/route.ts` into `lib/qstash/verify.ts`:
   ```ts
   export async function verifyQStashRequest(request: NextRequest, tag: string): Promise<NextResponse | null>
   ```
   It returns `500` when the keys are missing, `401` when the signature is invalid, and `null` when the request is valid. Use it in both cron routes so they stay identical. Class reminder behaviour must not change.
5. **Add the cron route** `app/api/cron/package-expiry-warnings/route.ts`.
   - Copy the shape of the class-reminders route:
     - `export const dynamic = "force-dynamic"`;
     - `POST(request: NextRequest)`;
     - verify, then `sendDuePackageExpiryWarnings()`;
     - return the JSON summary, or `500` with a logged `[package-expiry]` error.
   - Before writing it, check `node_modules/next/dist/docs/01-app/01-getting-started/15-route-handlers.md`: POST handlers aren't cached and `params` is a Promise. This route has no params.
   - `proxy.ts` only matches `/admin` and `/api/admin`, so no change is needed there.
6. **Add the schedule script** `scripts/setup-package-expiry-schedule.ts`. Copy `scripts/setup-reminder-schedule.ts` (same URL and `QSTASH_TOKEN` guards), with these values:
   - `scheduleId: "package-expiry-warnings"`;
   - `destination: ${siteUrl}/api/cron/package-expiry-warnings`;
   - `cron: "CRON_TZ=Asia/Bangkok 0 10 * * *"` (QStash supports a `CRON_TZ=` prefix). If the installed `@upstash/qstash@2.8.4` rejects it, use `"0 3 * * *"` in UTC, since Bangkok has no DST, and comment why;
   - `method: "POST"`;
   - `retries: 3`. Unlike the 15-minute class reminder there's no near-term next run, and the claim rows make a rerun safe.

   The header comment gives the run command: `pnpm dotenv -e .env.local -- tsx scripts/setup-package-expiry-schedule.ts https://www.mitrjourneyyogastudio.com`. It also warns that the script is for `www` only.
7. **Add tests** to `lib/reminders/package-expiry-plan.test.ts` for `buildExpiryWarningMessage`:
   - the single-lot headline and `altText` text for `n = 1` and `n = 3`;
   - the multi-lot row order;
   - the button `action.uri` equals the given `bookUrl`;
   - `altText.length <= 400` for 30 lots.

## Acceptance criteria

- [x] AC1: `POST /api/cron/package-expiry-warnings` without an `upstash-signature` header returns `401`. With the QStash keys unset, it returns `500`. Calling `/api/cron/class-reminders` the same way gives the same codes as before the refactor.
- [x] AC2: `pnpm test` passes, including the new message-builder tests.
- [ ] AC3: On `dev`, with a test member who has added the OA as a friend, a temporary `LINE_MESSAGING_ACCESS_TOKEN`, and a lot whose stage is due today, a local call to `sendDuePackageExpiryWarnings()` (e.g. through a `tsx` one-off) delivers one Flex card. It shows the right count and date, and its button opens `/book` in the MINI App. Running it again sends nothing and returns `sent: 0`.
- [ ] AC4: With two due lots for one member, exactly one push arrives with two rows, and two `PackageExpiryWarning` rows exist with the same `sentAt`.
- [ ] AC5: In a dev run where `pushMessage` returns `{ ok: false, retryable: true }` (forced by temporarily pointing `PUSH_URL` at a host that refuses connections, which gives a network error), the claimed rows are deleted. A permanent failure (a member whose `lineUserId` is not a real LINE user → 400) leaves rows with `error` set, and the next run doesn't resend them.
- [x] AC6: `scripts/setup-package-expiry-schedule.ts` refuses a non-https URL and a missing `QSTASH_TOKEN`, with the same messages as the class-reminder script.
- [ ] AC7: `pnpm exec tsc --noEmit`, `pnpm lint` and `pnpm build` pass.
