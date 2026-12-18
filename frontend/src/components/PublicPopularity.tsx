import { useEffect, useState } from 'react';
import {
  BarChart, Bar, Cell, XAxis, YAxis, CartesianGrid,
  Tooltip as RechartsTooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import type { TooltipProps } from 'recharts';
import type { ValueType, NameType } from 'recharts/types/component/DefaultTooltipContent';
import { getPublicPopularity } from '../services/api';
import type { PublicPopularityResponse, NumberPopularity, PopularityPrizeGroup } from '@shared/types';
import Tooltip from './Tooltip';

// Two hues for the two directions; orange vs blue stays distinguishable for
// colour-blind readers, and the sign on every label carries the same meaning.
const MORE_PLAYED = '#ea580c';
const LESS_PLAYED = '#2563eb';

const GROUP_LABELS: Record<PopularityPrizeGroup['group'], string> = {
  least: 'Números menos jogados',
  middle: 'Intermediários',
  most: 'Números mais jogados',
};

const pad = (n: number) => String(n).padStart(2, '0');
const signedPct = (value: number) =>
  `${value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' })}%`;
const brl = (value: number) =>
  value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

function ChartTooltip({ active, payload }: TooltipProps<ValueType, NameType>) {
  if (!active || !payload?.length) return null;
  const entry = payload[0].payload as NumberPopularity;
  return (
    <div className="bg-white border border-slate-200 rounded-lg shadow-lg p-3 text-xs">
      <p className="font-semibold text-slate-700">Número {pad(entry.number)}</p>
      <p className="text-slate-600">
        {signedPct(entry.effectPct)} ganhadores de 11 acertos quando ele sai
      </p>
      <p className="text-slate-400">
        {entry.effectPct > 0 ? 'Mais jogado que a média' : entry.effectPct < 0 ? 'Menos jogado que a média' : 'Na média'}
      </p>
    </div>
  );
}

export default function PublicPopularity({ refreshKey = 0 }: { refreshKey?: number }) {
  const [data,    setData]    = useState<PublicPopularityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed,  setFailed]  = useState(false);

  useEffect(() => {
    let cancelled = false;
    getPublicPopularity()
      .then((res) => {
        if (cancelled) return;
        setData(res);
        setFailed(false);
      })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  if (loading && !data) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6">
        <div className="h-5 w-64 bg-slate-200 rounded animate-pulse mb-4" />
        <div className="h-64 bg-slate-100 rounded animate-pulse" />
      </div>
    );
  }

  const title = (
    <h2 className="text-base font-semibold text-slate-700 mb-2">
      <Tooltip content="Não dá para ver as apostas do público, mas elas aparecem no rateio: quando um número muito jogado é sorteado, mais apostas são premiadas. O gráfico mede quanto o total de ganhadores de 11 acertos muda quando cada número sai, descontando os outros números do sorteio.">
        👥 Números Mais Jogados pelo Público
      </Tooltip>
    </h2>
  );

  if (failed && !data) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6">
        {title}
        <p className="text-sm text-red-600">Não foi possível carregar a popularidade dos números.</p>
      </div>
    );
  }
  if (!data) return null;

  if (data.numbers.length === 0) {
    return (
      <div className="bg-white rounded-xl shadow-sm p-6">
        {title}
        <p className="text-sm text-slate-400">
          São necessários pelo menos {data.minDraws} sorteios com dados de premiação (há {data.basedOnDraws}).
          Use &quot;Buscar Novos Resultados&quot; para completar.
        </p>
      </div>
    );
  }

  const most = data.numbers.slice(0, 5).map((n) => pad(n.number)).join(', ');
  const least = data.numbers.slice(-5).reverse().map((n) => pad(n.number)).join(', ');

  return (
    <div className="bg-white rounded-xl shadow-sm p-6">
      {title}
      <p className="text-xs text-slate-500 mb-4">
        Isto <strong className="text-slate-700">não muda a chance de acertar</strong>. Mostra quais números o público aposta mais:
        quando eles saem, mais gente ganha, e os prêmios divididos entre os ganhadores (14 e 15 acertos) ficam menores.
      </p>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600 mb-2">
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: MORE_PLAYED }} />
          Mais jogado que a média (+): {most}
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: LESS_PLAYED }} />
          Menos jogado que a média (−): {least}
        </span>
      </div>

      {/* 25 labelled bars need room: on a narrow screen the chart scrolls sideways instead of squeezing. */}
      <div className="overflow-x-auto">
        <div className="min-w-[640px]">
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={data.numbers} margin={{ top: 8, right: 16, left: -8, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="number" tickFormatter={pad} tick={{ fontSize: 11 }} interval={0} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${v > 0 ? '+' : ''}${v}%`} />
              <RechartsTooltip content={(props) => <ChartTooltip {...props} />} cursor={{ fill: '#f1f5f9' }} />
              <ReferenceLine y={0} stroke="#94a3b8" />
              <Bar dataKey="effectPct" maxBarSize={24} radius={[4, 4, 0, 0] as [number, number, number, number]}>
                {data.numbers.map((n) => (
                  <Cell key={n.number} fill={n.effectPct >= 0 ? MORE_PLAYED : LESS_PLAYED} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-2">Quanto isso valeu no prêmio de 14 acertos</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-800 text-white text-left">
                <th className="px-4 py-2 font-semibold">Sorteios com…</th>
                <th className="px-4 py-2 font-semibold text-center">Sorteios</th>
                <th className="px-4 py-2 font-semibold text-right">Prêmio mediano</th>
              </tr>
            </thead>
            <tbody>
              {data.prizeByPopularity.map((g, i) => (
                <tr key={g.group} className={`border-b border-slate-100 ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}`}>
                  <td className="px-4 py-2 text-slate-700">{GROUP_LABELS[g.group]}</td>
                  <td className="px-4 py-2 text-center text-slate-500">{g.draws}</td>
                  <td className="px-4 py-2 text-right font-medium text-slate-700">{brl(g.medianPrize14)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div>
          <h3 className="text-sm font-semibold text-slate-700 mb-2">O público também evita sequências longas</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-slate-800 text-white text-left">
                <th className="px-4 py-2 font-semibold">Maior sequência de consecutivos</th>
                <th className="px-4 py-2 font-semibold text-center">Sorteios</th>
                <th className="px-4 py-2 font-semibold text-right">Ganhadores de 14 vs. média</th>
              </tr>
            </thead>
            <tbody>
              {data.winnersByRun.map((g, i) => (
                <tr key={g.run} className={`border-b border-slate-100 ${i % 2 === 0 ? 'bg-white' : 'bg-slate-50'}`}>
                  <td className="px-4 py-2 text-slate-700">{g.run}</td>
                  <td className="px-4 py-2 text-center text-slate-500">{g.draws}</td>
                  <td className="px-4 py-2 text-right font-medium text-slate-700">
                    {g.winners14VsAveragePct === null ? '—' : signedPct(g.winners14VsAveragePct)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <p className="text-xs text-slate-400 mt-4">
        Baseado em {data.basedOnDraws} sorteios com dados de premiação. Os números sorteados explicam{' '}
        {data.fitPct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% da variação no total de ganhadores de 11 acertos.
      </p>
    </div>
  );
}
