import type { GravityCategory } from '@shared/types';

// What a fair draw of 15 numbers out of 25 produces on its own. Shown next to
// the observed stats so a swing can be told apart from ordinary randomness.

const DRAWN = 15;
const POOL = 25;

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

const ALL_DRAWS = choose(POOL, DRAWN);

// Chance that exactly `k` numbers of a fixed set of 15 are among the 15 drawn.
// The same odds govern hits on a ticket and repeats from the previous draw.
export function overlapChance(k: number): number {
  return (choose(DRAWN, k) * choose(POOL - DRAWN, DRAWN - k)) / ALL_DRAWS;
}

// Average of that overlap: hits per ticket, or numbers repeated from the last draw.
export const EXPECTED_OVERLAP = (DRAWN * DRAWN) / POOL;

// Chance that two given numbers are both drawn.
export const PAIR_CHANCE = (DRAWN / POOL) * ((DRAWN - 1) / (POOL - 1));

// Mirrors backend/services/classifier.ts: small = no number above 21; high = no
// number below 4 but at least one above 21; mid = everything else.
const SMALL_CHANCE = choose(21, DRAWN) / ALL_DRAWS;
const HIGH_CHANCE = (choose(22, DRAWN) - choose(18, DRAWN)) / ALL_DRAWS;

export const CATEGORY_CHANCE: Record<GravityCategory, number> = {
  'small-gravity': SMALL_CHANCE,
  'high-gravity': HIGH_CHANCE,
  'mid-gravity': 1 - SMALL_CHANCE - HIGH_CHANCE,
};

// Range that practically every pair falls in by chance alone after `draws`
// draws (three standard deviations either side of PAIR_CHANCE).
export function pairChanceRange(draws: number): { low: number; high: number } {
  const spread = 3 * Math.sqrt((PAIR_CHANCE * (1 - PAIR_CHANCE)) / draws);
  return { low: Math.max(0, PAIR_CHANCE - spread), high: Math.min(1, PAIR_CHANCE + spread) };
}
