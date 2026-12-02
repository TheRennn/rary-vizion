import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';

import { AuditService } from '../audit/audit.service';
import { AuthUser } from '../common/auth-user';
import { SupabaseDataService } from '../supabase/supabase.service';
import { ClockDto, HistoryQueryDto, TimeReportQueryDto } from './dto/time.dto';
import { Role } from '../common/domain-types';
import { computeWorkedSeconds, statusFromLastEntry } from './time.rules';
import { ALLOWED_TRANSITIONS } from './time.rules';
import { CreateTimeAdjustmentDto } from './dto/time-adjustment.dto';

const HISTORY_LIMIT = 1000;
const DEFAULT_HISTORY_DAYS = 30;

@Injectable()
export class TimeService {
  constructor(private readonly db: SupabaseDataService, private readonly audit: AuditService) {}

  async clock(user: AuthUser, dto: ClockDto) {
    try {
      const entry = await this.db.recordTimeEntry(user.companyId, user.id, dto.type, dto.note?.trim() || null);
      const result = { entry, status: statusFromLastEntry(entry.type) };

      await this.audit.log({
        companyId: user.companyId,
        actorId: user.id,
        action: 'time.recorded',
        entity: 'TimeEntry',
        entityId: result.entry.id,
        metadata: { type: result.entry.type },
      });
      return result;
    } catch (e) {
      throw e;
    }
  }

  async today(user: AuthUser) {
    const now = new Date();
    const startOfDay = new Date(now);
    startOfDay.setHours(0, 0, 0, 0);

    const [entries, last] = await Promise.all([
      this.db.effectiveTimeEntry.findMany({
        where: { userId: user.id, recordedAt: { gte: startOfDay } },
        orderBy: { recordedAt: 'asc' },
        select: { id: true, type: true, recordedAt: true, note: true, adjustmentRequestId: true },
      }),
      this.db.effectiveTimeEntry.findFirst({
        where: { userId: user.id },
        orderBy: { recordedAt: 'desc' },
        select: { type: true, recordedAt: true },
      }),
    ]);

    return {
      status: statusFromLastEntry(last?.type),
      since: last?.recordedAt ?? null,
      workedSeconds: computeWorkedSeconds(entries, now),
      entries,
      serverTime: now.toISOString(),
    };
  }

  history(user: AuthUser, query: HistoryQueryDto) {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - DEFAULT_HISTORY_DAYS * 86_400_000);
    if (from > to) throw new BadRequestException('"from" deve ser anterior a "to"');

    return this.db.effectiveTimeEntry.findMany({
      where: { userId: user.id, recordedAt: { gte: from, lte: to } },
      orderBy: { recordedAt: 'desc' },
      take: HISTORY_LIMIT,
      select: { id: true, type: true, recordedAt: true, note: true, adjustmentRequestId: true },
    });
  }

  async report(user: AuthUser, query: TimeReportQueryDto) {
    const to = query.to ? new Date(query.to) : new Date();
    const from = query.from ? new Date(query.from) : new Date(to.getTime() - 30 * 86_400_000);
    if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to || to > new Date() || to.getTime() - from.getTime() > 92 * 86_400_000) throw new BadRequestException('Informe um período válido de até 92 dias, sem datas futuras');
    let departmentId = query.departmentId;
    if (user.role === Role.TEAM_LEADER) {
      const leader = await this.db.user.findFirst({ where: { id: user.id, companyId: user.companyId, active: true }, select: { departmentId: true } });
      if (!leader?.departmentId) throw new ForbiddenException('Seu perfil não está associado a um departamento');
      if (departmentId && departmentId !== leader.departmentId) throw new ForbiddenException('O relatório está limitado ao seu departamento');
      departmentId = leader.departmentId;
    }
    if (departmentId) {
      const department = await this.db.department.findFirst({ where: { id: departmentId, companyId: user.companyId }, select: { id: true } });
      if (!department) throw new BadRequestException('Departamento inválido');
    }
    const people = await this.db.user.findMany({ where: { companyId: user.companyId, ...(departmentId ? { departmentId } : {}) }, orderBy: { name: 'asc' }, select: { id: true, name: true, active: true, department: { select: { id: true, name: true } } } });
    const peopleById = new Map(people.map((person: any) => [person.id, person]));
    const entries = people.length ? await this.db.effectiveTimeEntry.findMany({ where: { companyId: user.companyId, userId: { in: people.map((person: any) => person.id) }, recordedAt: { gte: from, lte: to } }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }], take: 5000, select: { id: true, userId: true, type: true, recordedAt: true, note: true, adjustmentRequestId: true } }) : [];
    return { generatedAt: new Date().toISOString(), from: from.toISOString(), to: to.toISOString(), entries: entries.map((entry: any) => ({ ...entry, employee: peopleById.get(entry.userId) ?? null })) };
  }

  /** Presença da equipe: último registro de cada usuário ativo da empresa. */
  async team(companyId: string) {
    const users = await this.db.user.findMany({
      where: { companyId, active: true },
      orderBy: { name: 'asc' },
      select: {
        id: true,
        name: true,
        role: true,
        jobTitle: true,
        department: { select: { id: true, name: true } },
      },
    });
    const entries = users.length ? await this.db.effectiveTimeEntry.findMany({ where: { companyId, userId: { in: users.map((user: any) => user.id) } }, orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }], distinct: ['userId'], select: { userId: true, type: true, recordedAt: true } }) : [];
    const latest = new Map(entries.map((entry: any) => [entry.userId, entry]));
    return users.map((u: any) => {
      const last = latest.get(u.id) as any;
      return {
      ...u,
      status: statusFromLastEntry(last?.type),
      since: last?.recordedAt ?? null,
    }; });
  }

  async adjustmentRequests(user: AuthUser) {
    return this.db.timeAdjustmentRequest.findMany({ where: { userId: user.id, companyId: user.companyId }, orderBy: { createdAt: 'desc' }, take: 50 });
  }

  async pendingAdjustments(companyId: string) {
    const requests = await this.db.timeAdjustmentRequest.findMany({ where: { companyId, status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: 200 });
    const ids = [...new Set(requests.map((request: any) => request.userId))];
    const users = ids.length ? await this.db.user.findMany({ where: { id: { in: ids }, companyId }, select: { id: true, name: true, email: true } }) : [];
    const names = new Map(users.map((user: any) => [user.id, user]));
    return requests.map((request: any) => ({ ...request, user: names.get(request.userId) ?? null }));
  }

  async requestAdjustment(user: AuthUser, input: CreateTimeAdjustmentDto) {
    const calendarDay = new Date(`${input.requestDate}T00:00:00.000Z`);
    if (Number.isNaN(calendarDay.getTime()) || calendarDay.toISOString().slice(0, 10) !== input.requestDate) throw new BadRequestException('Data da solicitação inválida');
    const offset = input.timezoneOffsetMinutes ?? 0;
    const requestStart = new Date(calendarDay.getTime() + offset * 60_000);
    const nextDay = new Date(requestStart.getTime() + 86_400_000);
    const localToday = new Date(Date.now() - offset * 60_000).toISOString().slice(0, 10);
    if (input.requestDate > localToday || Date.parse(`${localToday}T00:00:00Z`) - calendarDay.getTime() > 30 * 86_400_000) throw new BadRequestException('A solicitação deve ser de hoje ou dos últimos 30 dias');
    const existing = await this.db.effectiveTimeEntry.findMany({ where: { companyId: user.companyId, userId: user.id, recordedAt: { gte: requestStart, lt: nextDay } }, orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }], select: { id: true, type: true, recordedAt: true, note: true } });
    const replacements = input.entries.map((entry) => entry.replacesEntryId).filter((id): id is string => !!id);
    if (new Set(replacements).size !== replacements.length) throw new BadRequestException('Cada registro original pode ser substituído apenas uma vez');
    if (replacements.some((id) => !existing.some((entry: any) => entry.id === id))) throw new BadRequestException('Um registro selecionado não pertence à sua jornada nessa data');
    for (const entry of input.entries) {
      const timestamp = new Date(entry.recordedAt);
      if (Number.isNaN(timestamp.getTime())) throw new BadRequestException('Informe um horário válido para cada evento');
      const localDate = new Date(timestamp.getTime() - offset * 60_000).toISOString().slice(0, 10);
      if (localDate !== input.requestDate || timestamp > new Date()) throw new BadRequestException('Os horários devem pertencer à data solicitada e não podem estar no futuro');
    }
    const timeline = [
      ...existing.filter((entry: any) => !replacements.includes(entry.id)),
      ...input.entries.map((entry) => ({ id: '', type: entry.type, recordedAt: new Date(entry.recordedAt) })),
    ].sort((a: any, b: any) => a.recordedAt.getTime() - b.recordedAt.getTime() || String(a.id).localeCompare(String(b.id)));
    let state: import('./time.rules').PresenceStatus = 'OFFLINE';
    for (const entry of timeline) {
      if (!ALLOWED_TRANSITIONS[state].includes(entry.type as any)) throw new BadRequestException(`Sequência de jornada inválida: ${entry.type}`);
      state = statusFromLastEntry(entry.type);
    }
    try {
      const request = await this.db.timeAdjustmentRequest.create({ data: { companyId: user.companyId, userId: user.id, requestDate: input.requestDate, timezoneOffsetMinutes: offset, reason: input.reason.trim(), proposedEntries: input.entries } });
      await this.audit.log({ companyId: user.companyId, actorId: user.id, action: 'time.adjustment.requested', entity: 'TimeAdjustmentRequest', entityId: request.id, metadata: { requestDate: input.requestDate, entryCount: input.entries.length } });
      return request;
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002') throw new ConflictException('Já existe uma solicitação pendente para essa data');
      throw error;
    }
  }

  async decideAdjustment(user: AuthUser, id: string, status: 'APPROVED' | 'REJECTED', decisionNote?: string) {
    const request = await this.db.timeAdjustmentRequest.findFirst({ where: { id, companyId: user.companyId } });
    if (!request) throw new NotFoundException('Solicitação de ajuste não encontrada');
    const { data, error } = await this.db.adminClient.rpc('decide_time_adjustment', { p_request_id: id, p_decider_id: user.id, p_status: status, p_decision_note: decisionNote?.trim() || null });
    if (error) throw new ConflictException(error.message.includes('pending') ? 'Esta solicitação já foi decidida' : 'Não foi possível registrar a decisão');
    await this.audit.log({ companyId: user.companyId, actorId: user.id, action: `time.adjustment.${status.toLowerCase()}`, entity: 'TimeAdjustmentRequest', entityId: id, metadata: { requestDate: request.requestDate } });
    await this.db.notification.create({ data: { companyId: user.companyId, userId: request.userId, title: status === 'APPROVED' ? 'Ajuste de jornada aprovado' : 'Ajuste de jornada recusado', body: decisionNote?.trim() || `Solicitação para ${request.requestDate}`, href: '/time' } });
    return data;
  }
}
