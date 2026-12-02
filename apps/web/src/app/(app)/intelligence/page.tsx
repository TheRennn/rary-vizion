'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { PageHeading } from '@/components/design-system';
import { api } from '@/lib/api';

type Status = { configured: boolean; retention: string; context: string };
type Answer = { answer: string; period: string; generatedAt: string; model: string; retainedByVizion: false; sources: Array<{ label: string; href: string; period: string }> };

export default function IntelligencePage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [question, setQuestion] = useState('');
  const [period, setPeriod] = useState('30d');
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { void api<Status>('/intelligence/status').then(setStatus).catch((e) => setError(e instanceof Error ? e.message : 'Não foi possível verificar a configuração.')); }, []);

  async function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setLoading(true); setError(''); setAnswer(null);
    try { setAnswer(await api<Answer>('/intelligence/ask', { method: 'POST', body: { question, period } })); }
    catch (e) { setError(e instanceof Error ? e.message : 'Não foi possível gerar a análise.'); }
    finally { setLoading(false); }
  }

  return <div className="space-y-4">
    <PageHeading eyebrow="Análise com fontes" title="Inteligência" description="Consulte tendências usando apenas métricas agregadas autorizadas do workspace." />
    <section className="card p-4 sm:p-5">
      {!status?.configured && <div className="mb-4 rounded-md border border-amber-300/20 bg-amber-300/5 p-3 text-xs text-amber-100">{status ? 'Integração desativada. Configure a chave do provedor e o modelo no ambiente seguro da API para ativar as consultas.' : 'Verificando a integração…'}</div>}
      <form onSubmit={ask} className="space-y-3"><label className="block text-xs font-medium">Pergunta<textarea required minLength={8} maxLength={2000} value={question} onChange={(e) => setQuestion(e.target.value)} className="input mt-2 min-h-32 w-full resize-y" placeholder="Ex.: Como mudou o total de horas registradas neste mês e quais são as principais diferenças entre áreas?" /></label><div className="flex flex-wrap items-center justify-between gap-3"><label className="text-xs text-muted">Período<select className="input ml-2" value={period} onChange={(e) => setPeriod(e.target.value)}><option value="7d">7 dias</option><option value="30d">30 dias</option><option value="90d">90 dias</option></select></label><button className="btn" disabled={!status?.configured || loading || question.trim().length < 8}>{loading ? 'Analisando…' : 'Gerar análise'}</button></div></form>
      {error && <p role="alert" className="mt-3 rounded-md border border-red-400/30 bg-red-400/5 p-3 text-xs text-red-200">{error}</p>}
    </section>
    {answer && <section className="card p-4 sm:p-5"><p className="eyebrow">Resposta baseada em dados · {answer.period}</p><div className="mt-3 whitespace-pre-wrap text-sm leading-7">{answer.answer}</div><div className="mt-5 border-t border-line/60 pt-3"><p className="text-[10px] font-semibold uppercase tracking-wider text-muted">Fontes fornecidas ao modelo</p><div className="mt-2 flex flex-wrap gap-3">{answer.sources.map((source) => <Link key={source.href} href={source.href} className="text-xs text-primary hover:text-fg">{source.label} · {source.period}</Link>)}</div><p className="mt-3 text-[10px] text-muted">Modelo {answer.model} · Gerado em {new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(answer.generatedAt))}. Confirme os números nos relatórios antes de tomar decisões.</p></div></section>}
    <section className="rounded-md border border-line/70 bg-surface px-4 py-3 text-[10px] leading-5 text-muted"><p className="font-medium text-fg">Privacidade e uso</p><p className="mt-1">{status?.context ?? 'O contexto contém somente totais agregados de equipe, jornada e projetos; não envia nomes, mensagens ou documentos.'} {status?.retention ?? 'O Vizion não grava perguntas ou respostas.'} A pergunta e os totais são enviados à OpenAI para processar a resposta; podem gerar cobrança conforme a conta configurada. Confira as condições e a retenção do provedor antes de ativar em produção.</p></section>
  </div>;
}
