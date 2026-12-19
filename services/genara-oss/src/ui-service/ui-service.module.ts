import { Module } from '@nestjs/common';
import { HistoryServiceModule } from '../history-service/history-service.module';
import { ProjectServiceModule } from '../project-service/project-service.module';
import { UiServiceController } from './ui-service.controller';
import { UiServiceService } from './ui-service.service';

@Module({
  imports: [HistoryServiceModule, ProjectServiceModule],
  controllers: [UiServiceController],
  providers: [UiServiceService],
  exports: [UiServiceService],
})
export class UiServiceModule {}
