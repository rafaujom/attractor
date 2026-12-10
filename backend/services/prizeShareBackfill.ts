/**
 * Backfill script – fetches the official prize breakdown from Caixa for every
 * draw in MongoDB that doesn't have one yet. Safe to run multiple times: draws
 * already filled are skipped, and a run cut short resumes where it stopped.
 *
 * Usage:  npm run backfill:prizes
 */

import { fileURLToPath } from 'url';
import path from 'path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { fillMissingPrizeShares } from './prizeShare.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

async function backfill(): Promise<void> {
  await mongoose.connect(process.env.MONGODB_URI!);
  console.log('✅  MongoDB connected');

  const { filled, remaining } = await fillMissingPrizeShares();
  console.log(`✅  Prize share filled for ${filled} draw(s); ${remaining} still missing`);
  await mongoose.disconnect();
}

backfill().catch((err: Error) => {
  console.error('❌ Backfill error:', err.message);
  process.exit(1);
});
