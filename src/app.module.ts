import { Module } from '@nestjs/common';
import { CliServiceModule } from './cli-service/cli-service.module';
import { HistoryServiceModule } from './history-service/history-service.module';
import { McpServiceModule } from './mcp-service/mcp-service.module';
import { PersistenceModule } from './persistence.module';
import { PluginServiceModule } from './plugin-service/plugin-service.module';
import { ProjectServiceModule } from './project-service/project-service.module';
import { UiServiceModule } from './ui-service/ui-service.module';

@Module({
  imports: [CliServiceModule, HistoryServiceModule, McpServiceModule, PluginServiceModule, ProjectServiceModule, UiServiceModule, PersistenceModule],
})
export class AppModule {}
