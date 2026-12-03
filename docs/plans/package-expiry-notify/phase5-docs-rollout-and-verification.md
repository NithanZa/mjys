# Package Expiry Notifications

## Outcome

- The feature is documented, deployed to `www`, and running from a daily 10:00 QStash schedule.
- Before it was turned on, someone checked on a real phone that the Flex card renders and that its button opens the booking page in the MINI App.
- Whoever runs the rollout has seen how many members the first run will message, and has signed off on that number.

## Step-by-step

1. **Update `docs/deployment.md`.** Add a "Package expiry warnings" section after "Class reminders". It should cover:
   - What members get: one LINE Flex card a day at most, at 10:00 studio time, listing every lot with unused classes whose warning stage is due. A stage due tomorrow is sent along with today's.
   - Where the stages come from: each offer's `expiryWarningDays`, which staff edit in Admin > Pricing. They're copied onto each lot when it's created, so editing an offer only affects packages sold afterwards. The defaults: first warning `ceil(validityDays × 0.25)` days before expiry, and a second at 7 days when the first is 14 or more.
   - The logic, in `lib/reminders/package-expiry.ts` and `lib/reminders/package-expiry-plan.ts`.
   - The schedule: QStash schedule `package-expiry-warnings` (region eu-central-1) calls `POST https://www.mitrjourneyyogastudio.com/api/cron/package-expiry-warnings` daily at 10:00 Asia/Bangkok. Recreate it with `scripts/setup-package-expiry-schedule.ts`. Only `www` has the schedule, for the same reason as class reminders.
   - Tracking: one `PackageExpiryWarning` row per (lot, stage) sent. `error` records why LINE refused, for example the member isn't a friend of the OA or the monthly quota is used up. Rows with an error are not retried.
   - The "Book a class" button uses `https://miniapp.line.me/<NEXT_PUBLIC_LIFF_ID>/book`, so it follows each deployment's LIFF ID.
2. **Update the env docs.**
   - In `docs/deployment.md`'s env table, change the `LINE_MESSAGING_ACCESS_TOKEN`, `QSTASH_*` row to read "(no reminders or expiry warnings)" for dev/review.
   - Add a note that `NEXT_PUBLIC_LIFF_ID` is also read on the server to build the MINI App button link.
   - In `.env.example`, under the class-reminders block, add a comment that the same token and signing keys also serve `/api/cron/package-expiry-warnings` (daily at 10:00), and that `QSTASH_TOKEN` is also used by `scripts/setup-package-expiry-schedule.ts`.
   - No new environment variables are needed.
3. **Update `README.md`.** If its feature or docs list mentions class reminders, add one line for expiry warnings next to it.
4. **Preview the first run on launch day.** The launch floor (phase 1) marks every stage due before the launch date as handled, so the first run only sends stages due on the launch date itself, plus the look-ahead. Run this read-only query against prod on the launch day, before or after the migration. Its count is the number of members the first run will message:
   ```sql
   -- Lots usable now with a warning stage due exactly today (studio date): what the first run sends.
   -- Stages due earlier are covered by the launch floor. The look-ahead only adds lots for
   -- members already counted, so it doesn't change the member count.
   SELECT count(DISTINCT p."memberId") AS members, count(DISTINCT p.id) AS lots
   FROM "Package" p, unnest(p."expiryWarningDays") AS d(lead)
   WHERE p."classesRemaining" > 0 AND p."expiresAt" >= now()
     AND ((p."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bangkok')::date - lead)
         = (now() AT TIME ZONE 'Asia/Bangkok')::date;
   ```
   It should be about one day's normal volume. Compare it with the OA's remaining monthly message quota in LINE Official Account Manager, and write the number in the PR. No further sign-off is needed, because the catch-up question is resolved (see "Resolved decisions" below).
5. **Roll out.**
   1. Apply the phase 1 migration to `mjys-dev`, then prod, with `pnpm exec prisma migrate deploy`. Run `pnpm exec prisma migrate status` first, following `docs/deployment.md` "Database changes". Apply it to prod on the same studio day as step 6. The launch floor is set by the migration date, so any stage that falls due between the migration and the first run would be caught up on that run.
   2. Merge to `master`, so `www` deploys, then bring `dev` and `review` back in line.
   3. In Admin > Pricing on `www`, check that every offer shows the expected warning days.
6. **Turn it on.** Run `pnpm dotenv -e .env.local -- tsx scripts/setup-package-expiry-schedule.ts https://www.mitrjourneyyogastudio.com`. Then check in the Upstash console that the `package-expiry-warnings` schedule shows the right cron and destination.
7. **Verify by hand on a phone** (staff test account on `www`, friend of the OA):
   1. In Admin, grant the test member a package. Then run `UPDATE "Package" SET "expiresAt" = now() + interval '8 days' WHERE id = '<lot>'` on that lot only, so a stage is due today. For a Walk-in lot with `[2]`, use `+ interval '2 days'`.
   2. Use the Upstash console's "Run now" on the schedule. Check that one Flex card arrives with the right count and date, and that "Book a class" opens `/book` inside the MINI App.
   3. Run it again. Check that no second card arrives and the response has `sent: 0`.
   4. Check that the `PackageExpiryWarning` row exists with `error IS NULL`.
   5. Put the test lot back, or delete it.
8. **Watch the first scheduled run.** The next day, check the QStash logs for `200` and look at the response summary. Then query `SELECT error, count(*) FROM "PackageExpiryWarning" WHERE error IS NOT NULL AND error <> 'skipped: before launch' GROUP BY 1`. The launch-floor rows are expected, so the query leaves them out.

## Resolved decisions

- **Q1. First-run catch-up burst. Decided: no burst.**
  - The phase 1 migration inserts a `PackageExpiryWarning` row with `error = 'skipped: before launch'` for every stage of a usable lot whose due studio date is before the launch (migration) date. The planner and run loop treat these rows as handled (phase 3, rule 2).
  - A stage due on the launch date, or the day after, has no such row and sends normally on the first run, with the look-ahead as usual.
  - Step 4 measures that first run.

## Open questions (not decided by this plan)

- **Q2. `validityDays = 1`.** The formula gives `ceil(0.25) = 1`, which breaks "each smaller than `validityDays`". The plan returns `[]` (no warning) in that case. Confirm that's acceptable, or relax the rule to `<=` for this case.
- **Q3 (resolved): Profile banner.** The owner chose to align it: phase 2, step 6, shows the banner from the lot's largest warning stage. The admin "expiring" risk status in `app/api/admin/members/route.ts` stays at 7 days.
- **Q4. Quota exhaustion is permanent.** As with class reminders, a `429 monthly limit` response is recorded as an error and never retried. Warnings refused while the quota is used up are lost, not delayed. Should expiry warnings treat that case as retryable?
- **Q5. Look-ahead shortens short notices.** When a Walk-in's 2-day stage is pulled into the previous day's push, the member is warned 3 days ahead. That follows decision 5, but it's worth knowing.
- **Q6. MINI App deep-link path.** The button relies on `https://miniapp.line.me/<liffId>/book` passing `/book` through to the endpoint URL. Step 7 confirms this on a phone. If it fails, the fallback is `https://liff.line.me/<liffId>/book`. Choosing between them depends on the phone test.

## Acceptance criteria

- [x] AC1: `docs/deployment.md` has a "Package expiry warnings" section covering the schedule, the setup script, the tracking table and the `www`-only rule. The env table says dev/review send neither reminders nor expiry warnings.
- [x] AC2: `.env.example` mentions `/api/cron/package-expiry-warnings` and `scripts/setup-package-expiry-schedule.ts` in the class-reminders block.
- [ ] AC3: The PR description records the step 4 preview count, taken on launch day. After the prod migration, `SELECT count(*) FROM "PackageExpiryWarning" WHERE error = 'skipped: before launch'` is recorded too. The first run's `members` count is no greater than the step 4 count, plus any lots created between the query and the run.
- [ ] AC4: `pnpm exec prisma migrate status` reports no pending migrations on prod after rollout.
- [ ] AC5: The Upstash console lists `package-expiry-warnings` with destination `https://www.mitrjourneyyogastudio.com/api/cron/package-expiry-warnings` and a 10:00 Asia/Bangkok cron. No such schedule exists for `dev` or `review`.
- [ ] AC6: The phone check in step 7 passes: one card arrives with the correct count and date, the button opens `/book` in the MINI App, and a second run sends nothing.
- [ ] AC7: The first scheduled run returns HTTP 200 in the QStash logs, with `sent + failed + retryLater + skipped` equal to `members`.
