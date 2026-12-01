import { ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { SupabaseDataService } from '../supabase/supabase.service';

type ClaimedRun = { run_id: string; rule_id: string; company_id: string; created_by_id: string; rule_name: string; frequency: string; scheduled_for: string };

@Injectable()
export class AutomationsService implements OnModuleInit, OnModuleDestroy {
  private timer: ReturnType<typeof setInterval> | undefined;
  private running = false;
  constructor(private readonly db: SupabaseDataService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.processDue(), 30_000);
    this.timer.unref?.();
    void this.processDue();
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async list(user: AuthUser) {
    const rules = await this.db.automationRule.findMany({ where: { companyId: user.companyId }, orderBy: { createdAt: 'desc' }, take: 100 });
    const ids = rules.map((rule: any) => rule.id);
    const runs = ids.length ? await this.db.automationRun.findMany({ where: { ruleId: { in: ids } }, orderBy: { startedAt: 'desc' }, take: 200 }) : [];
    return rules.map((rule: any) => ({ ...rule, runs: runs.filter((run: any) => run.ruleId === rule.id).slice(0, 10) }));
  }

  async create(user: AuthUser, input: { name: string; frequency: 'DAILY' | 'WEEKLY' }) {
    const frequency = input.frequency;
    const nextRunAt = new Date(Date.now() + (frequency === 'DAILY' ? 86_400_000 : 7 * 86_400_000));
    return this.db.automationRule.create({ data: { companyId: user.companyId, createdById: user.id, name: input.name.trim(), ruleType: 'SUMMARY_NOTIFICATION', frequency, active: true, nextRunAt } });
  }

  async update(user: AuthUser, id: string, input: { name?: string; frequency?: 'DAILY' | 'WEEKLY'; active?: boolean }) {
    const rule = await this.db.automationRule.findFirst({ where: { id, companyId: user.companyId } });
    if (!rule) throw new NotFoundException('Automação não encontrada');
    if (rule.createdById !== user.id && !['MANAGER', 'ADMIN', 'OWNER', 'SUPER_ADMIN'].includes(user.role)) throw new ForbiddenException('Somente o criador ou um administrador pode alterar esta automação');
    const data: Record<string, unknown> = { ...input };
    if (input.name !== undefined) data.name = input.name.trim();
    const nextFrequency = input.frequency ?? rule.frequency;
    if ((input.frequency && input.frequency !== rule.frequency) || (input.active === true && !rule.active)) data.nextRunAt = new Date(Date.now() + (nextFrequency === 'DAILY' ? 86_400_000 : 7 * 86_400_000));
    return this.db.automationRule.update({ where: { id, companyId: user.companyId }, data });
  }

  async processDue() {
    if (this.running) return;
    this.running = true;
    try {
      const { data, error } = await this.db.adminClient.rpc('claim_due_automation_runs', { p_limit: 20 });
      if (error) return;
      for (const run of (data ?? []) as ClaimedRun[]) await this.execute(run);
    } catch { /* A próxima varredura tenta novamente sem encerrar a API. */ }
    finally { this.running = false; }
  }

  private async execute(run: ClaimedRun) {
    try {
      const projects = await this.db.project.findMany({ where: { companyId: run.company_id }, include: { tasks: { select: { status: true, dueAt: true } } } });
      const tasks = projects.flatMap((project: any) => project.tasks);
      const activeProjects = projects.filter((project: any) => project.status === 'ACTIVE').length;
      const openTasks = tasks.filter((task: any) => task.status !== 'DONE').length;
      const overdueTasks = tasks.filter((task: any) => task.status !== 'DONE' && task.dueAt && new Date(task.dueAt) < new Date()).length;
      const summary = `${activeProjects} projeto(s) ativo(s), ${openTasks} tarefa(s) em aberto e ${overdueTasks} atrasada(s).`;
      if (run.created_by_id) await this.db.notification.create({ data: { companyId: run.company_id, userId: run.created_by_id, title: `Resumo automático: ${run.rule_name}`, body: summary, href: '/dashboard' } });
      await this.db.automationRun.update({ where: { id: run.run_id }, data: { status: 'SUCCEEDED', summary, finishedAt: new Date() } });
    } catch {
      await this.db.automationRun.update({ where: { id: run.run_id }, data: { status: 'FAILED', error: 'Falha ao gerar o resumo operacional.', finishedAt: new Date() } }).catch(() => undefined);
    }
  }
}
