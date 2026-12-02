import { Injectable } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { AuditService } from '../audit/audit.service';
import { DashboardService } from '../dashboard/dashboard.service';
import { DashboardQueryDto } from '../dashboard/dashboard.dto';

@Injectable()
export class MonitorService {
  constructor(private readonly dashboard: DashboardService, private readonly audit: AuditService) {}

  async overview(user: AuthUser, query: DashboardQueryDto) {
    const overview = await this.dashboard.overview(user, query.period, query.departmentId);
    await this.audit.log({
      companyId: user.companyId,
      actorId: user.id,
      action: 'monitor.aggregate.viewed',
      entity: 'MonitorSummary',
      metadata: { period: query.period, departmentId: query.departmentId ?? null },
    });
    return {
      generatedAt: overview.generatedAt,
      period: overview.period,
      workforce: overview.workforce,
      attendance: overview.attendance,
      projects: overview.projects,
      source: 'Registros de jornada e projetos persistidos; sem telemetria de dispositivo ou rastreamento individual.',
    };
  }
}
