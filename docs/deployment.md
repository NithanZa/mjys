# Deployment and environments

Last updated 2 December 2026.

The app runs as a LINE MINI App. A MINI App channel has three internal channels:
Developing, Review and Published. Each has its own LIFF ID, channel ID and endpoint URL,
so each gets its own deployment.

## Environments

| | Published (live) | Review | Developing |
|---|---|---|---|
| Domain | `www.mitrjourneyyogastudio.com` (apex redirects here) | `review.mitrjourneyyogastudio.com` | `dev.mitrjourneyyogastudio.com` |
| Git branch | `master` | `review` | `dev` |
| Vercel project | `mjys` | `mjys-review` | `mjys-dev` |
| LIFF ID | `2010065171-UAFYjWRq` | `2010065170-fs3PQaCX` | `2010065168-4BqiVqyW` |
| LINE channel ID | `2010065171` | `2010065170` | `2010065168` |
| MINI App link | `https://miniapp.line.me/2010065171-UAFYjWRq` | `https://miniapp.line.me/2010065170-fs3PQaCX` | `https://miniapp.line.me/2010065168-4BqiVqyW` |
| Database | Supabase prod (ap-southeast-1) | Supabase `mjys-dev` (ap-southeast-1) | Supabase `mjys-dev` (ap-southeast-1) |

- All three Vercel projects live in team `nithans-projects-f7d2ebe2` (Hobby plan) and
  build from the GitHub repo `NithanZa/mjys`.
- Each project's **production branch** is its own branch. Its custom domain is
  therefore public, while Vercel login protection covers its other preview URLs.
- `mjys-dev` and `mjys-review` have an **Ignored Build Step**
  (`[ "$VERCEL_GIT_COMMIT_REF" != "dev" ]`, or `"review"`), so pushes to other branches
  don't build there.
- Feature branches still get preview builds in `mjys`. Those use the **prod** database
  and stay behind the Vercel login.
- The LINE MINI App channel sits under the same LINE provider as the old LINE Login
  channel. LINE user IDs are issued per provider, so this keeps every existing
  `Member.lineUserId` valid. The `@946twiod` / MitrJourney Official Account is linked
  to it.

## Environment variables

Every variable is explained in `.env.example`. How they're set per project:

| Variable | `mjys` (www) | `mjys-dev` / `mjys-review` |
|---|---|---|
| `NEXT_PUBLIC_LIFF_ID`, `LINE_CHANNEL_ID` | Published channel | That project's channel |
| `NEXT_PUBLIC_STANDALONE_MODE` | `false` | `false` |
| `DATABASE_URL`, `DIRECT_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SECRET_KEY` | prod | `mjys-dev` |
| `QR_SIGNING_SECRET` | its own | its own, one per project |
| `ADMIN_PASSPHRASE` | its own | Same as the local `.env.local` |
| `UPSTASH_REDIS_REST_URL` / `_TOKEN` | shared | shared (rate-limit counters add up across sites) |
| `NEXT_PUBLIC_SITE_URL` | `https://www.mitrjourneyyogastudio.com/` | that project's domain |
| `LINE_MESSAGING_ACCESS_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` | set | not set (no reminders or expiry warnings) |

`NEXT_PUBLIC_*` values are compiled into the build, so changing one needs a redeploy.
`NEXT_PUBLIC_LIFF_ID` is also read on the server, to build the MINI App link on the
expiry warning's "Book a class" button.
Values marked sensitive in Vercel can't be read back.

## Releasing a change

1. Open a PR into `master`.
2. To try it on a phone first, push the branch to `dev`:
   `git push origin <branch>:dev`. Then open the Developing MINI App link.
3. Merge the PR. `www` deploys automatically.
4. Bring `dev` and `review` back in line with `master`:
   `git push origin origin/master:refs/heads/dev origin/master:refs/heads/review`.

Vercel doesn't rebuild a commit it has already built for that project. To force a
rebuild, redeploy from the Vercel dashboard or API.

## Database changes

1. Add a migration with `pnpm exec prisma migrate dev` against a local or dev database.
2. Apply it to `mjys-dev`, then to prod, with `pnpm exec prisma migrate deploy` and
   that database's `DIRECT_URL` and `DATABASE_URL` set as environment variables.
   Environment variables win over `.env.local`, which points at prod.
3. Check first with `pnpm exec prisma migrate status`. It also shows which database
   you're connected to: pending migrations on a database you thought was current mean
   you're on the wrong one.

Never run the seed against prod. It deletes every class occurrence.

## Class reminders

Members get a LINE push from the MitrJourney Official Account before each booked class:
5 hours before, or at 21:00 the evening before for classes starting before noon. It says when
free cancellation ends (3 hours before class), if cancelling would give the class back.
The logic is in `lib/reminders/class-reminder.ts` and `lib/reminders/class-reminder-plan.ts`.

- An Upstash QStash schedule (`class-reminders`, region eu-central-1) calls
  `POST https://www.mitrjourneyyogastudio.com/api/cron/class-reminders` every 15 minutes.
  Recreate it with `scripts/setup-reminder-schedule.ts`.
- Only `www` has a schedule. Dev and review use the same LINE account, so a schedule
  there would message people from test data.
- `Attendance.reminderSentAt` records when a reminder went out. `Attendance.reminderError`
  records why LINE refused one, usually because the member hasn't added the account as a
  friend, or the monthly message quota is used up.

## Attendance messages

After each class, every member with "Studio admin on LINE" switched on (Admin > Members)
gets a LINE card linking to `/staff/attendance`, unless everyone booked was already
scanned in. Classes still unfinished at 21:00 studio time are listed in one follow-up;
a class ending after 21:00 goes in the next evening's. Anyone unmarked 72 hours after
class counts as attended, and admins can change any mark for 7 days after class.

- Timing rules are in `lib/attendance/plan.ts`, sending in `lib/attendance/notify.ts`.
  `lib/attendance/mark.ts` is the only code that records an outcome; the QR scanner uses it too.
- An Upstash QStash schedule (`attendance-checks`) calls
  `POST https://www.mitrjourneyyogastudio.com/api/cron/attendance-checks` every 15 minutes.
  Create it with `scripts/setup-attendance-schedule.ts`. Only `www` should have one.
- Nothing is sent or auto-marked while no member is an admin. Classes admins were never
  asked about are left alone, so history from before launch doesn't change.
- `Attendance.markedBy` is `scanner`, `auto` or the admin's member ID.

## Package expiry warnings

Members with unused classes get at most one LINE Flex card a day, at 10:00 studio time,
listing every lot whose warning stage is due. A stage due tomorrow is sent along with
today's, so the member isn't messaged two days running. The card's "Book a class" button
opens `https://miniapp.line.me/<NEXT_PUBLIC_LIFF_ID>/book`, so it follows each
deployment's LIFF ID.

- The stages come from each offer's `expiryWarningDays`, which staff edit in
  Admin > Pricing. They're copied onto each lot (`Package.expiryWarningDays`) when it's
  created, so editing an offer only affects packages sold afterwards. The default is a
  first warning `ceil(validityDays × 0.25)` days before expiry, plus a second at 7 days
  when the first is 14 or more (7 → 2, 30 → 8, 60 → 15 and 7, 120 → 30 and 7).
- The logic is in `lib/reminders/package-expiry.ts` (load, claim, push, record) and
  `lib/reminders/package-expiry-plan.ts` (which stages are due, and the message).
- An Upstash QStash schedule (`package-expiry-warnings`, region eu-central-1) calls
  `POST https://www.mitrjourneyyogastudio.com/api/cron/package-expiry-warnings` daily at
  10:00 Asia/Bangkok. Recreate it with `scripts/setup-package-expiry-schedule.ts`.
- Only `www` has a schedule, for the same reason as class reminders.
- `PackageExpiryWarning` has one row per (lot, stage) sent. `error` records why LINE
  refused, for example the member isn't a friend of the OA or the monthly quota is used
  up. Rows with an error are not retried. Rows with `error = 'skipped: before launch'`
  were inserted by the migration for stages already past at launch; they were never sent.

## Who's going

Class pages list who is booked. Members see the first name and LINE profile picture of
other members who are shown; guests only see a count. The rules are in
`lib/attendees/shape.ts`, and the plan is in `docs/plans/whos-going/`.

- **Release order.** Apply `20261203090000_add_member_attendee_list` (after
  `20261202090000_add_package_expiry_warnings`) to `mjys-dev`, then prod, before the code
  deploys. The privacy policy update ships in the same deploy as the feature.
- **Image host.** `next.config.ts` allows `profile.line-scdn.net` in
  `images.remotePatterns`. It must match `LINE_PICTURE_HOST` in `lib/line/picture-url.ts`.
  If real tokens carry another `*.line-scdn.net` host, add it in both places.
- **LIFF scopes.** The `picture` claim is only in the ID token with the `openid` and
  `profile` scopes. Check both are on for every channel ID in `LINE_CHANNEL_ID`.
- **Who is shown.** A member is shown only when `showInAttendeeList` is true and
  `attendeeListNoticeAt` is set. Existing members have no notice date until they tap a
  button on the one-time notice, so they count only as "others" until then. New members
  see the notice on the registration form and are shown at once.
- **Picture link.** `Member.pictureUrl` is refreshed on each LINE session exchange while
  the member is shown, and cleared when they opt out from Profile.

## Supabase Storage

The app uses three buckets: `slips` (private, payment slips), `avatars` and `banners`.
Neither migrations nor the seed create them. A new Supabase project, `mjys-dev`
included, needs them created by hand in the Supabase dashboard, with the same
public/private settings as prod. Otherwise slip and image uploads fail there.

## LINE console settings

For each internal channel in the LINE Developers Console:

- **Endpoint URL:** that channel's domain from the table above.
- **Privacy policy URL** (`/privacy`) and **Terms of use URL** (`/terms`) in Basic
  settings.
- **Add friend option:** linked to the MitrJourney Official Account. Turn on the prompt
  so it shows on the consent screen.
- **Channel icon:** this is what LINE shows for the app. LINE doesn't use the site
  favicon.

## Status of the MINI App launch

Done:
- Readiness work: LIFF 2.31.2, session cookies, guest browsing, privacy and terms pages.
- All three channels deployed.
- Tested on a phone.
- Lighthouse performance 77 on `www` (LINE needs at least 50).
- LINE's loading spinner.

Open:
- Verified status needs certified-provider status from LINE Thailand. That requires a
  registered company whose name matches the provider name. Without it the app works
  fully, but it doesn't appear in LINE search and can't send service messages.

`docs/line-mini-app-readiness.html` has the original assessment, from 22 October 2026,
with LINE's rules and sources.
