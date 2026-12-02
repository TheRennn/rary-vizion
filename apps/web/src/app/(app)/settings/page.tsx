'use client';

import Link from 'next/link';
import { PageHeading } from '@/components/design-system';
import { useAuth } from '@/components/auth-provider';

const roleNames: Record<string, string> = { SUPER_ADMIN: 'Superadministrador', OWNER: 'Proprietário', ADMIN: 'Administrador', MANAGER: 'Gerente', TEAM_LEADER: 'Líder de equipe', DEVELOPER: 'Desenvolvedor', GUEST: 'Convidado' };

export default function SettingsPage() {
  const { user, can } = useAuth();
  if (!user) return null;
  return <div className="space-y-4">
    <PageHeading eyebrow="Conta e espaço de trabalho" title="Configurações" description="Informações da sua conta e atalhos para as preferências disponíveis no Vizion." />
    <section className="card p-4 sm:p-5"><h2 className="text-sm font-semibold">Sua conta</h2><dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">{[['Nome', user.name], ['E-mail', user.email], ['Papel', roleNames[user.role] ?? user.role], ['Empresa', user.company.name], ['Departamento', user.department?.name ?? 'Não definido'], ['Cargo', user.jobTitle ?? 'Não definido']].map(([term, value]) => <div key={term}><dt className="text-[10px] uppercase tracking-wider text-muted">{term}</dt><dd className="mt-1 text-xs">{value}</dd></div>)}</dl></section>
    <section className="grid gap-3 sm:grid-cols-2"><Link href="/workspace" className="card p-4 transition-colors hover:border-primary/30"><h2 className="text-sm font-semibold">Meu espaço</h2><p className="mt-1 text-xs leading-5 text-muted">Organize cartões, jornada, foco, agenda e tarefas pessoais.</p><span className="mt-3 block text-xs text-primary">Abrir preferências do espaço →</span></Link>{can('settings', 'manage') && <Link href="/settings/permissions" className="card p-4 transition-colors hover:border-primary/30"><h2 className="text-sm font-semibold">Permissões</h2><p className="mt-1 text-xs leading-5 text-muted">Revise ações por papel e ajuste os acessos da empresa.</p><span className="mt-3 block text-xs text-primary">Gerenciar permissões →</span></Link>}</section>
    <p className="text-[10px] text-muted">Preferências de notificações e integrações da organização ainda dependem de configuração administrativa.</p>
  </div>;
}
