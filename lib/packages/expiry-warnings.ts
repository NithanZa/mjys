// Expiry warning stages for package offers: how many days before a lot expires
// its member gets a LINE warning. Pure (no Prisma), so the client Pricing page
// and tests can use it too. Stages are positive integers, sorted descending.

/**
 * Suggested stages for an offer: a first warning at a quarter of the validity,
 * plus a second at 7 days when the first is 14 days or more.
 * 7 → [2], 30 → [8], 60 → [15, 7], 120 → [30, 7].
 */
export function defaultExpiryWarningDays(validityDays: number): number[] {
    const first = Math.ceil(validityDays * 0.25);
    // Only validityDays = 1, where a stage can't be below validityDays.
    if (first >= validityDays) return [];
    if (first >= 14) return [first, 7];
    return [first];
}

export type ParseExpiryWarningDaysResult =
    | { ok: true; value: number[] }
    | { ok: false; error: string };

/**
 * Validate staff-entered stages: integers, each >= 1 and < validityDays, no
 * duplicates. Returns them sorted descending. An empty array means no warnings.
 */
export function parseExpiryWarningDays(input: unknown, validityDays: number): ParseExpiryWarningDaysResult {
    if (!Array.isArray(input)) {
        return { ok: false, error: "Expiry warnings must be a list of days" };
    }
    for (const n of input) {
        if (typeof n !== "number" || !Number.isInteger(n)) {
            return { ok: false, error: "Expiry warning days must be whole numbers" };
        }
        if (n < 1 || n >= validityDays) {
            return {
                ok: false,
                error: `Expiry warnings must be between 1 and ${validityDays - 1} days (under the ${validityDays}-day validity)`,
            };
        }
    }
    if (new Set(input).size !== input.length) {
        return { ok: false, error: "Expiry warning days must not repeat" };
    }
    return { ok: true, value: [...(input as number[])].sort((a, b) => b - a) };
}
