import express, { Request, Response } from 'express';
import Draw from '../models/Draw.js';
import { fetchLatest } from '../services/scraper.js';
import { computeSequentialStreaks } from '../services/streaks.js';
import { computePairCounts } from '../services/pairs.js';
import { computeRepeatRate } from '../services/repeatRate.js';
import { scorePendingTickets } from '../services/scoring.js';
import { fillMissingPrizeShares } from '../services/prizeShare.js';
import { computeSuggestedTicket, SuggestionConstraintError } from '../services/suggestion.js';
import { computeGravityPrediction } from '../services/gravityPrediction.js';
import { computePublicPopularity } from '../services/popularity.js';
import type { StatsResponse, MonthlyEntry, GravityCategory, DrawInput, RecencyEntry, SequentialStreakResponse, PairsResponse, RepeatRateResponse, SuggestedTicketResponse, GravityPredictionResponse, PublicPopularityResponse } from '../../shared/types/index.js';

const router = express.Router();

interface CategoryCountRow {
  _id: GravityCategory;
  count: number;
}

interface MonthlyAggRow {
  _id: { year: number; month: number };
  total: number;
  highGravity: number;
  midGravity: number;
  smallGravity: number;
}

interface AvgSumAggRow {
  _id: null;
  avgSum: number;
}

// ── GET /api/draws ──────────────────────────────────────────────────────────
router.get('/', async (req: Request, res: Response) => {
  try {
    const page  = Math.max(1, parseInt(String(req.query.page))  || 1);
    const limit = Math.min(100, parseInt(String(req.query.limit)) || 20);
    const skip  = (page - 1) * limit;
    const filter: Record<string, unknown> = {};

    if (req.query.category) filter.category = String(req.query.category);
    if (req.query.month) {
      const [y, m] = String(req.query.month).split('-');
      filter.date = {
        $gte: new Date(`${y}-${m}-01`),
        $lt:  new Date(parseInt(m) === 12
          ? `${parseInt(y) + 1}-01-01`
          : `${y}-${String(parseInt(m) + 1).padStart(2, '0')}-01`),
      };
    }

    const [draws, total] = await Promise.all([
      Draw.find(filter).sort({ concurso: -1 }).skip(skip).limit(limit),
      Draw.countDocuments(filter),
    ]);

    res.json({
      draws,
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/stats ────────────────────────────────────────────────────
router.get('/stats', async (_req: Request, res: Response) => {
  try {
    const [categoryCounts, monthlyRaw, latest, avgSumRaw] = await Promise.all([
      Draw.aggregate<CategoryCountRow>([
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
      Draw.aggregate<MonthlyAggRow>([
        {
          $group: {
            _id: {
              year:  { $year: '$date' },
              month: { $month: '$date' },
            },
            total:        { $sum: 1 },
            highGravity:  { $sum: { $cond: [{ $eq: ['$category', 'high-gravity'] },  1, 0] } },
            midGravity:   { $sum: { $cond: [{ $eq: ['$category', 'mid-gravity'] },   1, 0] } },
            smallGravity: { $sum: { $cond: [{ $eq: ['$category', 'small-gravity'] }, 1, 0] } },
          },
        },
        { $sort: { '_id.year': 1, '_id.month': 1 } },
      ]),
      Draw.findOne().sort({ concurso: -1 }),
      Draw.aggregate<AvgSumAggRow>([
        { $project: { sum: { $sum: '$numbers' } } },
        { $group: { _id: null, avgSum: { $avg: '$sum' } } },
      ]),
    ]);

    const cats: Record<GravityCategory, number> = {
      'high-gravity': 0,
      'mid-gravity': 0,
      'small-gravity': 0,
    };
    for (const c of categoryCounts) cats[c._id] = c.count;
    const total = Object.values(cats).reduce((a, b) => a + b, 0);

    const monthly: MonthlyEntry[] = monthlyRaw.map((m) => ({
      month:        `${m._id.year}-${String(m._id.month).padStart(2, '0')}`,
      label:        new Date(m._id.year, m._id.month - 1).toLocaleString('pt-BR', { month: 'short', year: '2-digit' }),
      total:        m.total,
      highGravity:  m.highGravity,
      midGravity:   m.midGravity,
      smallGravity: m.smallGravity,
      special:      m.midGravity + m.smallGravity,
    }));

    const avgSum = avgSumRaw[0] ? Math.round(avgSumRaw[0].avgSum * 10) / 10 : 0;

    const latestPrizes = latest?.prizeShare;

    const response: StatsResponse = {
      total,
      categories: cats,
      monthly,
      latestConcurso: latest?.concurso ?? 0,
      avgSum,
      ...(latest && latestPrizes && latestPrizes.nextJackpotEstimate > 0
        ? {
            nextDraw: {
              concurso: latest.concurso + 1,
              jackpotEstimate: latestPrizes.nextJackpotEstimate,
              rollover: latestPrizes.rollover,
            },
          }
        : {}),
    };
    res.json(response);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/recency ──────────────────────────────────────────────────
router.get('/recency', async (_req: Request, res: Response) => {
  try {
    interface RecencyAggRow { _id: number; lastDate: Date; lastConcurso: number }

    const [rows, latestDraw] = await Promise.all([
      Draw.aggregate<RecencyAggRow>([
        { $unwind: '$numbers' },
        { $group: { _id: '$numbers', lastDate: { $max: '$date' }, lastConcurso: { $max: '$concurso' } } },
        { $sort: { _id: 1 } },
      ]),
      Draw.findOne().sort({ concurso: -1 }).select('concurso -_id'),
    ]);

    const latestConcurso = latestDraw?.concurso ?? 0;

    const recency: RecencyEntry[] = rows.map((r) => ({
      number:      r._id,
      lastDate:    r.lastDate.toISOString().slice(0, 10),
      drawsAbsent: latestConcurso - r.lastConcurso,
    }));

    // Fill any missing numbers (1-25) that have never appeared (edge case)
    const seen = new Set(recency.map((r) => r.number));
    for (let n = 1; n <= 25; n++) {
      if (!seen.has(n)) recency.push({ number: n, lastDate: '', drawsAbsent: 9999 });
    }

    recency.sort((a, b) => b.drawsAbsent - a.drawsAbsent);

    res.json(recency);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/streaks/sequential ───────────────────────────────────────
router.get('/streaks/sequential', async (_req: Request, res: Response) => {
  try {
    const draws = await Draw.find().sort({ concurso: 1 }).select('numbers -_id');

    const streaks: SequentialStreakResponse = computeSequentialStreaks(draws)
      .sort((a, b) => b.currentStreak - a.currentStreak);

    res.json(streaks);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/pairs ────────────────────────────────────────────────────
router.get('/pairs', async (_req: Request, res: Response) => {
  try {
    const draws = await Draw.find().select('numbers -_id');
    const pairs: PairsResponse = computePairCounts(draws);
    res.json(pairs);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/repeat-rate ──────────────────────────────────────────────
router.get('/repeat-rate', async (_req: Request, res: Response) => {
  try {
    const draws = await Draw.find().sort({ concurso: 1 }).select('concurso numbers -_id');
    const result: RepeatRateResponse = computeRepeatRate(draws);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/suggested-ticket ─────────────────────────────────────────
// Computed fresh from the current draw history on every request — nothing is
// cached or persisted, so it always reflects the latest result in the DB.
// Optional ?targetCategory=small-gravity|mid-gravity|high-gravity constrains
// the ticket to that gravity category; omitted keeps the unconstrained result.
router.get('/suggested-ticket', async (req: Request, res: Response) => {
  try {
    const raw = req.query.targetCategory;
    let targetCategory: GravityCategory | undefined;
    if (raw !== undefined) {
      if (raw !== 'small-gravity' && raw !== 'mid-gravity' && raw !== 'high-gravity') {
        res.status(400).json({ error: 'targetCategory inválido. Use small-gravity, mid-gravity ou high-gravity.' });
        return;
      }
      targetCategory = raw;
    }
    const draws = await Draw.find().sort({ concurso: 1 }).select('concurso numbers -_id');
    const suggestion: SuggestedTicketResponse = computeSuggestedTicket(draws, targetCategory);
    res.json(suggestion);
  } catch (err) {
    if (err instanceof SuggestionConstraintError) {
      res.status(422).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/gravity-prediction ───────────────────────────────────────
router.get('/gravity-prediction', async (_req: Request, res: Response) => {
  try {
    const draws = await Draw.find().sort({ concurso: 1 }).select('category -_id');
    const prediction: GravityPredictionResponse = computeGravityPrediction(draws);
    res.json(prediction);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/public-popularity ────────────────────────────────────────
// Which numbers the betting public plays more or less than average, inferred
// from the prize data. Only draws whose prizes have been fetched take part.
router.get('/public-popularity', async (_req: Request, res: Response) => {
  try {
    const draws = await Draw.find({ prizeShare: { $exists: true } }).select('numbers prizeShare -_id').lean();
    const popularity: PublicPopularityResponse = computePublicPopularity(draws);
    res.json(popularity);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/draws/:concurso────────────────────────────────────────────────
router.get('/:concurso', async (req: Request, res: Response) => {
  try {
    const draw = await Draw.findOne({ concurso: parseInt(req.params.concurso) });
    if (!draw) {
      res.status(404).json({ error: 'Draw not found' });
      return;
    }
    res.json(draw);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// How many draws without prize data each fetch tops up. Keeps the request short
// while still clearing a backlog over a few clicks; `npm run backfill:prizes`
// does the whole history in one go.
const PRIZE_SHARES_PER_FETCH = 10;

// ── POST /api/draws/fetch ───────────────────────────────────────────────────
router.post('/fetch', async (_req: Request, res: Response) => {
  try {
    const latest = await Draw.findOne().sort({ concurso: -1 });
    const afterConcurso = latest?.concurso ?? 0;

    const newDraws = await fetchLatest(afterConcurso);

    if (newDraws.length === 0) {
      // Still worth a pass: the latest draw's prizes may have been settled since.
      await fillMissingPrizeShares(PRIZE_SHARES_PER_FETCH);
      return res.json({ inserted: 0, modified: 0, message: 'Already up to date.' });
    }

    const ops = newDraws.map((d: DrawInput) => ({
      updateOne: {
        filter: { concurso: d.concurso },
        update: { $set: d },
        upsert: true,
      },
    }));

    const result = await Draw.bulkWrite(ops);
    await scorePendingTickets(newDraws.map((d: DrawInput) => ({ concurso: d.concurso, numbers: d.numbers })));
    await fillMissingPrizeShares(PRIZE_SHARES_PER_FETCH);

    res.json({
      inserted: result.upsertedCount,
      modified: result.modifiedCount,
      message:  `${result.upsertedCount} new draw(s) added.`,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
