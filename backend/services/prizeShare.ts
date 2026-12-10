import Draw from '../models/Draw.js';
import { fetchPrizeShare } from './scraper.js';

// Pause between Caixa requests so a long backfill stays polite.
const REQUEST_GAP_MS = 250;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// Fills in the official prize breakdown for draws that don't have it, newest
// first. asloterias only lists the drawn numbers, so every draw scraped from
// there needs this second pass, as does any draw fetched before its prizes were
// settled. Stops at the first failed request instead of hammering an API that
// is down or refusing us; whatever is left is picked up by the next call.
export async function fillMissingPrizeShares(limit?: number): Promise<{ filled: number; remaining: number }> {
  const query = Draw.find({ prizeShare: { $exists: false } }).sort({ concurso: -1 }).select('concurso -_id');
  if (limit !== undefined) query.limit(limit);
  const missing = await query.lean();

  let filled = 0;
  for (const { concurso } of missing) {
    let prizeShare;
    try {
      prizeShare = await fetchPrizeShare(concurso);
    } catch (err) {
      console.error(`Failed to fetch prize share for #${concurso}:`, err instanceof Error ? err.message : String(err));
      break;
    }
    if (prizeShare) {
      await Draw.updateOne({ concurso }, { $set: { prizeShare } });
      filled += 1;
    }
    await sleep(REQUEST_GAP_MS);
  }

  const remaining = await Draw.countDocuments({ prizeShare: { $exists: false } });
  return { filled, remaining };
}
