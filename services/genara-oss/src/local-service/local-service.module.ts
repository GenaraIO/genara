import { Module } from '@nestjs/common';
import { LocalServiceController } from './local-service.controller';
import { LocalServiceService } from './local-service.service';

@Module({
  imports: [],
  controllers: [LocalServiceController],
  providers: [LocalServiceService],
  exports: [LocalServiceService],
})
export class LocalServiceModule {}
