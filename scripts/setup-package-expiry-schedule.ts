// Creates (or updates) the QStash schedule that sends package expiry warnings
// daily at 10:00 studio time. Run once, against the live site only (dev/review
// share the same LINE account, so a schedule there would message members from
// test data):
//   pnpm dotenv -e .env.local -- tsx scripts/setup-package-expiry-schedule.ts https://www.mitrjourneyyogastudio.com
import { Client } from "@upstash/qstash";

const siteUrl = (process.argv[2] ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const token = process.env.QSTASH_TOKEN;

if (!token) throw new Error("QSTASH_TOKEN is not set");
if (!/^https:\/\//.test(siteUrl)) {
    throw new Error(`Pass the public https site URL (got "${siteUrl}"); QStash can't reach localhost.`);
}

async function main(qstashToken: string) {
    const destination = `${siteUrl}/api/cron/package-expiry-warnings`;
    const { scheduleId } = await new Client({ token: qstashToken }).schedules.create({
        scheduleId: "package-expiry-warnings",
        destination,
        cron: "CRON_TZ=Asia/Bangkok 0 10 * * *",
        method: "POST",
        // No near-term next run like the 15-minute class reminder, and the
        // claim rows make a rerun safe.
        retries: 3,
    });
    console.log(`Schedule ${scheduleId} → ${destination} daily at 10:00 Asia/Bangkok`);
}

main(token).catch((err) => {
    console.error(err);
    process.exit(1);
});
