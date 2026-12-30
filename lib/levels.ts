// Member levels. The four tiers are fixed; their names and class counts are
// edited at /admin/settings, so callers pass in the current tiers.

export type Level = "CAT" | "TIGER" | "LEOPARD";

export const TIER_CODES = ["cat", "tiger", "leopard", "century"] as const;
export type TierCode = (typeof TIER_CODES)[number];
/** Tiers that trigger a one-time celebration. */
export type CelebratedTierCode = Exclude<TierCode, "cat">;

export interface MemberTier {
  code: TierCode;
  label: string;
  /** Classes attended needed to reach this tier. */
  at: number;
}

/** Ascending by `at`, starting at 0. */
export const DEFAULT_MEMBER_TIERS: MemberTier[] = [
  { code: "cat", label: "Cat", at: 0 },
  { code: "tiger", label: "Tiger", at: 20 },
  { code: "leopard", label: "Leopard", at: 50 },
  { code: "century", label: "Leopard ★ 100 Club", at: 100 },
];

/** The DB enum has no value for the top tier, so it is stored as LEOPARD. */
export const TIER_LEVEL: Record<TierCode, Level> = {
  cat: "CAT",
  tiger: "TIGER",
  leopard: "LEOPARD",
  century: "LEOPARD",
};

/** `Member.celebratedLevels` value per tier. CAT is never celebrated itself, so it marks the top tier. */
export const CELEBRATION_MARKER: Record<CelebratedTierCode, Level> = {
  tiger: "TIGER",
  leopard: "LEOPARD",
  century: "CAT",
};

export function isCelebratedTier(code: string): code is CelebratedTierCode {
  return code in CELEBRATION_MARKER;
}

export function celebratedTierCodes(celebratedLevels: Level[]): CelebratedTierCode[] {
  return (Object.keys(CELEBRATION_MARKER) as CelebratedTierCode[]).filter((code) =>
    celebratedLevels.includes(CELEBRATION_MARKER[code]),
  );
}

export interface LevelInfo {
  code: TierCode;
  level: Level;
  label: string;
  /** True on the top tier. */
  isCentury: boolean;
  /** Next tier above the current one, or null on the top tier. */
  next: MemberTier | null;
  /** Progress within the current band, 0..1. */
  progress: number;
  /** Classes left until the next tier, or 0 on the top tier. */
  remaining: number;
}

export function getLevel(classesAttended: number, tiers: MemberTier[]): LevelInfo {
  const safe = Math.max(0, Math.floor(classesAttended));
  const index = Math.max(0, tiers.findLastIndex((tier) => safe >= tier.at));
  const current = tiers[index];
  const next = tiers[index + 1] ?? null;

  return {
    code: current.code,
    level: TIER_LEVEL[current.code],
    label: current.label,
    isCentury: current.code === "century",
    next,
    progress: next ? (safe - current.at) / (next.at - current.at) : 1,
    remaining: next ? next.at - safe : 0,
  };
}

/** Tiers reached by going from `previous` to `next` classes attended. */
export function newlyReachedTiers(
  previous: number,
  next: number,
  tiers: MemberTier[],
): MemberTier[] {
  return tiers.filter((tier) => previous < tier.at && next >= tier.at);
}
