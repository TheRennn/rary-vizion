'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeading, EmptyState } from '@/components/design-system';
import { useAuth } from '@/components/auth-provider';
import { api } from '@/lib/api';
import type { Department, TimeEntry } from '@/lib/types';

const EVENT_LABEL: Record<string, string> = { CLOCK_IN: 'Entrada', BREAK_START: 'Início do intervalo', BREAK_END: 'Retorno do intervalo', CLOCK_OUT: 'Saída' };
type ReportEntry = TimeEntry & { employee?: { id: string; name: string; department: { id: string; name: string } | null } | null };
function localDate(value: Date) { return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`; }

export default function ReportsPage() {
  const { can, user } = useAuth();
  const canViewTeam = can('reports', 'view');
  const canExport = can('reports', 'export');
  const today = localDate(new Date());
  const thirtyDaysAgo = new Date(); thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
  const [from, setFrom] = useState(localDate(thirtyDaysAgo));
  const [to, setTo] = useState(today);
  const [departmentId, setDepartmentId] = useState('');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [entries, setEntries] = useState<ReportEntry[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => { if (canViewTeam && user?.role !== 'TEAM_LEADER') void api<Department[]>('/departments').then(setDepartments).catch(() => setDepartments([])); }, [canViewTeam, user?.role]);
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      if (canViewTeam) {
        const params = new URLSearchParams({ from: new Date(`${from}T00:00:00`).toISOString(), to: new Date(`${to}T23:59:59.999`).toISOString() });
        if (departmentId) params.set('departmentId', departmentId);
        const result = await api<{ entries: ReportEntry[] }>(`/time/report?${params.toString()}`); setEntries(result.entries);
      } else {
        const result = await api<TimeEntry[]>('/time/history'); setEntries(result);
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'Erro ao carregar relatório'); }
    finally { setLoading(false); }
  }, [canViewTeam, from, to, departmentId]);
  useEffect(() => { if (from <= to) void load(); }, [load, from, to]);

  function exportCsv() {
    const rows = [[...(canViewTeam ? ['Colaborador', 'Departamento'] : []), 'Data', 'Hora', 'Tipo', 'Observação', 'Origem'], ...entries.map((entry) => {
      const date = new Date(entry.recordedAt);
      return [...(canViewTeam ? [entry.employee?.name ?? '', entry.employee?.department?.name ?? ''] : []), date.toLocaleDateString('pt-BR'), date.toLocaleTimeString('pt-BR'), EVENT_LABEL[entry.type] ?? entry.type, entry.note ?? '', entry.adjustmentRequestId ? 'Ajuste aprovado' : 'Registro original'];
    })];
    const csv = rows.map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(',')).join('\n');
    const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a'); link.href = url; link.download = 'relatorio-jornada.csv'; link.click(); URL.revokeObjectURL(url);
  }

  return <div className="space-y-4">
    <PageHeading eyebrow="Dados auditáveis" title="Relatórios" description={canViewTeam ? 'Registros efetivos de jornada da equipe, incluindo ajustes aprovados e filtros por período e departamento.' : 'Seus registros efetivos de jornada, incluindo ajustes aprovados.'} actions={canExport ? <button className="btn" onClick={exportCsv} disabled={entries.length === 0}>Exportar CSV</button> : undefined} />
    {canViewTeam && <section className="card flex flex-wrap items-end gap-3 p-3"><label className="text-xs text-muted">De<input className="input mt-1 block" type="date" value={from} max={today} onChange={(e) => setFrom(e.target.value)} /></label><label className="text-xs text-muted">Até<input className="input mt-1 block" type="date" value={to} max={today} min={from} onChange={(e) => setTo(e.target.value)} /></label>{user?.role !== 'TEAM_LEADER' && <label className="text-xs text-muted">Departamento<select className="input mt-1 block min-w-44" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}><option value="">Todos</option>{departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}</select></label>}<span className="ml-auto text-[10px] text-muted">{user?.role === 'TEAM_LEADER' ? 'Escopo limitado ao seu departamento' : 'Máximo de 92 dias'}</span></section>}
    {error && <p className="error-state" role="alert">{error}</p>}
    <section className="card overflow-hidden"><div className="border-b border-line/70 p-4"><p className="eyebrow">Relatório de jornada</p><h2 className="mt-1 text-sm font-semibold">{loading ? 'Carregando…' : `${entries.length} registros encontrados`}</h2></div>
      {loading ? <p className="p-6 text-center text-xs text-muted">Carregando registros…</p> : entries.length ? <div className="data-table-scroll"><table className="data-table"><thead><tr>{canViewTeam && <><th>Colaborador</th><th>Departamento</th></>}<th>Data e hora</th><th>Evento</th><th>Observação</th><th>Origem</th></tr></thead><tbody>{entries.map((entry) => <tr key={entry.id}>{canViewTeam && <><td>{entry.employee?.name ?? '—'}</td><td>{entry.employee?.department?.name ?? '—'}</td></>}<td>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(entry.recordedAt))}</td><td>{EVENT_LABEL[entry.type] ?? entry.type}</td><td>{entry.note ?? '—'}</td><td>{entry.adjustmentRequestId ? 'Ajuste aprovado' : 'Original'}</td></tr>)}</tbody></table></div> : <div className="p-6"><EmptyState title="Sem registros neste período" description="Altere o período ou aguarde novos registros de jornada." /></div>}
    </section>
  </div>;
}
