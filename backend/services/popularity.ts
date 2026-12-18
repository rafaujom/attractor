import type {
  PrizeShare,
  PublicPopularityResponse,
  PopularityPrizeGroup,
  PopularityRunGroup,
} from '../../shared/types/index.js';

// Which numbers the betting public favours can't be observed directly, but it
// leaks through the prize data: when a popular number is drawn, more bets win.
// So we regress each draw's 11-hit winners per R$ wagered on which 25 numbers
// were drawn. The 11-hit tier is used because it has hundreds of thousands of
// winners per draw, which makes the estimate far steadier than the upper tiers.

// Below this many draws the 25 per-number effects are mostly noise.
const MIN_DRAWS = 60;

const NUMBERS = 25;

interface DrawRecord {
  numbers: number[];
  prizeShare?: PrizeShare;
}

interface Row {
  numbers: number[];
  y: number;            // ln(11-hit winners per R$ wagered)
  winners14PerSale: number;
  prize14: number;
}

const tier = (share: PrizeShare, hits: number) => share.tiers.find((t) => t.hits === hits);

// Solves A·x = b by Gauss-Jordan elimination with partial pivoting.
function solve(a: number[][], b: number[]): number[] {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col] / m[col][col];
      for (let c = col; c <= n; c++) m[r][c] -= factor * m[col][c];
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

// Normal equations for y ≈ Σ β[n] over the numbers drawn. No intercept: every
// draw has exactly 15 numbers, so a constant is already spanned by the columns.
function normalEquations(rows: Row[]): { xtx: number[][]; xty: number[] } {
  const xtx = Array.from({ length: NUMBERS }, () => new Array<number>(NUMBERS).fill(0));
  const xty = new Array<number>(NUMBERS).fill(0);
  for (const row of rows) {
    for (const a of row.numbers) {
      xty[a - 1] += row.y;
      for (const b of row.numbers) xtx[a - 1][b - 1] += 1;
    }
  }
  return { xtx, xty };
}

// A whisker of ridge keeps the system solvable if some number pattern never varied.
const RIDGE = 1e-9;

function fit(xtx: number[][], xty: number[]): number[] {
  return solve(xtx.map((row, i) => row.map((v, j) => (i === j ? v + RIDGE : v))), xty);
}

const score = (beta: number[], numbers: number[]) => numbers.reduce((sum, n) => sum + beta[n - 1], 0);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;

function longestRun(numbers: number[]): number {
  const sorted = [...numbers].sort((a, b) => a - b);
  let longest = 1;
  let current = 1;
  for (let i = 1; i < sorted.length; i++) {
    current = sorted[i] === sorted[i - 1] + 1 ? current + 1 : 1;
    longest = Math.max(longest, current);
  }
  return longest;
}

// Longest-run buckets. 15 numbers out of 25 always produce a run of at least 2,
// and the extremes are rare, so the ends are pooled.
const RUN_BUCKETS: { label: string; min: number; max: number }[] = [
  { label: 'até 4', min: 0, max: 4 },
  { label: '5', min: 5, max: 5 },
  { label: '6', min: 6, max: 6 },
  { label: '7 ou mais', min: 7, max: 15 },
];

const round1 = (value: number) => Math.round(value * 10) / 10;

function computePublicPopularity(draws: DrawRecord[]): PublicPopularityResponse {
  const rows: Row[] = [];
  for (const draw of draws) {
    const share = draw.prizeShare;
    const t11 = share && tier(share, 11);
    const t14 = share && tier(share, 14);
    if (!share || !t11 || !t14 || !(share.sales > 0) || !(t11.winners > 0)) continue;
    rows.push({
      numbers: draw.numbers,
      y: Math.log(t11.winners / share.sales),
      winners14PerSale: t14.winners / share.sales,
      prize14: t14.prize,
    });
  }

  if (rows.length < MIN_DRAWS) {
    return { basedOnDraws: rows.length, minDraws: MIN_DRAWS, fitPct: 0, numbers: [], prizeByPopularity: [], winnersByRun: [] };
  }

  const { xtx, xty } = normalEquations(rows);
  const beta = fit(xtx, xty);
  const betaMean = mean(beta);

  const yMean = mean(rows.map((r) => r.y));
  const sse = rows.reduce((sum, r) => sum + (r.y - score(beta, r.numbers)) ** 2, 0);
  const sst = rows.reduce((sum, r) => sum + (r.y - yMean) ** 2, 0);

  const numbers = beta
    .map((b, i) => ({ number: i + 1, effectPct: round1((Math.exp(b - betaMean) - 1) * 100) }))
    .sort((a, b) => b.effectPct - a.effectPct || a.number - b.number);

  // Score each draw with a model that never saw it, so the payoff comparison
  // below isn't flattered by the draw having helped fit its own score.
  const heldOutScores = rows.map((row) => {
    const a = xtx.map((r) => [...r]);
    const b = [...xty];
    for (const p of row.numbers) {
      b[p - 1] -= row.y;
      for (const q of row.numbers) a[p - 1][q - 1] -= 1;
    }
    return score(fit(a, b), row.numbers);
  });
  const byScore = rows.map((_, i) => i).sort((a, b) => heldOutScores[a] - heldOutScores[b]);
  const third = Math.floor(rows.length / 3);
  const groups: [PopularityPrizeGroup['group'], number[]][] = [
    ['least', byScore.slice(0, third)],
    ['middle', byScore.slice(third, rows.length - third)],
    ['most', byScore.slice(rows.length - third)],
  ];
  const prizeByPopularity: PopularityPrizeGroup[] = groups.map(([group, indexes]) => ({
    group,
    draws: indexes.length,
    medianPrize14: Math.round(median(indexes.map((i) => rows[i].prize14)) * 100) / 100,
  }));

  const overallWinners14 = mean(rows.map((r) => r.winners14PerSale));
  const winnersByRun: PopularityRunGroup[] = RUN_BUCKETS.map((bucket) => {
    const inBucket = rows.filter((r) => {
      const run = longestRun(r.numbers);
      return run >= bucket.min && run <= bucket.max;
    });
    return {
      run: bucket.label,
      draws: inBucket.length,
      winners14VsAveragePct: inBucket.length
        ? round1((mean(inBucket.map((r) => r.winners14PerSale)) / overallWinners14 - 1) * 100)
        : null,
    };
  });

  return {
    basedOnDraws: rows.length,
    minDraws: MIN_DRAWS,
    fitPct: sst > 0 ? round1((1 - sse / sst) * 100) : 0,
    numbers,
    prizeByPopularity,
    winnersByRun,
  };
}

export { computePublicPopularity };
