'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { EmptyState, PageHeading } from '@/components/design-system';
import { useAuth } from '@/components/auth-provider';
import { api } from '@/lib/api';

type DocumentItem = { id: string; title: string; mimeType: string; fileSize: number; createdAt: string };
type UploadTicket = { uploadId: string; objectPath: string; signedUrl: string; publishableKey: string };
const MAX_BYTES = 20 * 1024 * 1024;
const ACCEPT = '.pdf,.png,.jpg,.jpeg,.txt,.csv,.docx,.xlsx';
const fileSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;

export default function DocumentsPage() {
  const { can } = useAuth();
  const [items, setItems] = useState<DocumentItem[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setItems(await api<DocumentItem[]>(`/documents?search=${encodeURIComponent(search)}`)); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível carregar os documentos.'); }
    finally { setLoading(false); }
  }, [search]);
  useEffect(() => { void load(); }, [load]);

  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError('');
    const form = event.currentTarget;
    const data = new FormData(form);
    const file = data.get('file');
    const title = String(data.get('title') ?? '').trim();
    if (!(file instanceof File) || !file.size) { setError('Escolha um arquivo.'); return; }
    if (file.size > MAX_BYTES) { setError('O arquivo deve ter até 20 MB.'); return; }
    setBusy(true);
    try {
      const ticket = await api<UploadTicket>('/documents/upload', { method: 'POST', body: { title: title || file.name, mimeType: file.type, fileSize: file.size } });
      const response = await fetch(ticket.signedUrl, { method: 'PUT', headers: { apikey: ticket.publishableKey, 'Content-Type': file.type, 'x-upsert': 'false' }, body: file });
      if (!response.ok) throw new Error(`O armazenamento recusou o arquivo (${response.status}).`);
      await api('/documents/confirm', { method: 'POST', body: { uploadId: ticket.uploadId, title: title || file.name, mimeType: file.type, fileSize: file.size } });
      form.reset(); await load();
    } catch (e) { setError(e instanceof Error ? e.message : 'O envio falhou. Tente novamente.'); }
    finally { setBusy(false); }
  }

  async function download(id: string) {
    try { const result = await api<{ url: string }>(`/documents/${id}/download`); window.location.assign(result.url); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível abrir o documento.'); }
  }

  async function remove(item: DocumentItem) {
    if (!window.confirm(`Excluir “${item.title}”? Esta ação remove o arquivo.`)) return;
    try { await api(`/documents/${item.id}`, { method: 'DELETE' }); await load(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível excluir o documento.'); }
  }

  return <div className="space-y-4">
    <PageHeading eyebrow="Arquivos privados da organização" title="Documentos" description="Arquivos armazenados em bucket privado, com links temporários e downloads auditados." />
    {error && <div role="alert" className="rounded-md border border-red-400/30 bg-red-400/5 p-3 text-xs text-red-200">{error}</div>}
    {can('documents', 'create') && <form className="card flex flex-wrap items-end gap-3 p-4" onSubmit={upload}><label className="min-w-[220px] flex-1 text-xs text-muted">Arquivo<input name="file" type="file" accept={ACCEPT} required className="input mt-1 w-full" /></label><label className="min-w-[180px] flex-1 text-xs text-muted">Nome de exibição<input name="title" maxLength={160} className="input mt-1 w-full" placeholder="Usar nome do arquivo" /></label><button className="btn" disabled={busy}>{busy ? 'Enviando…' : 'Enviar arquivo'}</button><p className="w-full text-[10px] text-muted">PDF, imagens PNG/JPG, texto, CSV, DOCX ou XLSX · máximo 20 MB · acesso para membros autorizados da empresa.</p></form>}
    <section className="card overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 p-3"><h2 className="text-xs font-semibold">Biblioteca <span className="font-normal text-muted">({items.length})</span></h2><input className="input w-full sm:w-64" aria-label="Buscar documentos" placeholder="Buscar por nome…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      {loading ? <p className="p-6 text-center text-xs text-muted">Carregando documentos…</p> : items.length ? <ul className="divide-y divide-line/60">{items.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-3 px-4 py-3"><span className="grid h-9 w-9 place-items-center rounded-md border border-line/70 text-[10px] uppercase text-muted">{item.mimeType.split('/')[1]?.replace('vnd.openxmlformats-officedocument.', '').replace('wordprocessingml.document', 'docx').replace('spreadsheetml.sheet', 'xlsx') ?? 'file'}</span><div className="min-w-0 flex-1"><p className="truncate text-xs font-medium">{item.title}</p><p className="mt-1 text-[10px] text-muted">{fileSize(item.fileSize)} · {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'medium' }).format(new Date(item.createdAt))}</p></div><button className="btn-secondary" onClick={() => void download(item.id)}>Abrir</button>{can('documents', 'delete') && <button className="btn-ghost text-red-300" onClick={() => void remove(item)}>Excluir</button>}</li>)}</ul> : <div className="p-6"><EmptyState title="Nenhum documento encontrado" description={search ? 'Tente outro termo de busca.' : 'Envie um arquivo para começar a biblioteca privada da empresa.'} /></div>}
    </section>
  </div>;
}
