import mongoose from 'mongoose';
import express, { Request, Response } from 'express';
import Ticket, { ITicketDocument } from '../models/Ticket.js';
import Draw, { IDrawDocument } from '../models/Draw.js';
import Snapshot, { ISnapshotDocument } from '../models/Snapshot.js';
import { scoreTicket } from '../services/scoring.js';
import { captureSnapshot } from '../services/snapshotService.js';
import { buildPickVerdicts, summarizeVerdicts } from '../services/reviewService.js';
import { computeTicketMoneySummary } from '../services/ticketMoney.js';
import type { Ticket as TicketType, Snapshot as SnapshotType, TicketMoneySummary } from '../../shared/types/index.js';

const router = express.Router();

function serialize(t: ITicketDocument): TicketType {
  return {
    id:        t._id.toString(),
    concurso:  t.concurso,
    numbers:   t.numbers,
    matches:   t.matches,
    hasPrize:  t.hasPrize,
    label:     t.label,
    description: t.description,
    createdAt: t.createdAt?.toISOString(),
    snapshotId: t.snapshotId ? t.snapshotId.toString() : undefined,
  };
}

function serializeSnapshot(s: ISnapshotDocument): SnapshotType {
  return {
    id:             s._id.toString(),
    ticketId:       s.ticketId.toString(),
    targetConcurso: s.targetConcurso,
    pickedNumbers:  s.pickedNumbers,
    createdAt:      s.createdAt.toISOString(),
    gravityStats:      s.gravityStats,
    monthlyBreakdown:  s.monthlyBreakdown,
    absenceStreaks:    s.absenceStreaks,
    sequentialStreaks: s.sequentialStreaks,
    numberRecency:     s.numberRecency,
  };
}

// ── GET /api/tickets?concursos=1,2,3 ──────────────────────────────────────────
// Returns the player's saved tickets. When `concursos` is provided, only the
// tickets for those draws are returned (used to hydrate the results table).
router.get('/', async (req: Request, res: Response) => {
  try {
    const raw = typeof req.query.concursos === 'string' ? req.query.concursos : '';
    const concursos = raw
      .split(',')
      .map((s) => Number(s.trim()))
      .filter((n) => Number.isInteger(n));

    const filter = concursos.length > 0 ? { concurso: { $in: concursos } } : {};
    const tickets = await Ticket.find(filter).sort({ concurso: -1 });
    res.json(tickets.map(serialize));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/tickets/pending ───────────────────────────────────────────────────
// Tickets bought for a concurso that hasn't been drawn yet (matches is null).
// Used to render placeholder rows in "Todos os Concursos" before the result exists.
router.get('/pending', async (_req: Request, res: Response) => {
  try {
    const tickets = await Ticket.find({ matches: null }).sort({ concurso: -1 });
    res.json(tickets.map(serialize));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/tickets/money-summary ─────────────────────────────────────────────
// What every saved ticket cost and paid so far, using the official prize paid
// for its tier in its own draw.
router.get('/money-summary', async (_req: Request, res: Response) => {
  try {
    const tickets = await Ticket.find().select('concurso matches -_id').lean();
    const concursos = [...new Set(tickets.map((t) => t.concurso))];
    const draws = await Draw.find({ concurso: { $in: concursos } }).select('concurso prizeShare -_id').lean();

    const summary: TicketMoneySummary = computeTicketMoneySummary(
      tickets,
      new Map(draws.map((d) => [d.concurso, d.prizeShare]))
    );
    res.json(summary);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

const MAX_TICKETS_PER_DRAW = 10;

function validateTicketBody(body: unknown): { concursoNum: number; nums: number[] } | { error: string } {
  const { concurso, numbers } = body as { concurso: unknown; numbers: unknown };

  if (!Number.isInteger(concurso)) {
    return { error: 'A valid concurso number is required.' };
  }
  const concursoNum = concurso as number;

  if (!Array.isArray(numbers) || numbers.length !== 15) {
    return { error: 'Ticket must contain exactly 15 numbers.' };
  }
  const nums = numbers as number[];

  if (nums.some((n) => !Number.isInteger(n) || n < 1 || n > 25)) {
    return { error: 'All numbers must be integers between 1 and 25.' };
  }
  if (new Set(nums).size !== 15) {
    return { error: 'All 15 numbers must be unique.' };
  }

  return { concursoNum, nums };
}

async function scoreForConcurso(
  concursoNum: number,
  nums: number[]
): Promise<{ matches: number | null; hasPrize: boolean | null } | { error: string }> {
  const draw = await Draw.findOne({ concurso: concursoNum });
  if (draw) {
    return scoreTicket(nums, draw.numbers);
  }
  const latest = await Draw.findOne().sort({ concurso: -1 });
  const latestConcurso = latest?.concurso ?? 0;
  if (concursoNum <= latestConcurso) {
    return { error: `Draw #${concursoNum} not found and is not a future concurso.` };
  }
  // concurso is in the future: save as pending, scored later by POST /api/draws/fetch
  return { matches: null, hasPrize: null };
}

// ── POST /api/tickets ─────────────────────────────────────────────────────────
// Creates a new ticket for a draw. Several tickets may exist for the same
// concurso (up to MAX_TICKETS_PER_DRAW). If the draw hasn't happened yet, the
// ticket is saved as pending (matches/hasPrize null); POST /api/draws/fetch scores
// it later once that concurso's result comes in. matches/hasPrize are always
// computed on the server so they can't be spoofed by the client.
router.post('/', async (req: Request, res: Response) => {
  try {
    const { concurso, numbers, label, description } = req.body as {
      concurso: unknown;
      numbers: unknown;
      label?: unknown;
      description?: unknown;
    };

    const validated = validateTicketBody({ concurso, numbers });
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const { concursoNum, nums } = validated;

    const existingCount = await Ticket.countDocuments({ concurso: concursoNum });
    if (existingCount >= MAX_TICKETS_PER_DRAW) {
      res.status(400).json({ error: `Maximum of ${MAX_TICKETS_PER_DRAW} tickets per draw reached.` });
      return;
    }

    const scored = await scoreForConcurso(concursoNum, nums);
    if ('error' in scored) {
      res.status(400).json({ error: scored.error });
      return;
    }
    const { matches, hasPrize } = scored;

    const session = await mongoose.startSession();
    let savedTicket: ITicketDocument;
    try {
      savedTicket = await session.withTransaction(async () => {
        const [ticket] = await Ticket.create(
          [
            {
              concurso: concursoNum,
              numbers: nums,
              matches,
              hasPrize,
              label: typeof label === 'string' && label.trim() ? label.trim() : undefined,
              description:
                typeof description === 'string' && description.trim() ? description.trim() : undefined,
            },
          ],
          { session }
        );

        // Snapshot is captured once, the moment the ticket is first saved, and
        // is never recomputed on later edits — it must reflect what the stats
        // looked like at entry time. If this fails, the whole write rolls back.
        const snapshotData = await captureSnapshot(session);
        const [snapshot] = await Snapshot.create(
          [{ ticketId: ticket._id, targetConcurso: concursoNum, pickedNumbers: nums, ...snapshotData }],
          { session }
        );
        ticket.snapshotId = snapshot._id;
        await ticket.save({ session });

        return ticket;
      });
    } finally {
      await session.endSession();
    }

    res.status(201).json(serialize(savedTicket));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── PUT /api/tickets/:id ───────────────────────────────────────────────────────
// Edits an existing pending ticket (matches is still null — no result yet).
// Scored tickets are permanent history and cannot be edited. The snapshot
// captured at first save is never recomputed on edit.
router.put('/:id', async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (ticket.matches !== null) {
      res.status(400).json({ error: 'Only pending tickets can be edited.' });
      return;
    }

    const { numbers, label, description } = req.body as {
      numbers: unknown;
      label?: unknown;
      description?: unknown;
    };

    const validated = validateTicketBody({ concurso: ticket.concurso, numbers });
    if ('error' in validated) {
      res.status(400).json({ error: validated.error });
      return;
    }
    const { nums } = validated;

    const scored = await scoreForConcurso(ticket.concurso, nums);
    if ('error' in scored) {
      res.status(400).json({ error: scored.error });
      return;
    }

    ticket.numbers = nums;
    ticket.matches = scored.matches;
    ticket.hasPrize = scored.hasPrize;
    ticket.label = typeof label === 'string' && label.trim() ? label.trim() : undefined;
    ticket.description = typeof description === 'string' && description.trim() ? description.trim() : undefined;
    await ticket.save();

    res.json(serialize(ticket));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── DELETE /api/tickets/:id ────────────────────────────────────────────────────
// Removes a pending ticket (matches is still null — no result yet). Scored
// tickets are permanent history and cannot be deleted through this endpoint.
router.delete('/:id', async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }

    if (ticket.matches !== null) {
      res.status(400).json({ error: 'Only pending tickets (not yet drawn) can be removed.' });
      return;
    }

    await Ticket.deleteOne({ _id: ticket._id });
    if (ticket.snapshotId) await Snapshot.deleteOne({ _id: ticket.snapshotId });
    res.json({ deleted: true });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ── GET /api/tickets/:id/snapshot ─────────────────────────────────────────────
// Returns the frozen stats context captured when this ticket was first saved.
router.get('/:id/snapshot', async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!ticket.snapshotId) {
      res.status(404).json({ error: 'No snapshot was captured for this ticket.' });
      return;
    }

    const snapshot = await Snapshot.findById(ticket.snapshotId);
    if (!snapshot) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }

    res.json(serializeSnapshot(snapshot));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

function serializeDrawSummary(d: IDrawDocument) {
  return { concurso: d.concurso, date: d.date.toISOString(), numbers: d.numbers, min: d.min, max: d.max, category: d.category };
}

// ── GET /api/tickets/:id/review ───────────────────────────────────────────────
// Combines the snapshot, the draw result, and a per-number verdict (was the
// pick statistically justified by the data available at entry time?) into a
// single payload for the My Ticket modal's post-draw review tab.
router.get('/:id/review', async (req: Request, res: Response) => {
  try {
    const ticket = await Ticket.findById(req.params.id);
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found.' });
      return;
    }
    if (!ticket.snapshotId) {
      res.status(404).json({ error: 'No snapshot was captured for this ticket.' });
      return;
    }
    if (ticket.matches === null) {
      res.status(400).json({ error: 'Draw result is not available yet for this ticket.' });
      return;
    }

    const snapshot = await Snapshot.findById(ticket.snapshotId);
    if (!snapshot) {
      res.status(404).json({ error: 'Snapshot not found.' });
      return;
    }

    const draw = await Draw.findOne({ concurso: ticket.concurso });
    const previousDraw = await Draw.findOne({ concurso: ticket.concurso - 1 });
    const picks = buildPickVerdicts(snapshot, draw);
    const summary = summarizeVerdicts(picks);

    res.json({
      ticket: serialize(ticket),
      snapshot: serializeSnapshot(snapshot),
      draw: draw ? serializeDrawSummary(draw) : null,
      previousDraw: previousDraw ? serializeDrawSummary(previousDraw) : null,
      matches: ticket.matches,
      hasPrize: ticket.hasPrize,
      picks,
      summary,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

export default router;
