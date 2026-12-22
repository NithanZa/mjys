// Fills the DEV database with demo data for trying features on the Developing MINI App:
// upcoming classes, demo members, bookings (so "Who's going" has people in it) and
// package lots with a spread of expiry dates (Profile banner, admin views, expiry warnings).
//
// Re-runnable: it deletes and recreates only rows whose ids start with "demo_".
// Refuses to run against the database in .env.local / .env.prod (production).
//
// Run with the dev database's DIRECT_URL in the environment, for example:
//   DIRECT_URL="<dev direct url>" pnpm exec tsx scripts/seed-dev-demo.ts
// Optionally give your own member a demo pack too:
//   ... tsx scripts/seed-dev-demo.ts --owner-lots
import { readFileSync, existsSync } from "node:fs";
import { Pool } from "pg";
import { PrismaPg } from "@prisma/adapter-pg";
import { addDays, addMinutes, format, startOfDay } from "date-fns";
import { fromZonedTime, toZonedTime } from "date-fns-tz";
import { PrismaClient } from "../generated/prisma/client";

const STUDIO_TZ = "Asia/Bangkok";
const connectionString = process.env.DIRECT_URL;
if (!connectionString) throw new Error("DIRECT_URL is not set (point it at the dev database).");

for (const file of [".env.local", ".env.prod"]) {
    if (!existsSync(file)) continue;
    const line = readFileSync(file, "utf8").split(/\r?\n/).find((l) => l.startsWith("DIRECT_URL="));
    const prodUrl = line?.slice("DIRECT_URL=".length).replace(/^["']|["']$/g, "");
    if (prodUrl && prodUrl === connectionString) {
        throw new Error(`DIRECT_URL matches ${file}, which is production. Refusing to seed demo data.`);
    }
}

const prisma = new PrismaClient({ adapter: new PrismaPg(new Pool({ connectionString })) });

// Deterministic pseudo-random so re-runs give the same data.
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T,>(xs: T[]) => xs[Math.floor(rand() * xs.length)];

const CLASSES = [
    { name: "Easy Flow", intensity: "B", tagline: "Find your flow, ease your mind.", description: "A gentle, slow-paced flow focused on foundational postures and simple transitions." },
    { name: "Morning Stretching", intensity: "B", tagline: "Awaken and energize.", description: "Gentle stretches that release tension built up during sleep." },
    { name: "Open Shoulder", intensity: "A", tagline: "Release tension, open your heart.", description: "Opens the shoulders, neck and upper back. Great after desk work." },
    { name: "Hatha Flow", intensity: "A", tagline: "Balance strength and stillness.", description: "Breath with held postures to build strength, balance and clarity." },
    { name: "Vinyasa Flow", intensity: "I", tagline: "Move with the breath.", description: "A breath-paced flow that builds heat, strength and a quiet mind." },
    { name: "Strong Core", intensity: "I", tagline: "Stable centre, strong practice.", description: "Core-focused sequences for stability and control." },
];

// weekday (0 = Sun) -> slots. Wednesday and Sunday are closed, like the real schedule.
const WEEK: Record<number, { h: number; m: number; ins: string; cls: number }[]> = {
    1: [{ h: 7, m: 0, ins: "ins_shubham", cls: 0 }],
    2: [{ h: 7, m: 0, ins: "ins_nop", cls: 1 }],
    4: [{ h: 7, m: 0, ins: "ins_nop", cls: 2 }],
    5: [{ h: 18, m: 0, ins: "ins_krish", cls: 3 }, { h: 19, m: 10, ins: "ins_krish", cls: 0 }],
    6: [{ h: 16, m: 0, ins: "ins_shubham", cls: 4 }, { h: 17, m: 10, ins: "ins_shubham", cls: 5 }],
};

const NAMES = [
    "Mint", "Ploy", "Nat", "Joy", "Aey", "Bee", "Fah", "Tor", "Pim", "Ice",
    "Bow", "Fern", "Kwan", "Nok", "Pang", "Beam", "Earth", "Gift", "June", "Praew",
];

async function wipeDemo() {
    await prisma.packageExpiryWarning.deleteMany({ where: { packageId: { startsWith: "demo_" } } });
    await prisma.attendance.deleteMany({ where: { id: { startsWith: "demo_" } } });
    await prisma.package.deleteMany({ where: { id: { startsWith: "demo_" } } });
    await prisma.member.deleteMany({ where: { id: { startsWith: "demo_" } } });
    await prisma.classOccurrence.deleteMany({ where: { id: { startsWith: "demo_" } } });
}

async function main() {
    const now = new Date();
    await wipeDemo();

    // 1. Classes: from 7 days ago to 28 days ahead, plus one special class.
    const today = startOfDay(toZonedTime(now, STUDIO_TZ));
    const occurrences: { id: string; startsAt: Date; capacity: number; ins: string; cls: number }[] = [];
    for (let d = -7; d <= 28; d++) {
        const day = addDays(today, d);
        (WEEK[day.getDay()] ?? []).forEach((slot, i) => {
            const startsAt = fromZonedTime(addMinutes(day, slot.h * 60 + slot.m), STUDIO_TZ);
            occurrences.push({ id: `demo_occ_${format(day, "yyyy-MM-dd")}_${i}`, startsAt, capacity: 15, ins: slot.ins, cls: slot.cls });
        });
    }
    for (const o of occurrences) {
        const c = CLASSES[o.cls];
        await prisma.classOccurrence.create({
            data: { id: o.id, instructorId: o.ins, startsAt: o.startsAt, durationMin: 60, capacity: o.capacity, name: c.name, description: c.description, tagline: c.tagline, intensity: c.intensity },
        });
    }
    const specialDay = addDays(today, 10 + ((7 + 6 - addDays(today, 10).getDay()) % 7)); // a Saturday 10+ days out
    const special = { id: "demo_occ_special", startsAt: fromZonedTime(addMinutes(specialDay, 9 * 60), STUDIO_TZ), capacity: 20 };
    await prisma.classOccurrence.create({
        data: { id: special.id, instructorId: "ins_ex", startsAt: special.startsAt, durationMin: 180, capacity: special.capacity, name: "Inversion Workshop", description: "A three-hour special workshop on safe inversions.", tagline: "See the world upside down.", intensity: "I", isSpecial: true, specialPriceTHB: 1500 },
    });

    // 2. Members. Two have opted out; two haven't seen the notice yet (hidden until they do).
    const offers = await prisma.packageOffer.findMany();
    const offer = (type: string) => offers.find((o) => o.type === type)!;
    const members = NAMES.map((name, i) => ({
        id: `demo_mem_${i}`,
        name,
        showInAttendeeList: !(i === 6 || i === 13),
        noticed: !(i === 9 || i === 17),
        classesAttended: Math.floor(rand() * 70),
    }));
    for (const m of members) {
        const level = m.classesAttended >= 50 ? "LEOPARD" : m.classesAttended >= 20 ? "TIGER" : "CAT";
        await prisma.member.create({
            data: {
                id: m.id, lineUserId: `Udemo${String(m.id).padStart(28, "0")}`, displayName: `${m.name} Demo`,
                email: `demo${m.id.slice(9)}@example.com`, phone: "0800000000", dob: "1995-01-01", address: "Demo",
                tocAccepted: true, classesAttended: m.classesAttended, level,
                showInAttendeeList: m.showInAttendeeList, attendeeListNoticeAt: m.noticed ? now : null,
            },
        });
    }

    // 3. Packs: a spread of expiries so banners and warnings have something to show.
    //    [offer type, days until expiry, classes left]
    const LOTS: [string, number, number][] = [
        ["CLASSES_10", 15, 6], ["CLASSES_10", 7, 3], ["CLASSES_20", 30, 12], ["CLASSES_20", 90, 18],
        ["CLASSES_5", 8, 2], ["CLASSES_5", 20, 4], ["WALK_IN", 2, 1], ["CLASSES_10", 45, 9],
        ["CLASSES_5", 1, 1], ["CLASSES_20", 7, 5],
    ];
    const lotsByMember = new Map<string, string>();
    for (const [i, m] of members.entries()) {
        const [type, days, left] = LOTS[i % LOTS.length];
        const o = offer(type);
        const id = `demo_lot_${i}`;
        await prisma.package.create({
            data: { id, memberId: m.id, packageOfferId: o.id, classesRemaining: left, expiresAt: addDays(now, days), createdAt: addDays(now, days - o.validityDays), expiryWarningDays: o.expiryWarningDays },
        });
        lotsByMember.set(m.id, id);
    }

    // 4. Bookings: past classes are checked in, upcoming ones booked. bookedCount matches.
    let n = 0;
    for (const o of [...occurrences, special]) {
        const isPast = o.startsAt < now;
        const count = o.id === special.id ? 6 : Math.floor(rand() * 13); // 0..12, so some classes are empty
        const chosen = [...members].sort(() => rand() - 0.5).slice(0, count);
        for (const m of chosen) {
            await prisma.attendance.create({
                data: {
                    id: `demo_att_${n++}`, memberId: m.id, classOccurrenceId: o.id,
                    status: isPast ? pick(["CHECKED_IN", "CHECKED_IN", "CHECKED_IN", "NO_SHOW"]) : "BOOKED",
                    consumedPackageId: o.id === special.id ? null : lotsByMember.get(m.id),
                    checkedInAt: isPast ? o.startsAt : null,
                },
            });
        }
        await prisma.classOccurrence.update({ where: { id: o.id }, data: { bookedCount: count } });
    }

    // 5. Optionally give every real (non-demo) member packs to book with.
    if (process.argv.includes("--owner-lots")) {
        const real = await prisma.member.findMany({ where: { NOT: { id: { startsWith: "demo_" } } }, select: { id: true } });
        for (const [i, r] of real.entries()) {
            for (const [j, [type, days, left]] of ([["CLASSES_10", 12, 8], ["CLASSES_5", 25, 5]] as const).entries()) {
                const o = offer(type);
                await prisma.package.create({
                    data: { id: `demo_lot_owner_${i}_${j}`, memberId: r.id, packageOfferId: o.id, classesRemaining: left, expiresAt: addDays(now, days), expiryWarningDays: o.expiryWarningDays },
                });
            }
        }
        console.log(`Gave ${real.length} real member(s) a 10-class lot (12 days left) and a 5-class lot (25 days left).`);
    }

    console.log(`Seeded ${occurrences.length + 1} classes, ${members.length} demo members, ${members.length} lots, ${n} bookings.`);
}

main()
    .catch((e) => {
        console.error(e);
        process.exit(1);
    })
    .finally(() => prisma.$disconnect());
