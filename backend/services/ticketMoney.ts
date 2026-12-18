import { PRIZE_THRESHOLD } from './scoring.js';
import type { PrizeShare, TicketMoneySummary, TicketPrizeLine } from '../../shared/types/index.js';

// Price of a simple 15-number Lotofácil bet, in R$. Caixa raises it every few
// years; update it here when that happens.
export const SIMPLE_BET_PRICE = 3.5;

// Tiers that pay a fixed amount. 14 and 15 hits split a pool instead, so what
// they paid in one draw says little about what an extra winner would have got.
const FIXED_PRIZE_HITS = [11, 12, 13];

const TICKET_SIZE = 15;
const POOL_SIZE = 25;

function choose(n: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let result = 1;
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i;
  return result;
}

// Chance that a 15-number ticket matches exactly `hits` of the 15 drawn numbers.
function hitProbability(hits: number): number {
  return (
    (choose(TICKET_SIZE, hits) * choose(POOL_SIZE - TICKET_SIZE, TICKET_SIZE - hits)) /
    choose(POOL_SIZE, TICKET_SIZE)
  );
}

const toCents = (value: number) => Math.round(value * 100) / 100;

interface TicketResult {
  concurso: number;
  matches: number | null;
}

// `prizeShares` maps a concurso to its prize breakdown; a concurso missing from
// the map (or mapped to undefined) has no prize data yet.
export function computeTicketMoneySummary(
  tickets: TicketResult[],
  prizeShares: Map<number, PrizeShare | undefined>
): TicketMoneySummary {
  const scored = tickets.filter((t) => t.matches !== null);
  const prizeLines = new Map<number, TicketPrizeLine>();
  let won = 0;
  let expectedWon = 0;
  let unpricedTickets = 0;

  for (const ticket of scored) {
    const prizeShare = prizeShares.get(ticket.concurso);
    if (!prizeShare) {
      unpricedTickets += 1;
      continue;
    }
    const prizeFor = (hits: number) => prizeShare.tiers.find((t) => t.hits === hits)?.prize ?? 0;

    for (const hits of FIXED_PRIZE_HITS) expectedWon += hitProbability(hits) * prizeFor(hits);

    const matches = ticket.matches as number;
    if (matches >= PRIZE_THRESHOLD) {
      const prize = prizeFor(matches);
      won += prize;
      const line = prizeLines.get(matches) ?? { hits: matches, count: 0, amount: 0 };
      line.count += 1;
      line.amount += prize;
      prizeLines.set(matches, line);
    }
  }

  const spent = scored.length * SIMPLE_BET_PRICE;

  return {
    betPrice: SIMPLE_BET_PRICE,
    scoredTickets: scored.length,
    pendingTickets: tickets.length - scored.length,
    avgMatches: scored.length > 0
      ? Math.round((scored.reduce((sum, t) => sum + (t.matches as number), 0) / scored.length) * 100) / 100
      : null,
    spent: toCents(spent),
    won: toCents(won),
    net: toCents(won - spent),
    returnPct: spent > 0 ? Math.round((won / spent) * 1000) / 10 : null,
    expectedWon: toCents(expectedWon),
    prizes: [...prizeLines.values()]
      .sort((a, b) => b.hits - a.hits)
      .map((line) => ({ ...line, amount: toCents(line.amount) })),
    unpricedTickets,
  };
}
