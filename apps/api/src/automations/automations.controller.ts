import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, MinRole, RequirePermission } from '../common/decorators';
import { Role } from '../common/domain-types';
import { CreateAutomationDto, UpdateAutomationDto } from './automations.dto';
import { AutomationsService } from './automations.service';

@Controller('automations')
@MinRole(Role.MANAGER)
@RequirePermission('automations', 'view')
export class AutomationsController {
  constructor(private readonly automations: AutomationsService) {}
  @Get() list(@CurrentUser() user: AuthUser) { return this.automations.list(user); }
  @Post() @RequirePermission('automations', 'create') create(@CurrentUser() user: AuthUser, @Body() body: CreateAutomationDto) { return this.automations.create(user, body); }
  @Patch(':id') @RequirePermission('automations', 'edit') update(@CurrentUser() user: AuthUser, @Param('id') id: string, @Body() body: UpdateAutomationDto) { return this.automations.update(user, id, body); }
}
