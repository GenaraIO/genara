import { Module } from '@nestjs/common';
import { HistoryServiceModule } from '../history-service/history-service.module';
import { PluginServiceModule } from '../plugin-service/plugin-service.module';
import { ProjectServiceModule } from '../project-service/project-service.module';
import { UiServiceModule } from '../ui-service/ui-service.module';
import { CliServiceController } from './cli-service.controller';
import { CliServiceService } from './cli-service.service';

@Module({
  imports: [HistoryServiceModule, PluginServiceModule, ProjectServiceModule, UiServiceModule],
  controllers: [CliServiceController],
  providers: [CliServiceService],
  exports: [CliServiceService],
})
export class CliServiceModule {}
