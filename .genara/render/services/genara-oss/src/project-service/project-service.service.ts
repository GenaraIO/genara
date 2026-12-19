import { Inject, Injectable, NotImplementedException, forwardRef } from '@nestjs/common';
import { CreateDataType } from '../dto/create-data-type.dto';
import { CreateEndpoint } from '../dto/create-endpoint.dto';
import { CreateEvent } from '../dto/create-event.dto';
import { CreateProcess } from '../dto/create-process.dto';
import { CreateProjectRequest } from '../dto/create-project-request.dto';
import { CreateProjectResponse } from '../dto/create-project-response.dto';
import { CreateService } from '../dto/create-service.dto';
import { CreateVariable } from '../dto/create-variable.dto';
import { CreateWorkflow } from '../dto/create-workflow.dto';
import { DeleteProjectResponse } from '../dto/delete-project-response.dto';
import { DeleteQuery } from '../dto/delete-query.dto';
import { FindProjectResponse } from '../dto/find-project-response.dto';
import { GetProjectResponse } from '../dto/get-project-response.dto';
import { PluginParams } from '../dto/plugin-params.dto';
import { ProjectGraphResponse } from '../dto/project-graph-response.dto';
import { SearchQuery } from '../dto/search-query.dto';
import { UpdateDataType } from '../dto/update-data-type.dto';
import { UpdateEndpoint } from '../dto/update-endpoint.dto';
import { UpdateEvent } from '../dto/update-event.dto';
import { UpdatePlugin } from '../dto/update-plugin.dto';
import { UpdateProcess } from '../dto/update-process.dto';
import { UpdateProjectRequest } from '../dto/update-project-request.dto';
import { UpdateProjectResponse } from '../dto/update-project-response.dto';
import { UpdateService } from '../dto/update-service.dto';
import { UpdateVariable } from '../dto/update-variable.dto';
import { UpdateWorkflow } from '../dto/update-workflow.dto';
import { UpsertAccessEntry } from '../dto/upsert-access-entry.dto';
import { GenaraDbPrismaService } from '../genara-db.prisma.service';
import { HistoryServiceService } from '../history-service/history-service.service';
import { PluginServiceService } from '../plugin-service/plugin-service.service';

type Relation<T> = T;

@Injectable()
export class ProjectServiceService {
  constructor(
    @Inject(forwardRef(() => HistoryServiceService)) private readonly historyService: Relation<HistoryServiceService>,
    @Inject(forwardRef(() => PluginServiceService)) private readonly pluginService: Relation<PluginServiceService>,
    private readonly genaraDbPrisma: GenaraDbPrismaService,
  ) {}

  async canDeleteCronJob(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/cron-jobs/:id/can-delete');
  }

  async canDeleteDataType(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/data-types/:id/can-delete');
  }

  async canDeleteEndpoint(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/endpoints/:id/can-delete');
  }

  async canDeleteEnum(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/enums/:id/can-delete');
  }

  async canDeleteEvent(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/events/:id/can-delete');
  }

  async canDeleteProcess(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/processes/:id/can-delete');
  }

  async canDeleteService(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:id/can-delete');
  }

  async createBucket(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/buckets');
  }

  async createCollection(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/collections');
  }

  async createCronJob(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/cron-jobs');
  }

  async createDatabase(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/databases');
  }

  async createDataType(body: CreateDataType): Promise<void> {
    throw new NotImplementedException('POST /:projectId/data-types');
  }

  async createEndpoint(body: CreateEndpoint): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services/:serviceId/endpoints');
  }

  async createEnum(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/enums');
  }

  async createEvent(body: CreateEvent): Promise<void> {
    throw new NotImplementedException('POST /:projectId/events');
  }

  async createExternalTool(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/external-tools');
  }

  async createProcess(body: CreateProcess): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services/:serviceId/processes');
  }

  async createProject(body: CreateProjectRequest): Promise<CreateProjectResponse> {
    throw new NotImplementedException('POST /');
  }

  async createRuleSet(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/rule-sets');
  }

  async createService(body: CreateService): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services');
  }

  async createTable(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/tables');
  }

  async createVariable(body: CreateVariable): Promise<void> {
    throw new NotImplementedException('POST /:projectId/variables');
  }

  async createWorkflow(body: CreateWorkflow): Promise<void> {
    throw new NotImplementedException('POST /:projectId/workflows');
  }

  async dataTypeReferences(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/data-types/references');
  }

  async deleteBucket(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/buckets/:id');
  }

  async deleteCollection(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/collections/:id');
  }

  async deleteCronJob(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/cron-jobs/:id');
  }

  async deleteDatabase(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/databases/:id');
  }

  async deleteDataType(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/data-types/:id');
  }

  async deleteEndpoint(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/services/:serviceId/endpoints/:id');
  }

  async deleteEnum(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/enums/:id');
  }

  async deleteEvent(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/events/:id');
  }

  async deleteExternalTool(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/external-tools/:id');
  }

  async deleteProcess(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/services/:serviceId/processes/:id');
  }

  async deleteProject(): Promise<DeleteProjectResponse> {
    throw new NotImplementedException('DELETE /:projectId');
  }

  async deleteRuleSet(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/rule-sets/:id');
  }

  async deleteService(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/services/:id');
  }

  async deleteTable(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/tables/:id');
  }

  async deleteVariable(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/variables/:id');
  }

  async deleteWorkflow(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/workflows/:id');
  }

  async endpointLineage(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/endpoints/:id/lineage');
  }

  async findProjects(): Promise<FindProjectResponse> {
    throw new NotImplementedException('GET /');
  }

  async getAccessMatrix(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/access-control/matrix');
  }

  async getBucket(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/buckets/:id');
  }

  async getCollection(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/collections/:id');
  }

  async getCronJob(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/cron-jobs/:id');
  }

  async getDatabase(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/databases/:id');
  }

  async getDataType(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/data-types/:id');
  }

  async getEndpoint(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/endpoints/:id');
  }

  async getEnum(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/enums/:id');
  }

  async getEvent(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/events/:id');
  }

  async getExternalTool(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/external-tools/:id');
  }

  async getGitTarget(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/git-target');
  }

  async getProcess(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/processes/:id');
  }

  async getProject(): Promise<GetProjectResponse> {
    throw new NotImplementedException('GET /:projectId');
  }

  async getProjectGraph(): Promise<ProjectGraphResponse> {
    throw new NotImplementedException('GET /:projectId/graph');
  }

  async getRuleSet(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/rule-sets/:id');
  }

  async getService(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:id');
  }

  async getTable(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/tables/:id');
  }

  async getVariable(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/variables/:id');
  }

  async getWorkflow(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workflows/:id');
  }

  async getWorkflowCanvas(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workflows/:id/canvas');
  }

  async importVariables(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/variables/import');
  }

  async linkBucket(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/buckets/:id/links');
  }

  async linkDatabase(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/databases/:id/links');
  }

  async listBuckets(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/buckets');
  }

  async listCollections(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/collections');
  }

  async listCronJobs(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/cron-jobs');
  }

  async listDatabases(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/databases');
  }

  async listDataTypes(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/data-types');
  }

  async listEndpoints(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/endpoints');
  }

  async listEnums(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/enums');
  }

  async listEvents(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/events');
  }

  async listExternalTools(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/external-tools');
  }

  async listProcesses(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/processes');
  }

  async listRuleSets(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/rule-sets');
  }

  async listServices(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services');
  }

  async listTables(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/tables');
  }

  async listVariables(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/variables');
  }

  async listWorkflows(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workflows');
  }

  async pluginsOverview(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/plugins');
  }

  async predefinedDataTypes(): Promise<void> {
    throw new NotImplementedException('GET /predefined-data-types');
  }

  async putGitTarget(): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/git-target');
  }

  async removeAccessEntry(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/access-control/entries/:id');
  }

  async replaceCollection(): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/collections/:id');
  }

  async replaceTable(): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/tables/:id');
  }

  async resolveSlug(): Promise<void> {
    throw new NotImplementedException('GET /resolve/:ownerUserId/:slug');
  }

  async restoreProject(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/restore');
  }

  async saveWorkflowCanvas(): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/workflows/:id/canvas');
  }

  async search(query: SearchQuery): Promise<void> {
    throw new NotImplementedException('GET /:projectId/search');
  }

  async serviceDependencies(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workflows/service-dependencies');
  }

  async unlinkBucket(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/buckets/:id/links/:serviceId');
  }

  async unlinkDatabase(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/databases/:id/links/:serviceId');
  }

  async updateBucket(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/buckets/:id');
  }

  async updateCronJob(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/cron-jobs/:id');
  }

  async updateDatabase(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/databases/:id');
  }

  async updateDataType(body: UpdateDataType): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/data-types/:id');
  }

  async updateEndpoint(body: UpdateEndpoint): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/services/:serviceId/endpoints/:id');
  }

  async updateEnum(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/enums/:id');
  }

  async updateEvent(body: UpdateEvent): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/events/:id');
  }

  async updateExternalTool(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/external-tools/:id');
  }

  async updatePlugin(params: PluginParams, body: UpdatePlugin): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/plugins/:namespaceId/:name');
  }

  async updateProcess(body: UpdateProcess): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/services/:serviceId/processes/:id');
  }

  async updateProject(body: UpdateProjectRequest): Promise<UpdateProjectResponse> {
    throw new NotImplementedException('PATCH /:projectId');
  }

  async updateRuleSet(): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/rule-sets/:id');
  }

  async updateService(body: UpdateService): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/services/:id');
  }

  async updateVariable(body: UpdateVariable): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/variables/:id');
  }

  async updateWorkflow(body: UpdateWorkflow): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/workflows/:id');
  }

  async upsertAccessEntry(body: UpsertAccessEntry): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/access-control/entries');
  }

  async workflowPalette(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workflows/palette');
  }
}
