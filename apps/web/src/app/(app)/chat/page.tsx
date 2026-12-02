'use client';

import { FormEvent, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useAuth } from '@/components/auth-provider';
import { api } from '@/lib/api';
import type { ChatConversation, ChatMessage, ChatMessagePage, Employee } from '@/lib/types';
import { openContextPanel } from '@/components/context-panel';

interface ChatSearchResult {
  id: string;
  body: string;
  createdAt: string;
  sender: { id: string; name: string };
  conversation: { id: string; name: string | null; peerName: string };
}

interface ChatChannel { id: string; name: string; description: string | null; visibility: 'PUBLIC' | 'PRIVATE'; membersCount: number; joined: boolean }
interface PendingFile { file: File }
const MAX_CHAT_FILE = 20 * 1024 * 1024;
const CHAT_ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt,.csv,.docx,.xlsx';
const CHAT_MIMES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'text/plain', 'text/csv', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']);

function initials(name: string) {
  return name.split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase();
}

function conversationName(conversation: ChatConversation) {
  return conversation.type !== 'DIRECT'
    ? conversation.name ?? 'Grupo'
    : conversation.peer?.name ?? 'Conversa';
}

function timeLabel(value: string) {
  return new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

function mergeMessages(current: ChatMessage[], incoming: ChatMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
  );
}

export default function ChatPage() {
  const { user, can } = useAuth();
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [channels, setChannels] = useState<ChatChannel[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupType, setGroupType] = useState<'GROUP' | 'CHANNEL'>('GROUP');
  const [groupName, setGroupName] = useState('');
  const [channelDescription, setChannelDescription] = useState('');
  const [channelVisibility, setChannelVisibility] = useState<'PUBLIC' | 'PRIVATE'>('PUBLIC');
  const [groupSearch, setGroupSearch] = useState('');
  const [groupParticipantIds, setGroupParticipantIds] = useState<string[]>([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [search, setSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [messageResults, setMessageResults] = useState<ChatSearchResult[]>([]);
  const [searchingMessages, setSearchingMessages] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [pinnedMessages, setPinnedMessages] = useState<ChatMessage[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const threadEnd = useRef<HTMLDivElement>(null);
  const threadViewport = useRef<HTMLDivElement>(null);
  const selectedIdRef = useRef<string | null>(null);
  const loadingOlderRef = useRef(false);
  const preservedScrollHeight = useRef<number | null>(null);

  const loadConversations = useCallback(async () => {
    try {
      setConversations(await api<ChatConversation[]>('/chat/conversations'));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao carregar conversas');
    }
  }, []);

  const loadChannels = useCallback(async () => {
    try { setChannels(await api<ChatChannel[]>('/chat/channels')); }
    catch (e) { setError(e instanceof Error ? e.message : 'Erro ao carregar canais'); }
  }, []);

  const loadMessages = useCallback(async (
    conversationId: string,
    options: { before?: string; initial?: boolean } = {},
  ) => {
    try {
      const params = new URLSearchParams();
      if (options.before) params.set('before', options.before);
      const serializedParams = params.toString();
      const query = serializedParams ? `?${serializedParams}` : '';
      const page = await api<ChatMessagePage>(
        `/chat/conversations/${conversationId}/messages${query}`,
      );
      if (selectedIdRef.current !== conversationId) return;
      setMessages((current) => mergeMessages(current, page.items));
      if (options.initial || options.before) setHasOlderMessages(page.hasMore);
      if (!options.before) {
        await api(`/chat/conversations/${conversationId}/read`, { method: 'PATCH' });
      }
    } catch (e) {
      preservedScrollHeight.current = null;
      setError(e instanceof Error ? e.message : 'Erro ao carregar mensagens');
    } finally {
      if (options.before) {
        loadingOlderRef.current = false;
        setLoadingOlder(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadConversations();
    void loadChannels();
    void api<Employee[]>('/users').then(setEmployees).catch((e) => setError(e instanceof Error ? e.message : 'Erro ao carregar pessoas'));
  }, [loadConversations, loadChannels]);

  useEffect(() => {
    selectedIdRef.current = selectedId;
    setMessages([]);
    setHasOlderMessages(false);
    if (!selectedId) return;
    void loadMessages(selectedId, { initial: true });
    void api<ChatMessage[]>(`/chat/conversations/${selectedId}/pinned`).then(setPinnedMessages).catch(() => setPinnedMessages([]));
    const interval = setInterval(() => {
      if (!loadingOlderRef.current) void loadMessages(selectedId);
    }, 5000);
    return () => clearInterval(interval);
  }, [selectedId, loadMessages]);

  useLayoutEffect(() => {
    if (preservedScrollHeight.current !== null && threadViewport.current) {
      const viewport = threadViewport.current;
      viewport.scrollTop += viewport.scrollHeight - preservedScrollHeight.current;
      preservedScrollHeight.current = null;
      return;
    }
    threadEnd.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    const interval = setInterval(() => { void loadConversations(); void loadChannels(); }, 10000);
    return () => clearInterval(interval);
  }, [loadConversations, loadChannels]);

  useEffect(() => {
    const term = messageSearch.trim();
    setMessageSearchError(null);
    if (term.length < 2) {
      setMessageResults([]);
      setSearchingMessages(false);
      return;
    }

    let cancelled = false;
    setMessageResults([]);
    setSearchingMessages(true);
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: term, limit: '30' });
      api<ChatSearchResult[]>(`/chat/search?${params.toString()}`)
        .then((results) => { if (!cancelled) setMessageResults(results); })
        .catch((e) => { if (!cancelled) setMessageSearchError(e instanceof Error ? e.message : 'Erro ao pesquisar mensagens'); })
        .finally(() => { if (!cancelled) setSearchingMessages(false); });
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [messageSearch]);

  async function startConversation(targetUserId: string) {
    setError(null);
    try {
      const conversation = await api<ChatConversation>('/chat/conversations', {
        method: 'POST',
        body: { targetUserId },
      });
      setPeopleOpen(false);
      setSearch('');
      setSelectedId(conversation.id);
      await loadConversations();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao iniciar conversa');
    }
  }

  async function createGroupConversation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setCreatingGroup(true);
    try {
      const conversation = await api<ChatConversation>(groupType === 'GROUP' ? '/chat/conversations/groups' : '/chat/channels', {
        method: 'POST',
        body: groupType === 'GROUP'
          ? { name: groupName, participantIds: groupParticipantIds }
          : { name: groupName, description: channelDescription, visibility: channelVisibility, memberIds: groupParticipantIds },
      });
      setGroupOpen(false);
      setGroupType('GROUP');
      setGroupName('');
      setChannelDescription('');
      setChannelVisibility('PUBLIC');
      setGroupSearch('');
      setGroupParticipantIds([]);
      setSelectedId(conversation.id);
      await Promise.all([loadConversations(), loadChannels()]);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erro ao criar grupo');
    } finally {
      setCreatingGroup(false);
    }
  }

  async function joinChannel(channel: ChatChannel) {
    try {
      await api(`/chat/channels/${channel.id}/join`, { method: 'POST' });
      await Promise.all([loadChannels(), loadConversations()]);
      setSelectedId(channel.id);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível entrar no canal'); }
  }

  async function sendMessage(e: FormEvent) {
    e.preventDefault();
    if (!selectedId || (!draft.trim() && !files.length)) return;
    setSending(true);
    const preparedIds: string[] = [];
    try {
      for (const { file } of files) {
        const ticket = await api<{ id: string; signedUrl: string; publishableKey: string }>(`/chat/conversations/${selectedId}/attachments/upload`, {
          method: 'POST', body: { fileName: file.name, mimeType: file.type, fileSize: file.size },
        });
        preparedIds.push(ticket.id);
        const uploaded = await fetch(ticket.signedUrl, { method: 'PUT', headers: { apikey: ticket.publishableKey, 'Content-Type': file.type, 'x-upsert': 'false' }, body: file });
        if (!uploaded.ok) throw new Error(`O armazenamento recusou ${file.name} (${uploaded.status}).`);
        await api(`/chat/conversations/${selectedId}/attachments/${ticket.id}/confirm`, { method: 'POST' });
      }
      await api(`/chat/conversations/${selectedId}/messages`, {
        method: 'POST',
        body: { body: draft.trim(), parentMessageId: replyTo?.id, attachmentIds: preparedIds },
      });
      setDraft('');
      setFiles([]);
      setReplyTo(null);
      await Promise.all([loadMessages(selectedId), loadConversations()]);
    } catch (e) {
      await Promise.allSettled(preparedIds.map((id) => api(`/chat/conversations/${selectedId}/attachments/${id}`, { method: 'DELETE' })));
      setError(e instanceof Error ? e.message : 'Erro ao enviar mensagem');
    } finally {
      setSending(false);
    }
  }

  async function downloadChatAttachment(conversationId: string, attachmentId: string) {
    try { const file = await api<{ url: string }>(`/chat/conversations/${conversationId}/attachments/${attachmentId}/download`); window.location.assign(file.url); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível abrir o anexo'); }
  }

  function selectChatFiles(selected: FileList | null) {
    if (!selected) return;
    const picked = Array.from(selected);
    const invalid = picked.find((file) => !CHAT_MIMES.has(file.type) || file.size > MAX_CHAT_FILE);
    if (invalid) { setError(`Tipo não permitido ou arquivo acima de 20 MB: ${invalid.name}`); return; }
    if (files.length + picked.length > 10) { setError('Você pode anexar até 10 arquivos por mensagem.'); return; }
    setError(null);
    setFiles((current) => [...current, ...picked.map((file) => ({ file }))]);
  }

  async function reactTo(message: ChatMessage, emoji: string) {
    if (!selectedId) return;
    try {
      await api(`/chat/conversations/${selectedId}/messages/${message.id}/reactions`, { method: 'POST', body: { emoji } });
      await loadMessages(selectedId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível atualizar a reação'); }
  }

  async function togglePin(message: ChatMessage) {
    if (!selectedId) return;
    try {
      await api(`/chat/conversations/${selectedId}/messages/${message.id}/pin`, { method: 'PATCH', body: { pinned: !message.pinnedAt } });
      setPinnedMessages(await api<ChatMessage[]>(`/chat/conversations/${selectedId}/pinned`));
      await loadMessages(selectedId);
    } catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível fixar a mensagem'); }
  }

  function loadOlderMessages() {
    const oldestMessage = messages[0];
    if (!selectedId || !oldestMessage || loadingOlderRef.current) return;
    loadingOlderRef.current = true;
    preservedScrollHeight.current = threadViewport.current?.scrollHeight ?? null;
    setLoadingOlder(true);
    void loadMessages(selectedId, { before: oldestMessage.id });
  }

  if (!user) return null;

  const selected = conversations.find((conversation) => conversation.id === selectedId) ?? null;
  const selectedDetails: Array<[string, string]> = selected
    ? selected.type !== 'DIRECT'
      ? [['Participantes', String(selected.participants.length)]]
      : [
          ['E-mail', selected.peer?.email ?? ''],
          ['Cargo', selected.peer?.jobTitle ?? 'Não informado'],
        ]
    : [];
  const availablePeople = employees.filter((employee) =>
    employee.active &&
    employee.id !== user.id &&
    `${employee.name} ${employee.email}`.toLowerCase().includes(search.toLowerCase()),
  );
  const availableGroupPeople = employees.filter((employee) =>
    employee.active &&
    employee.id !== user.id &&
    `${employee.name} ${employee.email}`.toLowerCase().includes(groupSearch.toLowerCase()),
  );

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] min-h-[20rem] overflow-hidden rounded-lg border border-line/90 bg-surface/90 shadow-none md:h-[calc(100dvh-5.5rem)] md:min-h-[24rem]">
      <aside className={`${selectedId ? 'hidden md:flex' : 'flex'} w-full flex-col border-r border-line/80 md:w-[300px] md:shrink-0`}>
        <div className="border-b border-line/80 p-4">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <p className="eyebrow">Comunicação</p>
              <h1 className="mt-1 text-xl font-semibold tracking-tight">Chat</h1>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Nova conversa"
                title="Nova conversa"
                className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-lg shadow-[0_8px_24px_rgba(139,92,246,.18)]"
                onClick={() => {
                  setGroupOpen(false);
                  setPeopleOpen((open) => !open);
                }}
              >
                +
              </button>
              <button
                type="button"
                className="btn-ghost px-2 text-xs"
                onClick={() => {
                  setPeopleOpen(false);
                  setGroupType('GROUP');
                  setGroupOpen((open) => !open);
                }}
              >
                Novo grupo
              </button>
              <button type="button" className="btn-ghost px-2 text-xs" onClick={() => { setPeopleOpen(false); setGroupType('CHANNEL'); setGroupOpen((open) => !open); }}>Canal</button>
            </div>
          </div>

          {error && !selectedId && <p role="alert" className="mb-3 rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs text-red-300">{error}</p>}

          {peopleOpen && (
            <div className="mb-3 rounded-xl border border-line bg-bg p-2">
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Buscar pessoa..."
                className="input mb-2"
                autoFocus
              />
              <div className="max-h-48 overflow-y-auto">
                {availablePeople.map((employee) => (
                  <button
                    type="button"
                    key={employee.id}
                    onClick={() => void startConversation(employee.id)}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left hover:bg-surface2"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                      {initials(employee.name)}
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{employee.name}</span>
                      <span className="block truncate text-xs text-muted">{employee.jobTitle ?? employee.email}</span>
                    </span>
                  </button>
                ))}
                {availablePeople.length === 0 && <p className="px-2 py-3 text-xs text-muted">Nenhuma pessoa encontrada.</p>}
              </div>
            </div>
          )}

          {groupOpen && (
            <form onSubmit={createGroupConversation} className="mb-3 space-y-2 rounded-xl border border-line bg-bg p-3">
              <label className="block space-y-1 text-xs font-medium">
                {groupType === 'GROUP' ? 'Nome do grupo' : 'Nome do canal'}
                <input
                  value={groupName}
                  onChange={(event) => setGroupName(event.target.value)}
                  placeholder="Ex.: Projeto Aurora"
                  maxLength={80}
                  className="input"
                  required
                />
              </label>
              {groupType === 'CHANNEL' && <>
                <label className="block space-y-1 text-xs font-medium">Descrição<input value={channelDescription} onChange={(event) => setChannelDescription(event.target.value)} placeholder="Objetivo do canal" maxLength={500} className="input" /></label>
                <label className="block space-y-1 text-xs font-medium">Visibilidade<select className="input" value={channelVisibility} onChange={(event) => setChannelVisibility(event.target.value as 'PUBLIC' | 'PRIVATE')}><option value="PUBLIC">Público · qualquer pessoa da empresa pode entrar</option><option value="PRIVATE">Privado · somente membros convidados</option></select></label>
              </>}
              <label className="block space-y-1 text-xs font-medium">
                {groupType === 'CHANNEL' ? 'Membros iniciais' : 'Participantes'}
                <input
                  value={groupSearch}
                  onChange={(event) => setGroupSearch(event.target.value)}
                  placeholder="Buscar colaboradores..."
                  className="input"
                />
              </label>
              <div className="max-h-40 overflow-y-auto">
                {availableGroupPeople.map((employee) => (
                  <label key={employee.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-surface2">
                    <input
                      type="checkbox"
                      checked={groupParticipantIds.includes(employee.id)}
                      onChange={(event) => {
                        setGroupParticipantIds((current) => event.target.checked
                          ? [...current, employee.id]
                          : current.filter((id) => id !== employee.id));
                      }}
                    />
                    <span className="min-w-0">
                      <span className="block truncate">{employee.name}</span>
                      <span className="block truncate text-xs text-muted">{employee.email}</span>
                    </span>
                  </label>
                ))}
                {availableGroupPeople.length === 0 && <p className="px-2 py-3 text-xs text-muted">Nenhum colaborador encontrado.</p>}
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted">{groupParticipantIds.length} selecionado(s)</span>
                <button type="submit" className="btn h-8 px-3 text-xs" disabled={creatingGroup || (groupType === 'GROUP' && groupParticipantIds.length < 2) || (groupType === 'CHANNEL' && channelVisibility === 'PRIVATE' && groupParticipantIds.length < 1)}>
                  {creatingGroup ? 'Criando…' : groupType === 'GROUP' ? 'Criar grupo' : 'Criar canal'}
                </button>
              </div>
            </form>
          )}

          <label className="sr-only" htmlFor="chat-message-search">Pesquisar mensagens</label>
          <input
            id="chat-message-search"
            type="search"
            value={messageSearch}
            onChange={(event) => setMessageSearch(event.target.value)}
            placeholder="Pesquisar mensagens..."
            className="input"
          />
        </div>

        <div className="flex-1 overflow-y-auto p-2">
          {messageSearch.trim().length >= 2 ? (
            <div className="space-y-1">
              <p className="px-3 py-2 text-[11px] font-medium uppercase tracking-wider text-muted">Resultados da busca</p>
              {messageSearchError && <p role="alert" className="mx-2 rounded-lg border border-red-400/20 bg-red-400/5 px-3 py-2 text-xs text-red-300">{messageSearchError}</p>}
              {searchingMessages && <p className="px-3 py-4 text-sm text-muted">Pesquisando mensagens…</p>}
              {!searchingMessages && messageResults.map((result) => (
                <button key={result.id} type="button" onClick={() => { setSelectedId(result.conversation.id); setMessageSearch(''); }} className="block w-full rounded-xl px-3 py-3 text-left transition-colors hover:bg-white/[0.035]">
                  <span className="flex items-center justify-between gap-2"><span className="truncate text-xs font-semibold">{result.conversation.peerName}</span><time className="shrink-0 text-[10px] text-muted" dateTime={result.createdAt}>{timeLabel(result.createdAt)}</time></span>
                  <span className="mt-1 line-clamp-2 block text-xs leading-5 text-muted">{result.sender.name}: {result.body}</span>
                </button>
              ))}
              {!searchingMessages && messageResults.length === 0 && <p className="px-3 py-4 text-sm text-muted">Nenhuma mensagem encontrada nas suas conversas.</p>}
            </div>
          ) : <>
          {!!channels.length && <section className="mb-3"><p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted">Canais</p>{channels.map((channel) => <div key={channel.id} className="mb-1 flex items-center gap-1 rounded-xl hover:bg-white/[0.035]">{channel.joined ? <button type="button" onClick={() => setSelectedId(channel.id)} className={`flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left ${selectedId === channel.id ? 'text-primary' : ''}`}><span className="text-muted">#</span><span className="truncate text-xs">{channel.name}</span><span className="ml-auto text-[10px] text-muted">{channel.membersCount}</span></button> : <><span className="px-3 text-muted">#</span><span className="min-w-0 flex-1 truncate text-xs">{channel.name}</span><button className="btn-ghost px-2 text-[10px]" onClick={() => void joinChannel(channel)}>Entrar</button></>}</div>)}</section>}
          {conversations.map((conversation) => (
            <button
              type="button"
              key={conversation.id}
              onClick={() => setSelectedId(conversation.id)}
              className={`mb-1 flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left transition-colors ${
                selectedId === conversation.id ? 'bg-primary/12' : 'hover:bg-white/[0.035]'
              }`}
            >
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-surface2 text-sm font-semibold text-primary">
                {initials(conversationName(conversation))}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate text-sm font-medium">{conversationName(conversation)}</span>
                  {conversation.lastMessage && <span className="text-[10px] text-muted">{timeLabel(conversation.lastMessage.createdAt)}</span>}
                </span>
                <span className="mt-0.5 flex items-center justify-between gap-2">
                  <span className="truncate text-xs text-muted">{conversation.lastMessage
                    ? `${conversation.type !== 'DIRECT' ? `${conversation.lastMessage.sender.name}: ` : ''}${conversation.lastMessage.body}`
                    : conversation.type !== 'DIRECT' ? `${conversation.participants.length} participantes` : 'Comece uma conversa'}</span>
                  {conversation.unread && <span className="h-2 w-2 shrink-0 rounded-full bg-primary" />}
                </span>
              </span>
            </button>
          ))}</>}
          {messageSearch.trim().length < 2 && conversations.length === 0 && (
            <div className="px-4 py-10 text-center">
              <p className="text-sm text-muted">Nenhuma conversa ainda.</p>
              <button type="button" className="btn-ghost mt-4" onClick={() => setPeopleOpen(true)}>Nova conversa</button>
            </div>
          )}
        </div>
      </aside>

      <section className={`${selectedId ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`}>
        {selected ? (
          <>
            <header className="flex h-[73px] items-center gap-3 border-b border-line/80 px-4">
              <button type="button" className="rounded-lg p-2 text-muted md:hidden" onClick={() => setSelectedId(null)} aria-label="Voltar">
                ←
              </button>
              <span className="grid h-9 w-9 place-items-center rounded-full bg-surface2 text-xs font-semibold text-primary">
                {initials(conversationName(selected))}
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-semibold">{conversationName(selected)}</h2>
                <p className="truncate text-xs text-muted">{selected.type !== 'DIRECT'
                  ? `${selected.participants.length} participantes`
                  : selected.peer?.jobTitle ?? selected.peer?.email}</p>
              </div>
              <button type="button" className="icon-button ml-auto" aria-label="Detalhes da conversa" title="Detalhes da conversa" onClick={() => openContextPanel({
                title: conversationName(selected),
                eyebrow: selected.type === 'CHANNEL' ? 'Canal' : selected.type === 'GROUP' ? 'Grupo' : 'Chat direto',
                description: selected.type !== 'DIRECT'
                  ? selected.participants.map((participant) => participant.name).join(', ')
                  : selected.peer?.jobTitle ?? 'Informações de contato do colaborador.',
                fields: [
                  ...selectedDetails,
                  ['Mensagens carregadas', String(messages.length)],
                  ['Não lidas', selected.unread ? 'Sim' : 'Não'],
                ],
              })}>ⓘ</button>
            </header>

            <div ref={threadViewport} className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
              {!!pinnedMessages.length && <section className="mb-4 rounded-lg border border-amber-200/20 bg-amber-200/5 px-3 py-2"><p className="text-[10px] font-semibold uppercase tracking-wider text-amber-100">Fixadas</p>{pinnedMessages.slice(0, 3).map((item) => <p key={item.id} className="mt-1 line-clamp-2 text-xs text-muted">{item.sender.name}: {item.body}</p>)}</section>}
              {hasOlderMessages && (
                <div className="mb-4 text-center">
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    onClick={loadOlderMessages}
                    disabled={loadingOlder}
                  >
                    {loadingOlder ? 'Carregando...' : 'Carregar mensagens anteriores'}
                  </button>
                </div>
              )}
              {messages.length === 0 ? (
                <div className="grid h-full place-items-center">
                  <div className="text-center">
                    <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-sm font-semibold text-primary">
                      {initials(selected.peer?.name ?? 'Chat')}
                    </span>
                    <p className="mt-3 text-sm text-muted">Envie a primeira mensagem para {conversationName(selected)}.</p>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  {messages.map((message) => {
                    const mine = message.senderId === user.id;
                    return (
                      <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[82%] sm:max-w-[68%] ${mine ? 'items-end' : 'items-start'} flex flex-col`}>
                          {(message.body || message.attachments?.length) && <div className={`rounded-2xl px-4 py-2.5 text-sm leading-6 ${
                            mine
                              ? 'rounded-br-md bg-primary text-white'
                              : 'rounded-bl-md border border-line bg-surface2 text-fg'
                          }`}>
                            {message.body && <p className="whitespace-pre-wrap">{message.body}</p>}
                            {!!message.attachments?.length && <div className={`${message.body ? 'mt-2 border-t border-white/15 pt-2' : ''} space-y-1`}>{message.attachments.map((attachment) => <button key={attachment.id} type="button" className="flex max-w-full items-center gap-2 text-left text-xs underline decoration-white/40 underline-offset-2 hover:decoration-white" onClick={() => void downloadChatAttachment(selectedId!, attachment.id)}><span aria-hidden="true">↧</span><span className="truncate">{attachment.fileName}</span><span className="shrink-0 opacity-70">{Math.max(1, Math.round(attachment.fileSize / 1024))} KB</span></button>)}</div>}
                          </div>}
                          {message.parentMessageId && <span className="mt-1 text-[9px] text-muted">↳ resposta em conversa</span>}
                          <time className="mt-1 px-1 text-[10px] text-muted" dateTime={message.createdAt}>
                            {timeLabel(message.createdAt)}
                          </time>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {Object.entries((message.reactions ?? []).reduce<Record<string, { count: number; mine: boolean }>>((result, reaction) => { const item = result[reaction.emoji] ?? { count: 0, mine: false }; item.count += 1; item.mine ||= reaction.userId === user.id; result[reaction.emoji] = item; return result; }, {})).map(([emoji, reaction]) => <button key={emoji} type="button" className={`rounded-full border px-2 py-0.5 text-[10px] ${reaction.mine ? 'border-primary/50 bg-primary/10' : 'border-line/70'}`} aria-label={`${emoji}, ${reaction.count} reações`} onClick={() => void reactTo(message, emoji)}>{emoji} {reaction.count}</button>)}
                            {can('chat', 'create') && <><button type="button" className="rounded px-1 text-[10px] text-muted hover:text-fg" aria-label="Reagir com gostei" onClick={() => void reactTo(message, '👍')}>+👍</button><button type="button" className="rounded px-1 text-[10px] text-muted hover:text-fg" aria-label="Responder à mensagem" onClick={() => setReplyTo(message)}>Responder</button></>}
                            {can('chat', 'edit') && <button type="button" className="rounded px-1 text-[10px] text-muted hover:text-fg" aria-label={message.pinnedAt ? 'Desafixar mensagem' : 'Fixar mensagem'} onClick={() => void togglePin(message)}>{message.pinnedAt ? 'Desafixar' : 'Fixar'}</button>}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  <div ref={threadEnd} />
                </div>
              )}
            </div>

            <form onSubmit={sendMessage} className="border-t border-line/80 p-3 sm:p-4">
              {error && <p role="alert" className="mb-2 text-xs text-red-300">{error}</p>}
              {replyTo && <div className="mb-2 flex items-center gap-2 rounded border border-primary/20 bg-primary/5 px-3 py-2 text-[10px]"><span className="min-w-0 flex-1 truncate text-muted">Respondendo a {replyTo.sender.name}: {replyTo.body}</span><button type="button" className="text-muted hover:text-fg" onClick={() => setReplyTo(null)} aria-label="Cancelar resposta">×</button></div>}
              {files.length > 0 && <ul className="mb-2 flex flex-wrap gap-2" aria-label="Anexos selecionados">{files.map(({ file }, index) => <li key={`${file.name}-${index}`} className="flex max-w-full items-center gap-2 rounded-md border border-line px-2 py-1 text-[10px]"><span className="max-w-48 truncate">{file.name}</span><button type="button" className="text-muted hover:text-red-300" onClick={() => setFiles((items) => items.filter((_, i) => i !== index))} aria-label={`Remover ${file.name}`}>×</button></li>)}</ul>}
              <div className="flex items-center gap-2 rounded-2xl border border-line bg-surface2/60 p-1.5 focus-within:border-primary/60">
                {can('chat', 'create') && <><input id="chat-files" type="file" accept={CHAT_ACCEPT} multiple className="sr-only" onChange={(event) => { selectChatFiles(event.currentTarget.files); event.currentTarget.value = ''; }} /><label htmlFor="chat-files" className="btn-ghost h-10 cursor-pointer px-3" title="Anexar arquivos" aria-label="Anexar arquivos">＋</label></>}
                <input
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Escreva uma mensagem..."
                  maxLength={4000}
                  className="min-w-0 flex-1 bg-transparent px-3 py-2 text-sm outline-none placeholder:text-muted/70"
                />
                <button type="submit" disabled={sending || (!draft.trim() && !files.length)} className="btn h-10 px-4">
                  {sending ? '...' : 'Enviar'}
                </button>
              </div>
            </form>
          </>
        ) : (
          <div className="grid h-full place-items-center p-8 text-center">
            <div>
              <div className="mx-auto grid h-16 w-16 place-items-center rounded-2xl border border-primary/20 bg-primary/10 text-xl font-semibold text-primary">C</div>
              <h2 className="mt-4 text-lg font-semibold">Selecione uma conversa</h2>
              <p className="mt-1 max-w-sm text-sm text-muted">Escolha uma conversa ou crie um grupo para começar.</p>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
