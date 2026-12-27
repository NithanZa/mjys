// Creates (or updates) the QStash schedule that messages admins about class
// attendance, every 15 minutes. Run once, against the live site only (dev/review
// share the same LINE account, so a schedule there would message real admins
// from test data):
//   pnpm dotenv -e .env.local -- tsx scripts/setup-attendance-schedule.ts https://www.mitrjourneyyogastudio.com
import { Client } from "@upstash/qstash";

const siteUrl = (process.argv[2] ?? process.env.NEXT_PUBLIC_SITE_URL ?? "").replace(/\/$/, "");
const token = process.env.QSTASH_TOKEN;

if (!token) throw new Error("QSTASH_TOKEN is not set");
if (!/^https:\/\//.test(siteUrl)) {
    throw new Error(`Pass the public https site URL (got "${siteUrl}"); QStash can't reach localhost.`);
}

async function main(qstashToken: string) {
    const destination = `${siteUrl}/api/cron/attendance-checks`;
    const { scheduleId } = await new Client({ token: qstashToken }).schedules.create({
        scheduleId: "attendance-checks",
        destination,
        cron: "*/15 * * * *",
        method: "POST",
        retries: 0, // the next run 15 minutes later is the retry
    });
    console.log(`Schedule ${scheduleId} → ${destination} every 15 minutes`);
}

main(token).catch((err) => {
    console.error(err);
    process.exit(1);
});
