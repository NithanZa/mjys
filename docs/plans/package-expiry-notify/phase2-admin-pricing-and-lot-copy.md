# Package Expiry Notifications

## Outcome

- Staff can see and edit each offer's warning stages in Admin > Pricing.
- A new offer starts with the default stages, which follow `validityDays` until staff edit the stages themselves.
- Both offer APIs validate the stages on the server.
- Every code path that creates a `Package` copies `offer.expiryWarningDays` onto the lot. Later edits to the offer don't change lots that already exist.

## Step-by-step

1. **POST `/api/admin/packages`** (`app/api/admin/packages/route.ts`):
   - Read `expiryWarningDays` from the body.
   - Parse `validityDays` once into an integer.
   - If `expiryWarningDays` is `undefined`, use `defaultExpiryWarningDays(validity)`, so older clients and scripts still get defaults.
   - Otherwise run `parseExpiryWarningDays(body.expiryWarningDays, validity)`. On `ok: false`, return `400 { error }`.
   - Save the normalised array in `prisma.packageOffer.create`.
2. **PATCH `/api/admin/packages/[id]`** (`app/api/admin/packages/[id]/route.ts`):
   - If `expiryWarningDays` or `validityDays` is in the body, load the current offer.
   - Work out the effective `validityDays`: the new value if sent, otherwise the stored one.
   - Validate the effective warning days against it: the sent array if present, otherwise the stored `offer.expiryWarningDays`.
   - Return `400` if they're invalid. For example, if staff lower `validityDays` to 10 while `[15, 7]` is saved, the error says the stages must be under 10 days.
   - Write the normalised array only when it was sent.
   - Update the JSDoc field list.
3. **Pricing page** (`app/(admin)/admin/pricing/page.tsx`):
   - Add `expiryWarningDays: number[]` to the local `Offer` type.
   - Add state:
     - `formWarningDays: number[]`;
     - `warningsEdited: boolean`, which records whether staff have changed the stages by hand.
   - `handleAddClick`: set `warningsEdited = false` and `formWarningDays = defaultExpiryWarningDays(<initial validity>)`.
   - `handleEditClick(offer)`: set `formWarningDays = offer.expiryWarningDays` and `warningsEdited = true`, so the saved values show and don't follow `validityDays`.
   - In the validity input's `onChange`, after `setFormValidity(v)`, also call `setFormWarningDays(defaultExpiryWarningDays(v))` when `!warningsEdited`.
   - Add an "Expiry warnings (LINE)" field group under the validity input in both the add and edit modals:
     - one numeric input per stage, labelled "days before expiry", with `min=1` and `max=validityDays-1`, plus a remove button;
     - an "Add warning" button that appends an empty stage;
     - a small "Use suggested" text button that resets to `defaultExpiryWarningDays(formValidity)` and clears `warningsEdited`;
     - helper text: "Members with unused classes get a LINE message this many days before the lot expires. Changes apply to packages sold from now on."
     - Any change to a stage sets `warningsEdited = true`.
   - Send `expiryWarningDays: formWarningDays` in `handleCreateSubmit` and `handleEditSubmit`.
   - Show the server's `error` message the same way the page shows other save errors now.
   - On each offer card, next to `· {offer.validityDays}d` (around L362), show a short label such as `· warns 15d, 7d`, or `· no warnings` when the array is empty.
   - Read `node_modules/next/dist/docs/01-app/` (client components / forms) before changing the form, so nothing relies on a changed convention. The page is already `"use client"` with `useState`. Keep that pattern.
4. **Copy the stages at every lot-creation site.** Add `expiryWarningDays: <offer>.expiryWarningDays` to each `package.create` `data`:
   - `app/api/admin/purchases/route.ts` (~L107, `pending.offer!.expiryWarningDays`; `offer` is already included);
   - `app/api/purchases/route.ts` (~L216, `pending.offer!.expiryWarningDays`; check that the `pending` query includes `offer`, as it does for `validityDays`);
   - `app/api/admin/members/[id]/route.ts` (grant, ~L291, `offer.expiryWarningDays`);
   - `app/api/admin/members/bulk-grant/route.ts` (~L70, `offer.expiryWarningDays`).

   A search for `package.create` and `packages: {` found no other writers; the other matches are reads. `prisma/seed.ts` creates no lots. Re-run `rg "package\.(create|createMany|upsert)" app lib prisma scripts` during implementation to confirm.
5. **Offer delete with MOVE** (`app/api/admin/packages/[id]/route.ts` DELETE): lots moved to another offer keep their own `expiryWarningDays`, which matches decision 3. Make no change. Add a one-line comment there saying so.

6. **Align the Profile banner with the lot's first warning.** In `app/api/purchases/route.ts`, include the soonest usable lot's `expiryWarningDays` in `nextExpiry` (`{ classesRemaining, expiresAt, warnFromDays }`, where `warnFromDays = max(expiryWarningDays)`, or `null` when the list is empty). Add the field to `NextExpiryView` in `lib/api/purchases.ts`. In `components/profile/PackageAlertBanner.tsx`, replace the hard-coded `daysLeft > 7` with `warnFromDays === null || daysLeft > warnFromDays`, and pass the prop from `app/(shell)/profile/page.tsx`. Use studio calendar days (`STUDIO_TZ`) so the banner appears on the same day the LINE warning is due. Leave the admin "expiring" risk status in `app/api/admin/members/route.ts` at 7 days.

## Acceptance criteria

- [ ] AC1: In Pricing > Add, typing validity 60 shows stages `15, 7`. Changing it to 30 shows `8`, and 7 shows `2`, as long as no stage has been touched.
- [ ] AC2: In the Add modal, after changing a stage by hand, changing validity no longer changes the stages. "Use suggested" restores the defaults and validity changes are followed again.
- [ ] AC3: Opening Edit on an offer whose saved stages differ from the formula (e.g. `[10]` on a 60-day offer) shows `10`. Changing validity does not overwrite it.
- [ ] AC4: Each of these POSTs to `/api/admin/packages` returns `400` and creates nothing: `expiryWarningDays: [0]`, `[60]` with `validityDays: 60`, `[7, 7]`, `[1.5]` and `"7"`. `[7, 15]` saves as `[15, 7]`. Omitting the field saves the formula default.
- [ ] AC5: A PATCH with `{ validityDays: 10 }` on an offer storing `[15, 7]` returns `400`. `{ validityDays: 10, expiryWarningDays: [3] }` succeeds.
- [ ] AC6: Approving a package purchase, granting a package and bulk-granting all create lots whose `expiryWarningDays` equals the offer's value at that moment. Editing the offer afterwards leaves those lots unchanged (checked with a DB query on dev).
- [x] AC7: `rg -n "package\.create\(" app lib` lists only call sites whose `data` includes `expiryWarningDays`.
- [ ] AC8: The Profile banner appears exactly when the soonest usable lot is within its largest `expiryWarningDays` stage, in studio days. A 20-Class lot (`[30, 7]`) shows it from 30 days out, a Walk-in (`[2]`) only from 2 days out, and a lot with `[]` never shows it.
- [ ] AC9: `pnpm exec tsc --noEmit` and `pnpm lint` pass.
