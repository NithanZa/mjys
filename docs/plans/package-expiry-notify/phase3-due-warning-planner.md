# Package Expiry Notifications

## Outcome

A pure function, `planExpiryWarnings`, takes lots and the current time. For each member it returns which (lot, stage) pairs to claim and send today, applying these rules:

- studio-calendar-day due dates;
- catch-up of missed days;
- the stale-stage skip;
- one push per member;
- a one-day look-ahead.

The repo had no test runner. This phase adds the smallest setup that works, Node's built-in `node:test` run through `tsx`, which is already a dev dependency. Unit tests cover the planner and the phase 1 offer helpers.

## Rules the planner implements

All dates are **studio calendar dates** (`STUDIO_TZ`, Asia/Bangkok) written as `yyyy-MM-dd` keys:

- `today = key(now)` and `tomorrow = today + 1`.
- `expiryDate = key(lot.expiresAt)` and `createdDate = key(lot.createdAt)`.
- A stage with lead `N` is **due** on `expiryDate - N`.

The rules, applied in order:

1. **Lot eligibility.** Consider a lot only if `classesRemaining > 0` and `expiresAt >= now`, the same test as `usableLotsWhere(now)`. Expired or used-up lots never get a warning, even for an unsent stage.
2. **Already sent.** A stage with a `PackageExpiryWarning` row is done, whether it succeeded, recorded an `error`, or was marked `'skipped: before launch'` by the phase 1 launch floor.
3. **Stale-stage skip.** A stage whose due date falls before `createdDate` was already past when the lot was created. Of those stages, keep only the nearest one (the latest due date, i.e. the smallest `N`). Ignore the others: the planner never returns them and they never get a row. Stages due on or after `createdDate` follow the normal rules.
   - With today's code this can't happen: `expiresAt = createdAt + validityDays` and every lead is below `validityDays`. The rule guards against lots created or edited outside the normal paths.
4. **Due today (with catch-up).** For each member, `todayItems` is every remaining unsent stage with due date `<= today`. Several stages of one lot can be due at once after missed runs. All of them are claimed, and the lot appears once in the message.
5. **Look-ahead.** If a member has any `todayItems`, also take `tomorrowItems`: every remaining unsent stage of that member's lots due exactly on `tomorrow`. If a member has no `todayItems`, do nothing for them today, even if they have `tomorrowItems`.
6. **No chaining.** Only look one day ahead. Items due `tomorrow + 1` or later are never pulled in, even when tomorrow's items were.
7. **Output.** Return one batch per member:
   - `items` = `todayItems ∪ tomorrowItems` as `{ packageId, leadDays }`. All of these are claimed and so marked sent.
   - `lots` = the distinct lots behind those items, sorted by `expiresAt` ascending, then `createdAt`, for the message.

Message text always uses the real expiry date and the current `classesRemaining`, never the lead count. A caught-up or pulled-in stage therefore never says something wrong like "15 days left".

### Worked examples

These use a run at 10:00 on 1 Dec 2026, unless a run date is given.

| # | Member's lots (stages, expiry) and existing rows | Result |
|---|---|---|
| E1 | A: `[15,7]`, expires 16 Dec | 1 Dec: send A (stage 15 claimed). 9 Dec: send A (stage 7). |
| E2 | A: `[8]`, expires 9 Dec. B: `[15,7]`, expires 16 Dec | 1 Dec: **one** push, two lines (A, then B). Claims A/8 and B/15. |
| E3 | A due 1 Dec. B due 2 Dec | 1 Dec: one push with A and B, both claimed. 2 Dec: nothing left, so no push. |
| E4 | A due 1 Dec. B due 2 Dec. C due 3 Dec | 1 Dec: A and B. 2 Dec: no `todayItems` (B was already sent), so no push, and C is **not** pulled in. 3 Dec: C. The member gets pushes on 1 and 3 Dec. |
| E5 | B due 2 Dec only | 1 Dec: nothing (look-ahead needs a today item). 2 Dec: B, plus anything due 3 Dec. |
| E6 | A: `[15,7]`, expires 9 Dec. Runs from 24 Nov to 1 Dec all failed, so A/15 (due 24 Nov) and A/7 (due 2 Dec) are unsent | Run 2 Dec: A/15 and A/7 both due, both claimed, A shown once. |
| E7 | A: `[30,15,7]`, created 10 Dec, expires 20 Dec (an unusual lot) | Stage 30 (due 20 Nov) and stage 15 (due 5 Dec) are before creation. Stage 30 is skipped and stage 15 kept. 10 Dec: send A (A/15). 13 Dec: send A (A/7). |
| E8 | A due 1 Dec, but the member booked their last class on 30 Nov (`classesRemaining = 0`) | No push. No row. |
| E9 | A expires 1 Dec 09:00, run at 10:00 1 Dec, stage unsent | `expiresAt < now`, so not eligible. No push. |
| E10 | A due 1 Dec, but an A/8 row already exists with `error` | Treated as sent. No push. |
| E11 | Launch (migration) on 1 Dec. A: `[15,7]`, expires 9 Dec, so the migration inserted an A/15 row (due 24 Nov) with `error = 'skipped: before launch'` | 1 Dec: no push (A/15 is handled, A/7 isn't due yet, and the look-ahead needs a today item). 2 Dec: send A (A/7). |
| E12 | Launch (migration) on 1 Dec. A: `[8]`, expires 9 Dec, due 1 Dec, so no floor row. B: `[8]`, expires 10 Dec, due 2 Dec | 1 Dec: one push with A and B (A due on launch day sends normally, B is pulled in). |

## Step-by-step

1. Add `studioDateKey(date: Date): string` to `lib/dates.ts`. It returns `format(toZonedTime(date, STUDIO_TZ), "yyyy-MM-dd")`. Put a small `shiftDateKey(key, days)` next to the planner, using `addDays(parseISO(key), n)` and `format(…, "yyyy-MM-dd")`. It works on plain calendar dates, so it has no timezone drift.
2. Create `lib/reminders/package-expiry-plan.ts`. It must be pure: no Prisma and no `fetch`.
   ```ts
   export type ExpiryLot = {
       id: string;
       memberId: string;
       classesRemaining: number;
       expiresAt: Date;
       createdAt: Date;
       expiryWarningDays: number[];
       sentLeadDays: number[]; // leadDays of existing PackageExpiryWarning rows
   };
   export type ExpiryWarningItem = { packageId: string; leadDays: number };
   export type MemberExpiryBatch = {
       memberId: string;
       items: ExpiryWarningItem[];
       lots: ExpiryLot[];
   };
   export function planExpiryWarnings(lots: ExpiryLot[], now: Date): MemberExpiryBatch[];
   ```
   Implement the rules above. Keep helper functions small and unexported, apart from the ones the tests need. Return batches in a stable order, sorted by `memberId`, so the results are deterministic.
3. Add the test runner:
   - In `package.json` `scripts`, add `"test": "tsx --test \"lib/**/*.test.ts\""`. Node 22.17 accepts globs for `--test`, and tsx resolves the `@/` path alias from `tsconfig.json`.
   - Add no new dependencies.
   - Make sure `tsconfig.json`'s `include` doesn't break `next build` because of the test files. They're plain TS and import only pure modules, so they type-check as normal.
4. Add `lib/reminders/package-expiry-plan.test.ts`, using `node:test` and `node:assert/strict`:
   - one test for each worked example E1–E12, building `now` with `fromZonedTime("2026-12-01T10:00:00", STUDIO_TZ)`;
   - a timezone edge case: a lot with `expiresAt` at `2026-12-10T01:00:00+07:00` (`2026-12-09T18:00Z`) has expiry date 10 Dec, not 9 Dec, so a 7-day stage is due on 3 Dec;
   - a test that two members with items on the same day produce two batches.
5. Add `lib/packages/expiry-warnings.test.ts`:
   - `defaultExpiryWarningDays` for 1, 7, 30, 55 (→ `[14, 7]`, the 14-day boundary), 60 and 120;
   - `parseExpiryWarningDays` accepts and rejects the inputs listed in phase 2 AC4;
   - the `PACKAGE_OFFERS` literals agree with the formula. Copy the four `validityDays` → days pairs into the test rather than importing `prisma/seed.ts`, which connects to the database when imported.

## Acceptance criteria

- [x] AC1: `pnpm test` runs both test files and passes, with no database or network.
- [x] AC2: E1–E12 are each covered by a named test whose expected `items` match the table above exactly.
- [x] AC3: E4 asserts that the 1 Dec result has no item due 3 Dec. A run on 2 Dec (with A/B rows present) returns no batch for that member.
- [x] AC4: E5 asserts that `planExpiryWarnings` returns no batch for a member who has only tomorrow items.
- [x] AC4a: E11 asserts that a stage whose `sentLeadDays` includes a launch-floor row is never returned, even though it's overdue. E12 asserts that a stage due on the launch date is returned on that day.
- [x] AC5: `lib/reminders/package-expiry-plan.ts` imports nothing from `@/lib/db`, `@/generated/prisma` or `@/lib/line/messaging`.
- [ ] AC6: `pnpm exec tsc --noEmit`, `pnpm lint` and `pnpm build` pass with the test files present.
