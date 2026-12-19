import { Module, forwardRef } from '@nestjs/common';
import { ProjectServiceModule } from '../project-service/project-service.module';
import { HistoryServiceController } from './history-service.controller';
import { HistoryServiceService } from './history-service.service';

@Module({
  imports: [forwardRef(() => ProjectServiceModule)],
  controllers: [HistoryServiceController],
  providers: [HistoryServiceService],
  exports: [HistoryServiceService],
})
export class HistoryServiceModule {}
