'use client';

import { useCallback, useEffect, useState } from 'react';
import { EmptyState, PageHeading } from '@/components/design-system';
import { api } from '@/lib/api';

type Summary = {
  generatedAt: string;
  period: string;
  workforce: { activeEmployees: number; working: number; onBreak: number; offDuty: number; departments: Array<{ id: string; name: string; employees: number; workedSeconds: number }> };
  attendance: { workedSeconds: number; averagePerActiveEmployeeSeconds: number; changePercent: number | null };
  projects: { active: number; total: number; pendingTasks: number; overdueTasks: number; tasksByStatus: Record<string, number> };
  source: string;
};

const fmt = (seconds: number) => `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;

export default function MonitorPage() {
  const [period, setPeriod] = useState('30d');
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setSummary(await api<Summary>(`/monitor?period=${period}`)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar os indicadores.'); }
    finally { setLoading(false); }
  }, [period]);
  useEffect(() => { void load(); }, [load]);

  return <div className="space-y-4">
    <PageHeading eyebrow="Operações · visão agregada" title="Monitoramento" description="Indicadores de jornada e projetos da organização, calculados a partir de registros persistidos." actions={<select className="input" aria-label="Período" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="7d">7 dias</option><option value="30d">30 dias</option><option value="90d">90 dias</option></select>} />
    {error && <div role="alert" className="rounded-md border border-red-400/30 bg-red-400/5 p-3 text-xs text-red-200">{error}<button className="ml-3 underline" onClick={() => void load()}>Tentar novamente</button></div>}
    {loading && <p className="py-8 text-center text-xs text-muted">Carregando indicadores…</p>}
    {!loading && summary && <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[["Pessoas ativas", summary.workforce.activeEmployees], ["Em jornada", summary.workforce.working], ["Em intervalo", summary.workforce.onBreak], ["Fora de jornada", summary.workforce.offDuty]].map(([label, value]) => <article className="card p-4" key={label}><p className="text-xs text-muted">{label}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p></article>)}
      </section>
      <section className="grid gap-3 lg:grid-cols-2">
        <article className="card p-4"><h2 className="text-sm font-semibold">Jornada no período</h2><p className="mt-3 text-2xl font-semibold">{fmt(summary.attendance.workedSeconds)}</p><p className="mt-1 text-xs text-muted">Média por pessoa ativa: {fmt(summary.attendance.averagePerActiveEmployeeSeconds)}{summary.attendance.changePercent !== null && ` · ${summary.attendance.changePercent > 0 ? '+' : ''}${summary.attendance.changePercent}% vs. período anterior`}</p><ul className="mt-4 divide-y divide-line/60">{summary.workforce.departments.map((department) => <li className="flex justify-between gap-3 py-2 text-xs" key={department.id}><span>{department.name} <span className="text-muted">· {department.employees} pessoas</span></span><span className="tabular-nums">{fmt(department.workedSeconds)}</span></li>)}</ul>{!summary.workforce.departments.length && <EmptyState title="Sem departamentos" description="Os dados de jornada aparecerão aqui quando houver registros no período." />}</article>
        <article className="card p-4"><h2 className="text-sm font-semibold">Projetos e tarefas</h2><div className="mt-4 grid grid-cols-2 gap-2"><div className="rounded border border-line/60 p-3"><p className="text-xs text-muted">Projetos ativos</p><p className="mt-1 text-xl font-semibold">{summary.projects.active}<span className="text-xs text-muted"> / {summary.projects.total}</span></p></div><div className="rounded border border-line/60 p-3"><p className="text-xs text-muted">Tarefas em aberto</p><p className="mt-1 text-xl font-semibold">{summary.projects.pendingTasks}</p></div><div className="rounded border border-line/60 p-3"><p className="text-xs text-muted">Tarefas atrasadas</p><p className="mt-1 text-xl font-semibold">{summary.projects.overdueTasks}</p></div></div><ul className="mt-3 divide-y divide-line/60">{Object.entries(summary.projects.tasksByStatus).map(([status, count]) => <li className="flex justify-between py-2 text-xs" key={status}><span>{({ TODO: 'A fazer', IN_PROGRESS: 'Em andamento', REVIEW: 'Em revisão', DONE: 'Concluída' } as Record<string, string>)[status] ?? status}</span><span>{count}</span></li>)}</ul></article>
      </section>
      <p className="text-[10px] text-muted">{summary.source} · Atualizado em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(summary.generatedAt))}. A consulta foi registrada na auditoria.</p>
    </>}
  </div>;
}
