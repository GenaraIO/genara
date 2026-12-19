import { Module, forwardRef } from '@nestjs/common';
import { HistoryServiceModule } from '../history-service/history-service.module';
import { PluginServiceModule } from '../plugin-service/plugin-service.module';
import { ProjectServiceController } from './project-service.controller';
import { ProjectServiceService } from './project-service.service';

@Module({
  imports: [forwardRef(() => HistoryServiceModule), PluginServiceModule],
  controllers: [ProjectServiceController],
  providers: [ProjectServiceService],
  exports: [ProjectServiceService],
})
export class ProjectServiceModule {}
