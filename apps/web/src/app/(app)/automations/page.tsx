'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { EmptyState, PageHeading } from '@/components/design-system';
import { useAuth } from '@/components/auth-provider';
import { api } from '@/lib/api';

type Run = { id: string; status: 'RUNNING' | 'SUCCEEDED' | 'FAILED'; summary: string | null; error: string | null; startedAt: string; finishedAt: string | null };
type Automation = { id: string; name: string; frequency: 'DAILY' | 'WEEKLY'; active: boolean; nextRunAt: string; createdAt: string; runs: Run[] };

export default function AutomationsPage() {
  const { can } = useAuth();
  const [items, setItems] = useState<Automation[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => { setLoading(true); try { setItems(await api<Automation[]>('/automations')); setError(''); } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar as automações.'); } finally { setLoading(false); } }, []);
  useEffect(() => { void load(); }, [load]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const form = new FormData(event.currentTarget);
    try { await api('/automations', { method: 'POST', body: { name: String(form.get('name')), frequency: String(form.get('frequency')) } }); event.currentTarget.reset(); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível criar a automação.'); }
    finally { setBusy(false); }
  }

  async function toggle(rule: Automation) {
    try { await api(`/automations/${rule.id}`, { method: 'PATCH', body: { active: !rule.active } }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível atualizar a automação.'); }
  }

  return <div className="space-y-4">
    <PageHeading eyebrow="Resumo operacional agendado" title="Automações" description="Receba resumos automáticos de projetos e tarefas. Execuções e falhas ficam registradas para administradores." />
    {error && <p role="alert" className="rounded-md border border-red-400/30 bg-red-400/5 p-3 text-xs text-red-200">{error}</p>}
    {can('automations', 'create') && <form onSubmit={create} className="card flex flex-wrap items-end gap-3 p-4"><label className="min-w-[220px] flex-1 text-xs text-muted">Nome do resumo<input name="name" className="input mt-1 w-full" placeholder="Ex.: Resumo semanal da equipe" minLength={1} maxLength={80} required /></label><label className="text-xs text-muted">Frequência<select name="frequency" className="input mt-1"><option value="WEEKLY">Semanal</option><option value="DAILY">Diária</option></select></label><button className="btn" disabled={busy}>{busy ? 'Criando…' : 'Criar automação'}</button></form>}
    {loading ? <p className="py-8 text-center text-xs text-muted">Carregando automações…</p> : items.length ? <div className="space-y-3">{items.map((item) => <section className="card overflow-hidden" key={item.id}><div className="flex flex-wrap items-center gap-3 p-4"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><h2 className="truncate text-sm font-semibold">{item.name}</h2><span className={`rounded px-2 py-0.5 text-[9px] ${item.active ? 'bg-emerald-400/10 text-emerald-200' : 'bg-surface2 text-muted'}`}>{item.active ? 'Ativa' : 'Pausada'}</span></div><p className="mt-1 text-[10px] text-muted">Resumo de projetos e tarefas · {item.frequency === 'DAILY' ? 'diário' : 'semanal'} · próxima execução {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.nextRunAt))}</p></div>{can('automations', 'edit') && <button className="btn-secondary" onClick={() => void toggle(item)}>{item.active ? 'Pausar' : 'Ativar'}</button>}</div><div className="border-t border-line/60 px-4 py-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Execuções recentes</p>{item.runs.length ? <ul className="mt-2 divide-y divide-line/50">{item.runs.slice(0, 5).map((run) => <li key={run.id} className="flex flex-wrap justify-between gap-2 py-2 text-[10px]"><span>{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(run.startedAt))} · {run.status === 'SUCCEEDED' ? 'Concluída' : run.status === 'FAILED' ? 'Falhou' : 'Em execução'}</span><span className={run.status === 'FAILED' ? 'text-red-300' : 'text-muted'}>{run.summary ?? run.error ?? 'Aguardando resultado'}</span></li>)}</ul> : <p className="mt-2 text-[10px] text-muted">Nenhuma execução registrada ainda.</p>}</div></section>)}</div> : <EmptyState title="Nenhuma automação criada" description="Crie um resumo diário ou semanal. Ele será enviado à sua caixa de entrada e terá o histórico registrado." />}
    <p className="text-[10px] text-muted">As automações atuais geram somente totais agregados de projetos e tarefas e notificam quem as criou. Elas não enviam mensagens externas, não alteram dados de jornada e não gravam conteúdo de chat.</p>
  </div>;
}
