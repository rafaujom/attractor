import {
  ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Legend,
  Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import type { RepeatRateResponse } from '@shared/types';
import Tooltip from './Tooltip';
import { overlapChance, EXPECTED_OVERLAP } from '../utils/chance';

interface Props {
  data: RepeatRateResponse | null;
  loading: boolean;
}

export default function RepeatRateChart({ data, loading }: Props) {
  if (loading) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6">
        <div className="h-5 w-56 bg-slate-200 rounded animate-pulse mb-4" />
        <div className="h-64 bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }
  if (!data?.entries?.length) return null;

  // Each entry compares one draw with the one before it.
  const comparisons = data.entries.length;
  const chartData = Object.entries(data.distribution).map(([repeats, count]) => ({
    repeats: Number(repeats),
    count,
    expected: Math.round(overlapChance(Number(repeats)) * comparisons * 10) / 10,
  }));

  const latest = data.entries[data.entries.length - 1];

  return (
    <div className="bg-white rounded-xl shadow-sm p-6">
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-base font-semibold text-slate-700">
          <Tooltip content={`Baseado em ${comparisons + 1} sorteios de um processo independente-aleatório — cada sorteio não depende do anterior. O número típico de repetições descreve a frequência histórica, não a probabilidade futura. A linha "pelo acaso" mostra quantos sorteios cairiam em cada valor se os números fossem sorteados ao acaso.`}>
            🔁 Repetição em Relação ao Sorteio Anterior
          </Tooltip>
        </h2>
        <span className="text-sm text-slate-500">
          Média histórica: <strong className="text-slate-700">{data.average}</strong> números repetidos por sorteio
          {' '}· pelo acaso: <strong className="text-slate-700">{EXPECTED_OVERLAP.toFixed(1)}</strong>
        </span>
      </div>
      <p className="text-xs text-slate-500 mb-4">
        Concurso {latest.concurso} repetiu <strong className="text-slate-700">{latest.repeats}</strong> número(s) do concurso {latest.previousConcurso}.
      </p>
      <ResponsiveContainer width="100%" height={280}>
        <ComposedChart data={chartData} margin={{ top: 4, right: 16, left: -20, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" />
          <XAxis dataKey="repeats" tick={{ fontSize: 11 }} />
          <YAxis tick={{ fontSize: 11 }} />
          <RechartsTooltip labelFormatter={(repeats) => `${repeats} números repetidos`} />
          <Legend iconSize={10} wrapperStyle={{ fontSize: 12 }} formatter={(value: string) => <span className="text-slate-600">{value}</span>} />
          <ReferenceLine x={Math.round(data.average)} stroke="#e74c3c" strokeDasharray="4 4" />
          <Bar dataKey="count" name="Sorteios" fill="#2563eb" radius={[4, 4, 0, 0] as [number, number, number, number]} />
          <Line dataKey="expected" name="Pelo acaso" type="linear" stroke="#475569" strokeWidth={2} dot={{ r: 3, fill: '#475569' }} activeDot={{ r: 5 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
