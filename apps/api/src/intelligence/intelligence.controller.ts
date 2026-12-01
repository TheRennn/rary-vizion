import { Body, Controller, Get, Post } from '@nestjs/common';
import { AuthUser } from '../common/auth-user';
import { CurrentUser, MinRole, RequirePermission } from '../common/decorators';
import { Role } from '../common/domain-types';
import { AskIntelligenceDto } from './intelligence.dto';
import { IntelligenceService } from './intelligence.service';

@Controller('intelligence')
@MinRole(Role.MANAGER)
@RequirePermission('intelligence', 'view')
export class IntelligenceController {
  constructor(private readonly intelligence: IntelligenceService) {}

  @Get('status') status() { return this.intelligence.status; }

  @Post('ask')
  @RequirePermission('intelligence', 'create')
  ask(@CurrentUser() user: AuthUser, @Body() body: AskIntelligenceDto) { return this.intelligence.ask(user, body); }
}
