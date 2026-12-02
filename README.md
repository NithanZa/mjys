# MiTR Journey Yoga Studio (mjys)

The member app and admin portal for MiTR Journey Yoga Studio. Members open it as a
LINE MINI App to book classes, buy class packages, pay by PromptPay slip and check in
with a QR pass. Staff use the admin portal to run the schedule, approve slips, manage
members and scan check-ins.

Live: <https://www.mitrjourneyyogastudio.com> · LINE: <https://miniapp.line.me/2010065171-UAFYjWRq>

## Stack

- **Next.js** (App Router) with React and Tailwind. This is a newer Next.js than most
  examples online, so read `node_modules/next/dist/docs/` before writing Next code
  (see `AGENTS.md`).
- **Prisma** on **Supabase Postgres**. The client is generated into `generated/prisma`.
  Supabase Storage holds payment slips and uploaded images.
- **LINE LIFF** (`@line/liff`) for sign-in inside LINE. The server verifies LINE ID
  tokens and then issues its own session cookie.
- **Upstash Redis** for rate limiting the sign-up and email/password auth routes.
- **Vercel** for hosting. See [docs/deployment.md](docs/deployment.md).

## Getting started

Use pnpm.

```bash
pnpm install
cp .env.example .env.local   # then fill in the values; each one is explained in the file
pnpm exec prisma generate
pnpm dev
```

Open <http://localhost:3000>. For local web work without LINE, set
`NEXT_PUBLIC_STANDALONE_MODE=true` in `.env.local`. The app then uses email and
password sign-in instead of LIFF.

**Database commands.** `prisma.config.ts` reads `DIRECT_URL` from `.env.local`.

```bash
pnpm exec prisma migrate deploy   # apply migrations
pnpm exec prisma db seed          # seed instructors, packages, home content, a sample schedule
```

The seed **deletes every class occurrence** before it inserts June 2026 sample
classes. Never run it against the prod database. `.env.local` points at prod unless
you change it, so to seed the dev database, pass its `DIRECT_URL` and `DATABASE_URL`
as environment variables, which win over `.env.local`.

## Project layout

| Path | What's there |
|---|---|
| `app/(shell)/` | Member app: home, book, promotion (packages), profile, about, contact |
| `app/(admin)/admin/` | Admin portal: calendar, members, slips, scanner, pricing, banners, staff |
| `app/(legal)/` | Privacy policy and terms. `studio.ts` holds the studio name and contact details they show |
| `app/api/` | Route handlers. `api/admin/*` require an admin session (`lib/admin-auth.ts`) |
| `components/` | UI by area: `ui/` primitives, `home/`, `booking/`, `promotion/`, `profile/`, `admin/` |
| `lib/liff/`, `lib/line/`, `lib/auth/` | LIFF client, LINE ID-token verification, member sessions |
| `lib/cache/` | Cached reads with tags. Writes call `expireCacheTag(s)` |
| `prisma/` | Schema, migrations, seed |
| `samples/` | Example schedule CSVs for the admin calendar import |
| `docs/` | Deployment, LINE MINI App readiness, Supabase guides, feature plans |
| `graphify-out/` | Knowledge graph of the codebase (see below) |

## How the main flows work

- **Sign-in.** Inside LINE, LIFF supplies an ID token. `lib/line/verify-id-token.ts`
  checks it against `LINE_CHANNEL_ID`, then `app/api/auth/line-session` sets a session
  cookie, so tokens that expire after an hour don't break the app. Guests can browse
  public pages. Profile and pay pages need a member.
- **Packages.** Members buy a package offer by uploading a PromptPay slip. When an
  admin approves it, the offer's classes are added to the member's pooled balance.
  Booking spends the soonest-expiring classes first.
- **Special classes.** A class with `isSpecial` either has a `specialPriceTHB` (members
  pay for that session by slip) or no price (members see a "Contact admin" button, and
  an admin adds them to the roster from the calendar).
- **Payments.** Every pay screen shows the studio's static PromptPay QR,
  `public/payment.JPG`. The QR has no amount in it, so members type the amount.
- **Check-in.** Members show a signed QR pass (`QR_SIGNING_SECRET`), which staff scan in
  admin → Scanner.

### Schedule CSV import

Admin → Calendar can import a CSV. Required columns: `date, time, durationMin, name,
description, tagline, intensity (A|B|I), isSpecial, instructorName, capacity`.
`specialPriceTHB` is optional. Leave it empty on a special class to show "Contact admin".
See `samples/` for examples.

Admins sign in at `/admin/login` with the `ADMIN_PASSPHRASE`.

## Docs

- [`docs/deployment.md`](docs/deployment.md): environments, env vars, releasing, database changes, LINE console settings.
- [`docs/line-mini-app-readiness.html`](docs/line-mini-app-readiness.html): LINE's rules for MINI Apps, what was changed to meet them, and what's still open.
- [`docs/guides/`](docs/guides/): Supabase auth, API keys and row-level security.
- [`docs/plans/`](docs/plans/): feature plans. Finished plans move to `docs/archived-plans/`.
- [`AGENTS.md`](AGENTS.md): rules for coding agents, including the home-page conventions and graphify.

## Deploying

Pushing to `master` deploys `www`. The `dev` and `review` branches deploy their own
subdomains, each tied to one of the LINE MINI App's internal channels. Environments,
env vars and the release steps are in [docs/deployment.md](docs/deployment.md).

## For AI agents and graphify

`AGENTS.md` (loaded through `CLAUDE.md`) holds the project rules. The codebase has a
knowledge graph in `graphify-out/`. Query it before searching the code
(`graphify query "<question>"`), and run `graphify update .` after code changes.
`graphify-out/graph.json` is rewritten in full on every build, so large diffs to it are
expected. `graphify update .` only re-reads code. Changes to docs or
`prisma/schema.prisma` need `/graphify . --update` in an AI assistant.
