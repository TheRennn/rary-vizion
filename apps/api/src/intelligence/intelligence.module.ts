import { Module } from '@nestjs/common';
import { DashboardModule } from '../dashboard/dashboard.module';
import { IntelligenceController } from './intelligence.controller';
import { IntelligenceService } from './intelligence.service';

@Module({ imports: [DashboardModule], controllers: [IntelligenceController], providers: [IntelligenceService] })
export class IntelligenceModule {}
