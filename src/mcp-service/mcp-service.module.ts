import { Module } from '@nestjs/common';
import { ProjectServiceModule } from '../project-service/project-service.module';
import { McpServiceController } from './mcp-service.controller';
import { McpServiceService } from './mcp-service.service';

@Module({
  imports: [ProjectServiceModule],
  controllers: [McpServiceController],
  providers: [McpServiceService],
  exports: [McpServiceService],
})
export class McpServiceModule {}
