'use client';

import { FormEvent, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuth } from '@/components/auth-provider';
import { LiveMeetingRoom, type MediaAccess } from '@/components/live-meeting-room';

type Meeting = { id: string; name: string; description: string | null; startsAt: string; durationMinutes: number; code: string; accessMode: string; participants: Array<{ userId: string; joinedAt: string | null }> };

export default function MeetingsPage() {
  const { can } = useAuth();
  const canCreate = can('meetings', 'create');
  const [meetings, setMeetings] = useState<Meeting[]>([]);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState<Meeting | null>(null);
  const [media, setMedia] = useState<MediaAccess | null>(null);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaError, setMediaError] = useState('');

  const load = async () => {
    try { setMeetings(await api<Meeting[]>('/meetings')); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'Erro ao carregar reuniões'); }
  };
  useEffect(() => { void load(); }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await api('/meetings', { method: 'POST', body: { name: String(form.get('name')), description: String(form.get('description')), startsAt: new Date(String(form.get('date')) + 'T' + String(form.get('time'))).toISOString(), durationMinutes: Number(form.get('duration')), accessMode: String(form.get('access')) } });
      event.currentTarget.reset(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'Erro ao criar reunião'); }
  }

  async function join(value?: string) {
    try {
      const meeting = await api<Meeting>('/meetings/join', { method: 'POST', body: { code: value || code } });
      setJoined(meeting); setError(null); setMedia(null); setMediaError(''); setMediaLoading(true);
      try { setMedia(await api<MediaAccess>(`/meetings/${meeting.id}/media-token`, { method: 'POST' })); }
      catch (e) { setMediaError(e instanceof Error ? e.message : 'O serviço de áudio e vídeo não está configurado.'); }
      finally { setMediaLoading(false); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Reunião não encontrada'); }
  }

  if (joined) return (
    <div className="space-y-4">
      <header className="page-heading"><div><p className="eyebrow">Reunião · {joined.code}</p><h1>{joined.name}</h1></div>{!media && <button className="btn-ghost" onClick={() => { setJoined(null); setMediaError(''); }}>Voltar à agenda</button>}</header>
      {media && <LiveMeetingRoom access={media} onLeave={() => { setJoined(null); setMedia(null); }} />}
      {!media && <section className="card grid min-h-56 place-items-center p-6 text-center"><div><p className="text-sm font-medium">{mediaLoading ? 'Preparando conexão segura…' : 'Reunião validada'}</p><p className="mt-2 max-w-md text-xs leading-5 text-muted">Áudio e vídeo são conectados pelo LiveKit. Câmera, microfone e compartilhamento só são ativados por você. A gravação está desativada.</p>{mediaError && <p role="status" className="mt-3 text-xs text-amber-100">{mediaError}</p>}<button className="btn-ghost mt-3" onClick={() => { setJoined(null); setMediaError(''); }}>Voltar à agenda</button></div></section>}
    </div>
  );

  return (
    <div className="space-y-4">
      <header className="page-heading"><div><p className="eyebrow">Agenda da equipe</p><h1>Reuniões</h1></div></header>
      {error && <p className="error-state" role="alert">{error}</p>}
      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <section className="card overflow-hidden">
          <div className="border-b border-line/70 p-4"><p className="eyebrow">Próximas reuniões</p></div>
          <div className="compact-list">{meetings.map((meeting) => <li key={meeting.id}>
            <div className="flex items-center justify-between gap-3"><div><p className="font-medium">{meeting.name}</p><p className="mt-1 text-xs text-muted">{new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(meeting.startsAt))} · {meeting.durationMinutes} min</p></div><button className="btn-ghost" onClick={() => void join(meeting.code)}>Preparar entrada</button></div>
          </li>)}{meetings.length === 0 && <li className="text-center text-xs text-muted">Nenhuma reunião criada</li>}</div>
        </section>
        <aside className="space-y-4">
          {canCreate && <form onSubmit={create} className="card space-y-3 p-4">
            <p className="eyebrow">Criar reunião</p>
            <input name="name" className="input w-full" placeholder="Nome" required />
            <textarea name="description" className="input min-h-20 w-full resize-none" placeholder="Descrição e pauta" />
            <div className="grid grid-cols-2 gap-2"><input name="date" type="date" className="input" required /><input name="time" type="time" className="input" required /></div>
            <div className="grid grid-cols-2 gap-2"><select name="duration" className="input" defaultValue="30"><option value="30">30 min</option><option value="60">60 min</option><option value="90">90 min</option></select><select name="access" className="input"><option value="TEAM">Equipe</option><option value="PRIVATE">Privada</option></select></div>
            <button className="btn w-full">Criar e gerar link</button>
          </form>}
          <div className="card space-y-3 p-4">
            <p className="eyebrow">Ingresar por código</p>
            <input className="input w-full" value={code} onChange={(event) => setCode(event.target.value.toUpperCase())} placeholder="Código da reunião" />
            <button type="button" className="btn-ghost w-full" onClick={() => void join()}>Validar código</button>
          </div>
        </aside>
      </div>
    </div>
  );
}
