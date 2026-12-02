'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { api } from '@/lib/api';
import type { TimeEntry, TimeEntryType } from '@/lib/types';

type Draft = { type: TimeEntryType; time: string; replacesEntryId: string };
type Proposed = { type: TimeEntryType; recordedAt: string; note?: string; replacesEntryId?: string };
type Adjustment = { id: string; requestDate: string; timezoneOffsetMinutes: number; reason: string; proposedEntries: Proposed[]; status: 'PENDING' | 'APPROVED' | 'REJECTED'; decisionNote: string | null; createdAt: string; user?: { id: string; name: string; email: string } | null };
const TYPES: Array<[TimeEntryType, string]> = [['CLOCK_IN', 'Entrada'], ['BREAK_START', 'Início da pausa'], ['BREAK_END', 'Fim da pausa'], ['CLOCK_OUT', 'Saída']];
const dateOnly = (value: string) => { const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(value)); return `${parts.find((x) => x.type === 'year')?.value}-${parts.find((x) => x.type === 'month')?.value}-${parts.find((x) => x.type === 'day')?.value}`; };
const clock = (value: string) => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));

export function TimeAdjustments({ history, canRequest, canApprove, onUpdated }: { history: TimeEntry[]; canRequest: boolean; canApprove: boolean; onUpdated: () => void }) {
  const [own, setOwn] = useState<Adjustment[]>([]);
  const [pending, setPending] = useState<Adjustment[]>([]);
  const [date, setDate] = useState(dateOnly(new Date().toISOString()));
  const [reason, setReason] = useState('');
  const [drafts, setDrafts] = useState<Draft[]>([{ type: 'CLOCK_IN', time: '09:00', replacesEntryId: '' }]);
  const [decisionNote, setDecisionNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    try {
      const requests = await api<Adjustment[]>('/time/adjustments'); setOwn(requests);
      if (canApprove) setPending(await api<Adjustment[]>('/time/adjustments/pending'));
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar as solicitações.'); }
  }, [canApprove]);
  useEffect(() => { void load(); }, [load]);
  if (!canRequest && !canApprove) return null;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError('');
    const timezoneOffsetMinutes = new Date(`${date}T12:00:00`).getTimezoneOffset();
    try {
      await api('/time/adjustments', { method: 'POST', body: { reason, requestDate: date, timezoneOffsetMinutes, entries: drafts.map((draft) => ({ type: draft.type, recordedAt: new Date(`${date}T${draft.time}:00`).toISOString(), ...(draft.replacesEntryId ? { replacesEntryId: draft.replacesEntryId } : {}) })) } });
      setReason(''); setDrafts([{ type: 'CLOCK_IN', time: '09:00', replacesEntryId: '' }]); await load(); onUpdated();
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível enviar a solicitação.'); }
    finally { setBusy(false); }
  }

  async function decide(id: string, status: 'APPROVED' | 'REJECTED') {
    setBusy(true); setError('');
    try { await api(`/time/adjustments/${id}/decision`, { method: 'PATCH', body: { status, decisionNote } }); setDecisionNote(''); await load(); onUpdated(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível registrar a decisão.'); }
    finally { setBusy(false); }
  }

  return <div className="space-y-4">
    {error && <p role="alert" className="rounded-md border border-red-400/30 bg-red-400/5 p-3 text-xs text-red-200">{error}</p>}
    {canRequest && <form onSubmit={submit} className="card space-y-3 p-4"><div><p className="eyebrow">Registro auditável</p><h2 className="mt-1 text-sm font-semibold">Solicitar ajuste de jornada</h2><p className="mt-1 text-[10px] text-muted">Os registros originais permanecem preservados. Um ajuste só entra nos cálculos após aprovação de um gerente.</p></div><div className="grid gap-3 sm:grid-cols-2"><label className="text-xs text-muted">Data<input className="input mt-1 w-full" type="date" value={date} max={dateOnly(new Date().toISOString())} min={dateOnly(new Date(Date.now() - 30 * 86_400_000).toISOString())} onChange={(e) => setDate(e.target.value)} required /></label><label className="text-xs text-muted">Motivo<textarea className="input mt-1 min-h-10 w-full" value={reason} onChange={(e) => setReason(e.target.value)} minLength={5} maxLength={1000} placeholder="Explique o que precisa ser corrigido" required /></label></div><div className="space-y-2">{drafts.map((draft, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1fr_130px_1.5fr_auto]"><label className="sr-only" htmlFor={`adjustment-type-${index}`}>Tipo do evento</label><select id={`adjustment-type-${index}`} className="input" value={draft.type} onChange={(e) => setDrafts((items) => items.map((item, i) => i === index ? { ...item, type: e.target.value as TimeEntryType } : item))}>{TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><label className="sr-only" htmlFor={`adjustment-time-${index}`}>Horário</label><input id={`adjustment-time-${index}`} className="input" type="time" value={draft.time} onChange={(e) => setDrafts((items) => items.map((item, i) => i === index ? { ...item, time: e.target.value } : item))} required /><label className="sr-only" htmlFor={`adjustment-replace-${index}`}>Registro original a substituir</label><select id={`adjustment-replace-${index}`} className="input min-w-0" value={draft.replacesEntryId} onChange={(e) => setDrafts((items) => items.map((item, i) => i === index ? { ...item, replacesEntryId: e.target.value } : item))}><option value="">Adicionar novo registro</option>{history.filter((entry) => dateOnly(entry.recordedAt) === date).map((entry) => <option key={entry.id} value={entry.id}>{TYPES.find(([type]) => type === entry.type)?.[1]} · {clock(entry.recordedAt)}{entry.adjustmentRequestId ? ' · Ajustado' : ''}</option>)}</select>{drafts.length > 1 && <button type="button" className="btn-ghost" onClick={() => setDrafts((items) => items.filter((_, i) => i !== index))} aria-label="Remover evento">×</button>}</div>)}</div><div className="flex flex-wrap justify-between gap-2"><button type="button" className="btn-ghost text-xs" disabled={drafts.length >= 8} onClick={() => setDrafts((items) => [...items, { type: 'CLOCK_OUT', time: '17:00', replacesEntryId: '' }])}>Adicionar evento</button><button type="submit" className="btn" disabled={busy || reason.trim().length < 5}>{busy ? 'Enviando…' : 'Enviar para aprovação'}</button></div></form>}

    {canApprove && <section className="card overflow-hidden"><div className="border-b border-line/60 p-4"><p className="eyebrow">Gestão</p><h2 className="mt-1 text-sm font-semibold">Solicitações pendentes <span className="text-muted">({pending.length})</span></h2></div>{pending.length ? <div className="divide-y divide-line/60">{pending.map((request) => <article key={request.id} className="space-y-3 p-4"><div><p className="text-xs font-semibold">{request.user?.name ?? 'Colaborador'} · {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(`${request.requestDate.slice(0, 10)}T12:00:00`))}</p><p className="mt-1 text-xs text-muted">{request.reason}</p></div><ul className="flex flex-wrap gap-x-4 gap-y-1">{request.proposedEntries.map((entry, index) => <li className="text-[10px] text-muted" key={`${entry.type}-${entry.recordedAt}-${index}`}>{TYPES.find(([type]) => type === entry.type)?.[1]} · {clock(entry.recordedAt)}{entry.replacesEntryId ? ' · substitui registro' : ' · novo registro'}</li>)}</ul><div className="flex flex-wrap gap-2"><input className="input min-w-[180px] flex-1" maxLength={500} aria-label="Observação da decisão" placeholder="Observação opcional" value={decisionNote} onChange={(e) => setDecisionNote(e.target.value)} /><button className="btn-secondary" disabled={busy} onClick={() => void decide(request.id, 'REJECTED')}>Recusar</button><button className="btn" disabled={busy} onClick={() => void decide(request.id, 'APPROVED')}>Aprovar</button></div></article>)}</div> : <p className="p-5 text-xs text-muted">Nenhuma solicitação aguarda decisão.</p>}</section>}

    <section className="card overflow-hidden"><div className="border-b border-line/60 p-4"><h2 className="text-sm font-semibold">Minhas solicitações</h2></div>{own.length ? <ul className="divide-y divide-line/60">{own.map((request) => <li key={request.id} className="flex flex-wrap items-start justify-between gap-3 p-4"><div><p className="text-xs font-medium">{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(`${request.requestDate.slice(0, 10)}T12:00:00`))} · {request.proposedEntries.length} evento(s)</p><p className="mt-1 text-[10px] text-muted">{request.reason}</p>{request.decisionNote && <p className="mt-1 text-[10px] text-muted">Decisão: {request.decisionNote}</p>}</div><span className={`rounded px-2 py-1 text-[9px] ${request.status === 'APPROVED' ? 'bg-emerald-400/10 text-emerald-200' : request.status === 'REJECTED' ? 'bg-red-400/10 text-red-200' : 'bg-amber-300/10 text-amber-100'}`}>{request.status === 'APPROVED' ? 'Aprovada' : request.status === 'REJECTED' ? 'Recusada' : 'Pendente'}</span></li>)}</ul> : <p className="p-4 text-xs text-muted">Nenhuma solicitação enviada.</p>}</section>
  </div>;
}
