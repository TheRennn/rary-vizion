'use client';

import { useEffect, useRef, useState } from 'react';
import { Room, RoomEvent, Track, type Participant, type Track as LiveTrack } from 'livekit-client';

export interface MediaAccess { url: string; token: string; roomName: string; recording: false }

function renderRoomTracks(room: Room, container: HTMLDivElement) {
  for (const participant of [room.localParticipant, ...room.remoteParticipants.values()]) {
    for (const publication of participant.trackPublications.values()) publication.track?.detach();
  }
  container.replaceChildren();
  const allParticipants: Participant[] = [room.localParticipant, ...room.remoteParticipants.values()];
  for (const participant of allParticipants) {
    for (const publication of participant.trackPublications.values()) {
      const track = publication.track;
      if (!track) continue;
      const element = track.attach(); element.autoplay = true;
      if (track.kind === Track.Kind.Video) {
        element.className = 'h-full w-full rounded-lg bg-black object-cover';
        if (element instanceof HTMLVideoElement) element.playsInline = true;
        const tile = document.createElement('div'); tile.className = 'relative min-h-36 overflow-hidden rounded-lg border border-line/70 bg-black';
        const label = document.createElement('span'); label.className = 'absolute bottom-2 left-2 z-10 rounded bg-black/60 px-2 py-1 text-xs text-white';
        label.textContent = `${participant.name || 'Participante'}${participant === room.localParticipant ? ' (você)' : ''}`;
        tile.append(element, label); container.append(tile);
      } else {
        if (element instanceof HTMLAudioElement) { element.className = 'hidden'; element.muted = participant === room.localParticipant; }
        container.append(element);
      }
    }
  }
}

export function LiveMeetingRoom({ access, onLeave }: { access: MediaAccess; onLeave: () => void }) {
  const roomRef = useRef<Room | null>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const [connected, setConnected] = useState(false);
  const [mic, setMic] = useState(false);
  const [camera, setCamera] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [participants, setParticipants] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [audioBlocked, setAudioBlocked] = useState(false);

  useEffect(() => {
    const room = new Room({ adaptiveStream: true, dynacast: true });
    roomRef.current = room;
    const syncParticipants = () => setParticipants([room.localParticipant.name || 'Você', ...[...room.remoteParticipants.values()].map((participant) => participant.name || 'Participante')]);
    const renderTracks = () => { if (tracksRef.current) renderRoomTracks(room, tracksRef.current); syncParticipants(); };
    room.on(RoomEvent.TrackSubscribed, renderTracks);
    room.on(RoomEvent.TrackUnsubscribed, (track: LiveTrack) => { track.detach(); renderTracks(); });
    room.on(RoomEvent.LocalTrackPublished, renderTracks);
    room.on(RoomEvent.LocalTrackUnpublished, renderTracks);
    room.on(RoomEvent.ParticipantConnected, renderTracks);
    room.on(RoomEvent.ParticipantDisconnected, renderTracks);
    room.on(RoomEvent.AudioPlaybackStatusChanged, () => setAudioBlocked(!room.canPlaybackAudio));
    room.on(RoomEvent.Disconnected, () => { setConnected(false); syncParticipants(); });
    void room.connect(access.url, access.token).then(() => { setConnected(true); syncParticipants(); renderTracks(); }).catch(() => setError('Não foi possível conectar à sala. Confira a rede e tente entrar novamente.'));
    return () => { room.removeAllListeners(); room.disconnect(); roomRef.current = null; };
  }, [access]);

  async function setMedia(kind: 'mic' | 'camera' | 'share') {
    const room = roomRef.current;
    if (!room) return;
    try {
      if (kind === 'mic') { await room.localParticipant.setMicrophoneEnabled(!mic); setMic(!mic); }
      else if (kind === 'camera') { await room.localParticipant.setCameraEnabled(!camera); setCamera(!camera); }
      else { await room.localParticipant.setScreenShareEnabled(!sharing); setSharing(!sharing); }
      const container = tracksRef.current;
      if (container) renderRoomTracks(room, container);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível acessar o dispositivo. Confira as permissões do navegador.'); }
  }

  async function startAudio() { try { await roomRef.current?.startAudio(); setAudioBlocked(false); } catch { setError('Não foi possível iniciar a reprodução de áudio.'); } }
  function leave() { roomRef.current?.disconnect(); onLeave(); }

  return <section className="card space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-sm font-semibold">Sala ao vivo</h2><p className="mt-1 text-xs text-muted">{connected ? `${participants.length} participante(s) conectado(s)` : 'Conectando à sala…'}</p></div><span className="text-[10px] text-muted">Gravação desativada</span></div>
    {error && <p role="alert" className="rounded border border-red-400/30 bg-red-400/5 p-2 text-xs text-red-200">{error}</p>}
    {audioBlocked && <button className="btn-secondary" onClick={() => void startAudio()}>Ativar áudio da sala</button>}
    <div ref={tracksRef} className="grid min-h-28 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" />
    <div className="flex flex-wrap gap-2 border-t border-line/60 pt-3">
      <button type="button" className="btn-secondary" disabled={!connected} aria-pressed={mic} onClick={() => void setMedia('mic')}>{mic ? 'Desativar microfone' : 'Ativar microfone'}</button>
      <button type="button" className="btn-secondary" disabled={!connected} aria-pressed={camera} onClick={() => void setMedia('camera')}>{camera ? 'Desativar câmera' : 'Ativar câmera'}</button>
      <button type="button" className="btn-secondary" disabled={!connected} aria-pressed={sharing} onClick={() => void setMedia('share')}>{sharing ? 'Parar compartilhamento' : 'Compartilhar tela'}</button>
      <button type="button" className="btn ml-auto bg-red-700 hover:bg-red-600" onClick={leave}>Sair da sala</button>
    </div>
  </section>;
}
