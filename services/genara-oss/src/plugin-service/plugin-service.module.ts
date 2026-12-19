import { Module } from '@nestjs/common';
import { PluginServiceController } from './plugin-service.controller';
import { PluginServiceService } from './plugin-service.service';

@Module({
  imports: [],
  controllers: [PluginServiceController],
  providers: [PluginServiceService],
  exports: [PluginServiceService],
})
export class PluginServiceModule {}
