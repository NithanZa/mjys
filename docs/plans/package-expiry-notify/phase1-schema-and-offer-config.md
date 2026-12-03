# Package Expiry Notifications

## Outcome

The database can store warning stages for each offer and each lot, and record which stages were sent:

- `PackageOffer.expiryWarningDays Int[]` holds the offer's warning lead days.
- `Package.expiryWarningDays Int[]` holds a copy taken when the lot is created.
- A new `PackageExpiryWarning` table holds one row per (lot, stage) that was claimed or sent.

Existing offers get the default formula. Existing lots get their offer's days. The seed writes the same defaults. Nothing reads these fields yet.

### Why a separate `PackageExpiryWarning` table

We considered two other designs:

- **A `Package.expiryWarningsSent Int[]` column.** Claiming would need an `updateMany` with `NOT has` plus `push`. Un-claiming means rewriting the array. One error column can't say which stage failed. A grouped push covers several lots, so it would also need several array updates to stay in step.
- **A table with a unique `(packageId, leadDays)`.** This is what we chose. Claiming is a plain insert. If two runs overlap, the second insert hits the unique key (Prisma `P2002`) and that run skips the member. Un-claiming deletes the rows. Each row keeps its own `sentAt` and `error`, the same pair as `Attendance.reminderSentAt` / `reminderError`. One `createManyAndReturn` claims every (lot, stage) in a member's grouped message in a single statement, so the claim is all-or-nothing.

Lead days are stored as positive integers, sorted descending (earliest warning first, e.g. `[15, 7]`).

## Step-by-step

1. Add a pure helper module, `lib/packages/expiry-warnings.ts`. It must not import Prisma, because the client Pricing page and tests also use it.
   - `defaultExpiryWarningDays(validityDays: number): number[]`
     - `first = Math.ceil(validityDays * 0.25)`;
     - if `first >= validityDays`, return `[]` (this only happens when `validityDays = 1`, where the formula would break the "smaller than validityDays" rule);
     - if `first >= 14`, return `[first, 7]`;
     - otherwise return `[first]`.
     - Expected results: 7 → `[2]`, 30 → `[8]`, 60 → `[15, 7]`, 120 → `[30, 7]`.
   - `parseExpiryWarningDays(input: unknown, validityDays: number): { ok: true; value: number[] } | { ok: false; error: string }`
     - The input must be an array of integers, each `>= 1` and `< validityDays`, with no duplicates.
     - On success, return the values sorted descending.
     - An empty array is valid and means "no warnings for this offer".
     - Phase 2 uses this function and phase 3 tests it.
2. Edit `prisma/schema.prisma`:
   - Add `expiryWarningDays Int[] @default([])` to `model PackageOffer`. Comment it: "Lead days before expiry for LINE expiry warnings, sorted descending. Copied onto each Package at creation."
   - Add `expiryWarningDays Int[] @default([])` and `expiryWarnings PackageExpiryWarning[]` to `model Package`. Comment it: "Snapshot of the offer's warning days when this lot was created. Editing the offer doesn't change it."
   - Add a new model:
     ```prisma
     // LINE expiry warning per (lot, stage). See lib/reminders/package-expiry.ts.
     // A row is the claim: sentAt is set when the send is claimed; error holds
     // LINE's reason when the push was rejected permanently (not retried).
     model PackageExpiryWarning {
       id        String   @id @default(cuid())
       packageId String
       leadDays  Int
       sentAt    DateTime @default(now())
       error     String?

       package Package @relation(fields: [packageId], references: [id], onDelete: Cascade)

       @@unique([packageId, leadDays])
     }
     ```
3. Create the migration with `pnpm exec prisma migrate dev --create-only --name add_package_expiry_warnings`. Run it against a local or dev database only, as `docs/deployment.md` says. Then add these backfill statements by hand to the end of the generated `migration.sql` (folder like `prisma/migrations/2026120xxxxxxx_add_package_expiry_warnings/`):
   ```sql
   -- Backfill offers with the default formula (see defaultExpiryWarningDays in lib/packages/expiry-warnings.ts).
   UPDATE "PackageOffer" SET "expiryWarningDays" = CASE
     WHEN CEIL("validityDays" * 0.25)::int >= "validityDays" THEN ARRAY[]::INTEGER[]
     WHEN CEIL("validityDays" * 0.25)::int >= 14 THEN ARRAY[CEIL("validityDays" * 0.25)::int, 7]
     ELSE ARRAY[CEIL("validityDays" * 0.25)::int]
   END;
   -- Copy each offer's days onto its existing lots.
   UPDATE "Package" p SET "expiryWarningDays" = o."expiryWarningDays"
   FROM "PackageOffer" o WHERE p."packageOfferId" = o."id";
   -- Launch floor: stages of usable lots whose due studio date is before the launch
   -- (migration) date count as handled, so the first run has no catch-up burst.
   -- Stages due on the launch date or later get no row and send normally.
   INSERT INTO "PackageExpiryWarning" ("id", "packageId", "leadDays", "sentAt", "error")
   SELECT gen_random_uuid()::text, p."id", d.lead, now(), 'skipped: before launch'
   FROM "Package" p, unnest(p."expiryWarningDays") AS d(lead)
   WHERE p."classesRemaining" > 0 AND p."expiresAt" >= now()
     AND ((p."expiresAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Bangkok')::date - d.lead)
         < (now() AT TIME ZONE 'Asia/Bangkok')::date;
   ```
   **Launch-floor convention.** A row with `error = 'skipped: before launch'` means the stage was never sent and never will be. Its `sentAt` is the migration time; we keep the column non-null rather than add a nullable special case. The planner and run loop already treat any existing row as handled (phase 3, rule 2), so they need no special code.

   **Stages due at launch send normally.** A stage due on the launch date itself, or the day after, gets no row. It sends on the first run, with the look-ahead as usual. Apply the prod migration on the same studio day the schedule is created (phase 5, steps 5–6). Otherwise stages that fall due between the migration and the first run are caught up on that run.
   Start the file with a one-line comment in the style of `20261201090000_add_attendance_reminder/migration.sql`.
4. Run `pnpm exec prisma generate` so `generated/prisma` includes the new fields and model.
5. Edit `prisma/seed.ts`: add `expiryWarningDays` to each entry in `PACKAGE_OFFERS`:
   - `pkg_walkin`: `[2]`
   - `pkg_5`: `[8]`
   - `pkg_10`: `[15, 7]`
   - `pkg_20`: `[30, 7]`

   Write them as literals so the seed stays a plain data file. The phase 3 tests check that these literals match `defaultExpiryWarningDays`. The `upsert` `update: pkg` branch then rewrites them on re-seed. The seed creates no `Package` rows, so nothing else changes there.
6. Run `pnpm exec tsc --noEmit` and `pnpm lint`. Adding columns with defaults keeps every existing `package.create` call compiling.

## Acceptance criteria

- [ ] AC1: `pnpm exec prisma migrate status` against the dev database shows the new migration applied. `\d "PackageExpiryWarning"` shows a unique index on `("packageId", "leadDays")` and an FK to `"Package"` with `ON DELETE CASCADE`.
- [ ] AC2: After migrating a copy of prod data, `SELECT "validityDays", "expiryWarningDays" FROM "PackageOffer"` returns `{2}` for 7, `{8}` for 30, `{15,7}` for 60 and `{30,7}` for 120. Any other `validityDays` value matches `defaultExpiryWarningDays`.
- [ ] AC3: After the migration, `SELECT count(*) FROM "Package" p JOIN "PackageOffer" o ON o.id = p."packageOfferId" WHERE p."expiryWarningDays" <> o."expiryWarningDays"` returns 0.
- [ ] AC4: `pnpm exec prisma db seed` on a fresh dev database creates the four offers with the warning days listed in step 5.
- [ ] AC5: `pnpm exec tsc --noEmit` and `pnpm lint` pass.
- [x] AC6: `lib/packages/expiry-warnings.ts` has no import from `@/lib/db` or `@/generated/prisma`.
- [ ] AC7: Run the migration on a dev database seeded with two usable lots: lot X with `[15, 7]` expiring 9 days after the migration date, and lot Y with `[8]` expiring 8 days after it. Afterwards:
  - X has exactly one row, `leadDays = 15`, with `error = 'skipped: before launch'`;
  - X has no row for stage 7;
  - Y has no row, because its stage is due on the launch date;
  - no row exists for any expired or used-up lot.
