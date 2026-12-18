// shared/types/index.ts
export type GravityCategory = 'high-gravity' | 'mid-gravity' | 'small-gravity';

// ── Prize share ──────────────────────────────────────────────────────────────
// The official result of a draw beyond its numbers, as published by Caixa: how
// many bets landed in each prize tier and what each one was paid.
export interface PrizeTier {
  hits: number;     // 11–15
  winners: number;  // winning bets in this tier
  prize: number;    // R$ paid to each of them
}

export interface PrizeShare {
  sales: number;                // total R$ wagered on the draw
  rollover: boolean;            // nobody hit 15, so the jackpot carried over
  nextJackpotEstimate: number;  // R$ Caixa advertised for the following draw
  tiers: PrizeTier[];           // 15 hits first, 11 hits last
}

export interface Draw {
  concurso: number;
  date: string;
  numbers: number[];
  min: number;
  max: number;
  category: GravityCategory;
  dateFormatted?: string;
  // Absent until Caixa has settled the draw's prizes and they've been fetched.
  prizeShare?: PrizeShare;
}

export interface MonthlyEntry {
  month: string;
  label: string;
  total: number;
  highGravity: number;
  midGravity: number;
  smallGravity: number;
  special: number;
}

// What Caixa advertised for the draw after the latest one on record.
export interface NextDrawInfo {
  concurso: number;
  jackpotEstimate: number;  // R$ for 15 hits
  rollover: boolean;        // the latest draw had no 15-hit winner
}

export interface StatsResponse {
  total: number;
  categories: Record<GravityCategory, number>;
  monthly: MonthlyEntry[];
  latestConcurso: number;
  avgSum: number;
  // Absent until the latest draw's prizes are settled and fetched.
  nextDraw?: NextDrawInfo;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  pages: number;
}

export interface DrawsResponse {
  draws: Draw[];
  pagination: Pagination;
}

export interface DrawInput {
  concurso: number;
  date: Date;
  numbers: number[];
  min: number;
  max: number;
  category: GravityCategory;
  prizeShare?: PrizeShare;
}

export interface FetchResponse {
  inserted: number;
  modified: number;
  message: string;
}

export interface RecencyEntry {
  number: number;
  lastDate: string;
  drawsAbsent: number;
}

export type RecencyResponse = RecencyEntry[];

export interface SequentialStreakEntry {
  number: number;
  currentStreak: number;
  maxStreak: number;
  avgStreak: number;
  medianStreak: number;
  stdDevStreak: number;
}

export type SequentialStreakResponse = SequentialStreakEntry[];

export interface PairEntry {
  a: number;
  b: number;
  count: number;
  pct: number; // % of total draws containing both a and b
}

export type PairsResponse = PairEntry[];

export interface RepeatRateEntry {
  concurso: number;      // the later draw (N+1)
  previousConcurso: number;
  repeats: number;       // count of numbers shared with previous draw
}

export interface RepeatRateResponse {
  entries: RepeatRateEntry[];
  average: number;
  distribution: Record<number, number>; // repeats(0-15) -> occurrence count
}

// ── Public popularity ────────────────────────────────────────────────────────
// Which numbers the betting public plays more or less than average, inferred
// from how the count of winners moves with the numbers drawn. It says nothing
// about which numbers will be drawn — only about how many people share a prize.
export interface NumberPopularity {
  number: number;
  // Change in the number of 11-hit winners when this number is drawn, relative
  // to an average number. Positive = played more than average.
  effectPct: number;
}

export interface PopularityPrizeGroup {
  group: 'least' | 'middle' | 'most';  // thirds of draws, by how popular their numbers were
  draws: number;
  medianPrize14: number;               // R$ paid per 14-hit winner
}

export interface PopularityRunGroup {
  run: string;    // longest run of consecutive numbers in the draw
  draws: number;
  winners14VsAveragePct: number | null;  // 14-hit winners per R$ wagered vs the average draw
}

export interface PublicPopularityResponse {
  basedOnDraws: number;
  minDraws: number;                       // below this, the lists come back empty
  fitPct: number;                         // % of draw-to-draw variation in 11-hit winners explained
  numbers: NumberPopularity[];            // most played first
  prizeByPopularity: PopularityPrizeGroup[];
  winnersByRun: PopularityRunGroup[];
}

// ── Tickets ──────────────────────────────────────────────────────────────────
// A ticket is one of the player's guesses for a draw — several tickets may
// share the same concurso. The match count and prize flag are scored against
// that draw's winning numbers.
export interface Ticket {
  id: string;
  concurso: number;
  numbers: number[];
  matches: number | null;
  hasPrize: boolean | null;
  label?: string;
  description?: string;
  createdAt?: string;
  snapshotId?: string;
}

// Payload the client sends to save/update a ticket for a draw. matches/hasPrize
// are computed authoritatively on the server from the draw's numbers.
export interface TicketInput {
  concurso: number;
  numbers: number[];
  label?: string;
  description?: string;
}

// ── Ticket money summary ─────────────────────────────────────────────────────
// What the player's scored tickets cost and paid, each counted as one simple
// 15-number bet. Pending tickets (draw not held yet) are counted but not costed.
export interface TicketPrizeLine {
  hits: number;
  count: number;   // tickets that landed in this tier
  amount: number;  // R$ they were paid in total
}

export interface TicketMoneySummary {
  betPrice: number;
  scoredTickets: number;
  pendingTickets: number;
  avgMatches: number | null;  // mean hits per scored ticket, null when there are none
  spent: number;
  won: number;
  net: number;
  returnPct: number | null;  // won ÷ spent, null when nothing has been spent
  // What chance alone pays on the fixed-prize tiers (11–13 hits) for the same
  // tickets — the yardstick for reading `won`.
  expectedWon: number;
  prizes: TicketPrizeLine[];  // highest tier first
  // Scored tickets whose draw has no prize data yet. They are costed, but left
  // out of `won` and `expectedWon` until the data arrives.
  unpricedTickets: number;
}

// ── Ticket snapshot ─────────────────────────────────────────────────────────
// Frozen copy of every stats indicator as it stood the moment a ticket was
// first saved. Immutable — never recomputed after creation, even as new draws
// come in, so a later review reflects exactly what the player saw at the time.
export interface GravityStatsSnapshot {
  total: number;
  categories: Record<GravityCategory, number>;
}

export interface AbsenceStreakEntry {
  number: number;
  daysAbsent: number;
}

export interface NumberRecencySnapshotEntry {
  number: number;
  drawsAbsent: number;
}

export interface Snapshot {
  id: string;
  ticketId: string;
  targetConcurso: number;
  pickedNumbers: number[];
  createdAt: string;
  gravityStats: GravityStatsSnapshot;
  monthlyBreakdown: MonthlyEntry[];
  absenceStreaks: AbsenceStreakEntry[];
  sequentialStreaks: SequentialStreakEntry[];
  numberRecency: NumberRecencySnapshotEntry[];
}

// Per-number outcome analysis for the post-draw review (Panel 3): was this
// pick statistically "justified" by the snapshot data, and did it hit?
export interface PickVerdict {
  number: number;
  hit: boolean;
  daysAbsentAtEntry: number;
  drawsAbsentAtEntry: number;
  currentStreakAtEntry: number;
  isColdPick: boolean;
  isHotPick: boolean;
  verdict: string;
}

// ── Suggested ticket ─────────────────────────────────────────────────────────
// A data-driven 15-number suggestion computed on demand from the full draw
// history. Never persisted — recomputed fresh every time it's requested, so
// it always reflects the latest draw in the database.
export interface SuggestedNumberReasoning {
  number: number;
  freqPct: number;
  currentStreak: number;
  maxStreak: number;
  wasInLastDraw: boolean;
  score: number;
}

export interface SuggestedTicketShape {
  category: GravityCategory;
  sum: number;
  odd: number;
  even: number;
  maxConsecutiveRun: number;
}

export interface SuggestedTicketResponse {
  numbers: number[];
  reasoning: SuggestedNumberReasoning[];
  shape: SuggestedTicketShape;
  basedOnDraws: number;
  latestConcurso: number;
}

// ── Gravity prediction ───────────────────────────────────────────────────────
export interface GravityPredictionEntry {
  category: GravityCategory;
  basePct: number;      // historical share across all draws
  adjustedPct: number;  // after the recency (streak) adjustment
  favored: boolean;     // highest adjusted probability
}

export interface GravityPredictionResponse {
  entries: GravityPredictionEntry[];
  lookback: number;
  streakCategory: GravityCategory | null;
  streakLength: number;  // trailing same-category draws within the look-back window
  basedOnDraws: number;
}

export interface TicketReview {
  ticket: Ticket;
  snapshot: Snapshot;
  draw: Draw | null;
  previousDraw: Draw | null;
  matches: number | null;
  hasPrize: boolean | null;
  picks: PickVerdict[];
  summary: {
    coldPicksCount: number;
    coldHitsCount: number;
    summaryText: string;
  };
}
