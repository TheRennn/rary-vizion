import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { Role } from '../common/domain-types';
import { CurrentUser, MinRole, RequirePermission } from '../common/decorators';
import { ClockDto, HistoryQueryDto, TimeReportQueryDto } from './dto/time.dto';
import { TimeService } from './time.service';
import { CreateTimeAdjustmentDto, DecideTimeAdjustmentDto } from './dto/time-adjustment.dto';

@Controller('time')
export class TimeController {
  constructor(private readonly time: TimeService) {}

  @Post('clock')
  @RequirePermission('time', 'create')
  @HttpCode(201)
  clock(@CurrentUser() user: AuthUser, @Body() dto: ClockDto) {
    return this.time.clock(user, dto);
  }

  @Get('today')
  @RequirePermission('time', 'view')
  today(@CurrentUser() user: AuthUser) {
    return this.time.today(user);
  }

  @Get('history')
  @RequirePermission('time', 'view')
  history(@CurrentUser() user: AuthUser, @Query() query: HistoryQueryDto) {
    return this.time.history(user, query);
  }

  @Get('report')
  @MinRole(Role.TEAM_LEADER)
  @RequirePermission('reports', 'view')
  report(@CurrentUser() user: AuthUser, @Query() query: TimeReportQueryDto) { return this.time.report(user, query); }

  @Get('team')
  @MinRole(Role.MANAGER)
  @RequirePermission('time', 'view')
  team(@CurrentUser() user: AuthUser) {
    return this.time.team(user.companyId);
  }

  @Get('adjustments')
  @RequirePermission('time', 'view')
  adjustmentRequests(@CurrentUser() user: AuthUser) { return this.time.adjustmentRequests(user); }

  @Get('adjustments/pending')
  @MinRole(Role.MANAGER)
  @RequirePermission('time', 'approve')
  pendingAdjustments(@CurrentUser() user: AuthUser) { return this.time.pendingAdjustments(user.companyId); }

  @Post('adjustments')
  @RequirePermission('time', 'create')
  requestAdjustment(@CurrentUser() user: AuthUser, @Body() body: CreateTimeAdjustmentDto) { return this.time.requestAdjustment(user, body); }

  @Patch('adjustments/:id/decision')
  @MinRole(Role.MANAGER)
  @RequirePermission('time', 'approve')
  decideAdjustment(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: DecideTimeAdjustmentDto) { return this.time.decideAdjustment(user, id, body.status, body.decisionNote); }
}
