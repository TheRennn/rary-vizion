import { Controller, Get, Query } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, MinRole, RequirePermission } from '../common/decorators';
import { Role } from '../common/domain-types';
import { DashboardQueryDto } from '../dashboard/dashboard.dto';
import { MonitorService } from './monitor.service';

@Controller('monitor')
export class MonitorController {
  constructor(private readonly monitor: MonitorService) {}

  @Get()
  @MinRole(Role.MANAGER)
  @RequirePermission('monitor', 'view')
  overview(@CurrentUser() user: AuthUser, @Query() query: DashboardQueryDto) {
    return this.monitor.overview(user, query);
  }
}
