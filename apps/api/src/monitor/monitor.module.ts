import { Module } from '@nestjs/common';
import { DashboardModule } from '../dashboard/dashboard.module';
import { MonitorController } from './monitor.controller';
import { MonitorService } from './monitor.service';

@Module({ imports: [DashboardModule], controllers: [MonitorController], providers: [MonitorService] })
export class MonitorModule {}
