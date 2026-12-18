import { useEffect, useState } from 'react';
import { getTicketMoneySummary } from '../services/api';
import type { TicketMoneySummary as Summary } from '@shared/types';
import Tooltip from './Tooltip';
import { EXPECTED_OVERLAP } from '../utils/chance';

const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const pct = (value: number) => `${value.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`;
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

interface Tile {
  label: string;
  value: string;
  sub: string;
  valueClass?: string;
}

function buildTiles(s: Summary): Tile[] {
  const prizeCount = s.prizes.reduce((sum, p) => sum + p.count, 0);
  const expectedPct = s.spent > 0 ? (s.expectedWon / s.spent) * 100 : 0;

  return [
    {
      label: 'Média de acertos',
      value: s.avgMatches === null ? '—' : s.avgMatches.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      sub: `Pelo acaso: ${EXPECTED_OVERLAP.toLocaleString('pt-BR', { minimumFractionDigits: 2 })} de 15`,
    },
    {
      label: 'Gasto',
      value: brl(s.spent),
      sub: `${plural(s.scoredTickets, 'aposta apurada', 'apostas apuradas')} × ${brl(s.betPrice)}`,
    },
    {
      label: 'Ganho',
      value: brl(s.won),
      sub: prizeCount > 0
        ? s.prizes.map((p) => `${p.count}× ${p.hits} acertos`).join(' · ')
        : 'Nenhum prêmio até agora',
    },
    {
      label: 'Saldo',
      value: brl(s.net),
      sub: 'Ganho menos gasto',
      // The sign in the figure carries the meaning; the colour only reinforces it.
      valueClass: s.net < 0 ? 'text-red-700' : s.net > 0 ? 'text-green-700' : undefined,
    },
    {
      label: 'Retorno',
      value: s.returnPct === null ? '—' : pct(s.returnPct),
      sub: `Pelo acaso: ${pct(expectedPct)} (${brl(s.expectedWon)})`,
    },
  ];
}

export default function TicketMoneySummary({ refreshKey = 0 }: { refreshKey?: number }) {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed,  setFailed]  = useState(false);

  useEffect(() => {
    let cancelled = false;
    getTicketMoneySummary()
      .then((data) => {
        if (cancelled) return;
        setSummary(data);
        setFailed(false);
      })
      .catch(() => { if (!cancelled) setFailed(true); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [refreshKey]);

  return (
    <div className="bg-white rounded-xl shadow-sm p-6">
      <h2 className="text-base font-semibold text-slate-700 mb-4">
        <Tooltip content="Conta cada aposta já apurada como uma aposta simples de 15 números. Os prêmios são os valores oficiais pagos em cada concurso. 'Pelo acaso' é o que apostas aleatórias fazem em média: 9 acertos por aposta e, no retorno, as faixas de prêmio fixo (11 a 13 acertos).">
          💰 Minhas Apostas — Resultado
        </Tooltip>
      </h2>

      {loading && !summary ? (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[...Array(5)].map((_, i) => <div key={i} className="animate-pulse h-24 bg-slate-100 rounded-xl" />)}
        </div>
      ) : failed && !summary ? (
        <p className="text-sm text-red-600">Não foi possível carregar o resultado financeiro.</p>
      ) : summary && summary.scoredTickets === 0 ? (
        <p className="text-sm text-slate-400">Nenhuma aposta apurada ainda.</p>
      ) : summary && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {buildTiles(summary).map((tile) => (
            <div key={tile.label} className="bg-slate-50 rounded-xl p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">{tile.label}</div>
              <div className={`text-xl sm:text-2xl font-semibold mt-1 whitespace-nowrap ${tile.valueClass ?? 'text-slate-800'}`}>{tile.value}</div>
              <div className="text-xs text-slate-500 mt-1">{tile.sub}</div>
            </div>
          ))}
        </div>
      )}

      {summary && summary.pendingTickets > 0 && (
        <p className="text-xs text-slate-500 mt-3">
          🕒 {plural(summary.pendingTickets, 'aposta pendente', 'apostas pendentes')} ({brl(summary.pendingTickets * summary.betPrice)}) fora da conta até o sorteio.
        </p>
      )}
      {summary && summary.unpricedTickets > 0 && (
        <p className="text-xs text-amber-700 mt-3">
          ⚠️ {plural(summary.unpricedTickets, 'aposta apurada ainda não tem', 'apostas apuradas ainda não têm')} os prêmios oficiais do concurso — o ganho pode estar incompleto. Use &quot;Buscar Novos Resultados&quot; para atualizar.
        </p>
      )}
    </div>
  );
}
