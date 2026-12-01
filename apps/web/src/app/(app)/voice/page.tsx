'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { LiveMeetingRoom, type MediaAccess } from '@/components/live-meeting-room';
import { PageHeading } from '@/components/design-system';
import { api } from '@/lib/api';

type Meeting = { id: string; name: string; startsAt: string; durationMinutes: number; code: string; accessMode: string; participants: Array<{ userId: string; joinedAt: string | null }> };

export default function VoicePage() {
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [code, setCode] = useState('');
  const [access, setAccess] = useState<MediaAccess | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const load = useCallback(async () => { try { setMeetings(await api<Meeting[]>('/meetings')); } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar as salas.'); } }, []);
  useEffect(() => { void load(); }, [load]);

  async function join(value: string) {
    setLoading(true); setError(''); setAccess(null);
    try {
      const meeting = await api<Meeting>('/meetings/join', { method: 'POST', body: { code: value } });
      setAccess(await api<MediaAccess>(`/meetings/${meeting.id}/media-token`, { method: 'POST' }));
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível entrar na sala.'); }
    finally { setLoading(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void join(code.trim().toUpperCase()); }
  if (access) return <div className="space-y-4"><PageHeading eyebrow="Voz e vídeo" title={access.roomName} /><LiveMeetingRoom access={access} onLeave={() => setAccess(null)} /></div>;

  return <div className="space-y-4">
    <PageHeading eyebrow="Comunicação ao vivo" title="Voz" description="Entre em uma reunião agendada para iniciar áudio, vídeo ou compartilhamento de tela." actions={<Link href="/meetings" className="btn-secondary">Agendar reunião</Link>} />
    <form onSubmit={submit} className="card flex flex-wrap items-end gap-3 p-4"><label className="min-w-[220px] flex-1 text-xs text-muted">Código da reunião<input className="input mt-1 w-full font-mono uppercase" minLength={10} maxLength={10} value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="10 caracteres" required /></label><button className="btn" disabled={loading || code.trim().length !== 10}>{loading ? 'Conectando…' : 'Entrar na sala'}</button></form>
    {error && <p role="alert" className="rounded-md border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">{error}</p>}
    <section className="card overflow-hidden"><div className="border-b border-line/60 p-4"><h2 className="text-sm font-semibold">Reuniões disponíveis</h2><p className="mt-1 text-xs text-muted">Acesso respeita a visibilidade e os convites da reunião.</p></div><ul className="divide-y divide-line/60">{meetings.map((meeting) => <li className="flex flex-wrap items-center gap-3 p-4" key={meeting.id}><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{meeting.name}</p><p className="mt-1 text-[10px] text-muted">{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(meeting.startsAt))} · {meeting.durationMinutes} min · {meeting.accessMode === 'PRIVATE' ? 'Privada' : 'Equipe'}</p></div><button className="btn-secondary" disabled={loading} onClick={() => void join(meeting.code)}>Entrar</button></li>)}{meetings.length === 0 && <li className="p-6 text-center text-xs text-muted">Nenhuma reunião agendada para você. <Link href="/meetings" className="text-primary">Criar reunião</Link></li>}</ul></section>
    <p className="text-[10px] text-muted">LiveKit deve estar configurado na API para ativar as salas. A gravação não está habilitada; as permissões de câmera e microfone são solicitadas pelo navegador após você ativar cada controle.</p>
  </div>;
}
