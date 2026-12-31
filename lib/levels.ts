// Member levels, worked out from classes attended. Admins add, remove, rename and
// re-threshold them at /admin/settings, so callers pass in the current tiers.

export interface MemberTier {
  /** Stable id. Built-in tiers share theirs with a milestone (see lib/rewards.ts). */
  code: string;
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

/** How strongly a level's badge is colored. */
export type LevelTone = "base" | "mid" | "high";

export interface LevelInfo {
  code: string;
  label: string;
  tone: LevelTone;
  /** True on the highest tier, unless it's the only one. */
  isTop: boolean;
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
    label: current.label,
    tone: index === 0 ? "base" : index >= tiers.length / 2 ? "high" : "mid",
    isTop: !next && index > 0,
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
