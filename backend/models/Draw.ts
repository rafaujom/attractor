import mongoose from 'mongoose';
import type { GravityCategory, PrizeShare, PrizeTier } from '../../shared/types/index.js';

export interface IDrawDocument extends mongoose.Document {
  concurso: number;
  date: Date;
  numbers: number[];
  min: number;
  max: number;
  category: GravityCategory;
  prizeShare?: PrizeShare;
  dateFormatted: string;
}

const prizeTierSchema = new mongoose.Schema<PrizeTier>(
  {
    hits:    { type: Number, required: true },
    winners: { type: Number, required: true },
    prize:   { type: Number, required: true },
  },
  { _id: false }
);

const prizeShareSchema = new mongoose.Schema<PrizeShare>(
  {
    sales:               { type: Number, required: true },
    rollover:            { type: Boolean, required: true },
    nextJackpotEstimate: { type: Number, required: true },
    tiers:               { type: [prizeTierSchema], required: true },
  },
  { _id: false }
);

const drawSchema = new mongoose.Schema<IDrawDocument>(
  {
    concurso: { type: Number, required: true, unique: true },
    date:     { type: Date,   required: true },
    numbers:  { type: [Number], required: true, validate: (v: number[]) => v.length === 15 },
    min:      { type: Number, required: true },
    max:      { type: Number, required: true },
    category: {
      type: String,
      enum: ['high-gravity', 'mid-gravity', 'small-gravity'] as GravityCategory[],
      required: true,
    },
    // Filled in separately from the numbers (see backend/services/prizeShare.ts):
    // a draw exists as soon as its numbers are known, the prizes come later.
    prizeShare: { type: prizeShareSchema, default: undefined },
  },
  { timestamps: true }
);

drawSchema.virtual('dateFormatted').get(function (this: IDrawDocument) {
  return this.date.toLocaleDateString('pt-BR');
});

drawSchema.set('toJSON', { virtuals: true });

export default mongoose.model<IDrawDocument>('Draw', drawSchema);
