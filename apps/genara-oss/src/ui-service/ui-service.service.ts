import { Injectable, Inject, forwardRef, NotImplementedException } from '@nestjs/common';
import { HistoryServiceService } from '../history-service/history-service.service';
import { ProjectServiceService } from '../project-service/project-service.service';

type Relation<T> = T;

@Injectable()
export class UiServiceService {
  constructor(
    @Inject(forwardRef(() => HistoryServiceService)) private readonly historyService: Relation<HistoryServiceService>,
    @Inject(forwardRef(() => ProjectServiceService)) private readonly projectService: Relation<ProjectServiceService>,
  ) {}

  async compareHistory(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/history/compare');
  }

  async importVariables(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/variables/import');
  }

  async listDatabases(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/databases');
  }

  async listDataTypes(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/data-types');
  }

  async listEndpoints(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/endpoints');
  }

  async listEnums(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/enums');
  }

  async listEvents(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/events');
  }

  async listPlugins(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/plugins');
  }

  async listProcesses(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/processes');
  }

  async listProjects(): Promise<void> {
    throw new NotImplementedException('GET /projects');
  }

  async listServices(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/services');
  }

  async listTools(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/tools');
  }

  async listVariables(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/variables');
  }

  async listWorkflows(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/workflows');
  }

  async serveAsset(): Promise<void> {
    throw new NotImplementedException('GET /assets/:file');
  }

  async serveWebsite(): Promise<void> {
    throw new NotImplementedException('GET /');
  }

  async showAccess(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/access');
  }

  async showChange(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/history/:changeId');
  }

  async showDatabase(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/databases/:databaseId');
  }

  async showDataType(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/data-type/:dataTypeId');
  }

  async showDeployment(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/deployment');
  }

  async showExport(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/export');
  }

  async showHistory(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/history');
  }

  async showInfrastructure(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/infrastructure');
  }

  async showPlugin(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/plugins/:pluginId');
  }

  async showProject(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug');
  }

  async showService(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/services/:serviceId');
  }

  async showSettings(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/settings');
  }

  async showTool(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/tools/:toolId');
  }

  async showVariable(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/variables/:variableKey');
  }

  async showWorkflow(): Promise<void> {
    throw new NotImplementedException('GET /project/:projectSlug/workflows/:workflowId');
  }
}
