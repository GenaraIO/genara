import { Inject, Injectable, NotImplementedException, forwardRef } from '@nestjs/common';
import { AttachRuleSetFields } from '../dto/attach-rule-set-fields.dto';
import { ConnectionQuery } from '../dto/connection-query.dto';
import { CreateActor } from '../dto/create-actor.dto';
import { CreateCollection } from '../dto/create-collection.dto';
import { CreateConnection } from '../dto/create-connection.dto';
import { CreateCronJob } from '../dto/create-cron-job.dto';
import { CreateDataType } from '../dto/create-data-type.dto';
import { CreateDatabase } from '../dto/create-database.dto';
import { CreateEndpoint } from '../dto/create-endpoint.dto';
import { CreateEnum } from '../dto/create-enum.dto';
import { CreateEvent } from '../dto/create-event.dto';
import { CreateExternalTool } from '../dto/create-external-tool.dto';
import { CreateFlow } from '../dto/create-flow.dto';
import { CreateFunction } from '../dto/create-function.dto';
import { CreateProjectRequest } from '../dto/create-project-request.dto';
import { CreateProjectResponse } from '../dto/create-project-response.dto';
import { CreateRuleSet } from '../dto/create-rule-set.dto';
import { CreateService } from '../dto/create-service.dto';
import { CreateTable } from '../dto/create-table.dto';
import { CreateVariable } from '../dto/create-variable.dto';
import { CreateWorkload } from '../dto/create-workload.dto';
import { DeleteProjectResponse } from '../dto/delete-project-response.dto';
import { DeleteQuery } from '../dto/delete-query.dto';
import { DesignHintDraft } from '../dto/design-hint-draft.dto';
import { DuplicateProject } from '../dto/duplicate-project.dto';
import { FindProjectResponse } from '../dto/find-project-response.dto';
import { FindProject } from '../dto/find-project.dto';
import { FlowCanvas } from '../dto/flow-canvas.dto';
import { FlowConnection } from '../dto/flow-connection.dto';
import { FunctionQuery } from '../dto/function-query.dto';
import { GetProjectResponse } from '../dto/get-project-response.dto';
import { GrantAllConnections } from '../dto/grant-all-connections.dto';
import { ImportProject } from '../dto/import-project.dto';
import { ImportVariables } from '../dto/import-variables.dto';
import { PluginInstallationsQuery } from '../dto/plugin-installations-query.dto';
import { PluginParams } from '../dto/plugin-params.dto';
import { ProjectGraphResponse } from '../dto/project-graph-response.dto';
import { ReplaceCollection } from '../dto/replace-collection.dto';
import { ReplaceTable } from '../dto/replace-table.dto';
import { RevokeAllConnections } from '../dto/revoke-all-connections.dto';
import { ScanRepository } from '../dto/scan-repository.dto';
import { SearchQuery } from '../dto/search-query.dto';
import { SetManyConnections } from '../dto/set-many-connections.dto';
import { SlugAvailabilityQuery } from '../dto/slug-availability-query.dto';
import { UpdateActor } from '../dto/update-actor.dto';
import { UpdateCronJob } from '../dto/update-cron-job.dto';
import { UpdateDataType } from '../dto/update-data-type.dto';
import { UpdateDatabase } from '../dto/update-database.dto';
import { UpdateEndpoint } from '../dto/update-endpoint.dto';
import { UpdateEnum } from '../dto/update-enum.dto';
import { UpdateEvent } from '../dto/update-event.dto';
import { UpdateExternalTool } from '../dto/update-external-tool.dto';
import { UpdateFlow } from '../dto/update-flow.dto';
import { UpdateFunction } from '../dto/update-function.dto';
import { UpdateImportLeftover } from '../dto/update-import-leftover.dto';
import { UpdatePlugin } from '../dto/update-plugin.dto';
import { UpdateProjectRequest } from '../dto/update-project-request.dto';
import { UpdateProjectResponse } from '../dto/update-project-response.dto';
import { UpdateRuleSet } from '../dto/update-rule-set.dto';
import { UpdateService } from '../dto/update-service.dto';
import { UpdateVariable } from '../dto/update-variable.dto';
import { UpdateWorkload } from '../dto/update-workload.dto';
import { HistoryServiceService } from '../history-service/history-service.service';
import { LocalDbPrismaService } from '../local-db.prisma.service';
import { PluginServiceService } from '../plugin-service/plugin-service.service';
import { ProjectDbPrismaService } from '../project-db.prisma.service';

type Relation<T> = T;

@Injectable()
export class ProjectServiceService {
  constructor(
    @Inject(forwardRef(() => HistoryServiceService)) private readonly historyService: Relation<HistoryServiceService>,
    @Inject(forwardRef(() => PluginServiceService)) private readonly pluginService: Relation<PluginServiceService>,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async addFlowConnection(body: FlowConnection): Promise<void> {
    throw new NotImplementedException('POST /:projectId/flows/:id/connections');
  }

  async addStar(): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/star');
  }

  async applyImport(body: ImportProject): Promise<void> {
    throw new NotImplementedException('POST /import');
  }

  async attachRuleSetFields(body: AttachRuleSetFields): Promise<void> {
    throw new NotImplementedException('POST /:projectId/rule-sets/:id/fields');
  }

  async canDeleteActor(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/actors/:id/can-delete');
  }

  async canDeleteCollection(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/collections/:id/can-delete');
  }

  async canDeleteConnection(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/connections/:id/can-delete');
  }

  async canDeleteCronJob(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/cron-jobs/:id/can-delete');
  }

  async canDeleteDatabase(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/databases/:id/can-delete');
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

  async canDeleteFunction(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/functions/:id/can-delete');
  }

  async canDeleteRuleSet(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/rule-sets/:id/can-delete');
  }

  async canDeleteService(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:id/can-delete');
  }

  async canDeleteTable(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/tables/:id/can-delete');
  }

  async checkSlugAvailability(query: SlugAvailabilityQuery): Promise<void> {
    throw new NotImplementedException('GET /:projectId/slug-availability');
  }

  async checkTableDesignHints(body: DesignHintDraft): Promise<void> {
    throw new NotImplementedException('POST /:projectId/tables/design-hints');
  }

  async createActor(body: CreateActor): Promise<void> {
    throw new NotImplementedException('POST /:projectId/actors');
  }

  async createCollection(body: CreateCollection): Promise<void> {
    throw new NotImplementedException('POST /:projectId/collections');
  }

  async createConnection(body: CreateConnection): Promise<void> {
    throw new NotImplementedException('POST /:projectId/connections');
  }

  async createCronJob(body: CreateCronJob): Promise<void> {
    throw new NotImplementedException('POST /:projectId/cron-jobs');
  }

  async createDatabase(body: CreateDatabase): Promise<void> {
    throw new NotImplementedException('POST /:projectId/databases');
  }

  async createDataType(body: CreateDataType): Promise<void> {
    throw new NotImplementedException('POST /:projectId/data-types');
  }

  async createEndpoint(body: CreateEndpoint): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services/:serviceId/endpoints');
  }

  async createEnum(body: CreateEnum): Promise<void> {
    throw new NotImplementedException('POST /:projectId/enums');
  }

  async createEvent(body: CreateEvent): Promise<void> {
    throw new NotImplementedException('POST /:projectId/events');
  }

  async createExternalTool(body: CreateExternalTool): Promise<void> {
    throw new NotImplementedException('POST /:projectId/external-tools');
  }

  async createFlow(body: CreateFlow): Promise<void> {
    throw new NotImplementedException('POST /:projectId/flows');
  }

  async createFunction(body: CreateFunction): Promise<void> {
    throw new NotImplementedException('POST /:projectId/functions');
  }

  async createProject(body: CreateProjectRequest): Promise<CreateProjectResponse> {
    throw new NotImplementedException('POST /');
  }

  async createRuleSet(body: CreateRuleSet): Promise<void> {
    throw new NotImplementedException('POST /:projectId/rule-sets');
  }

  async createService(body: CreateService): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services');
  }

  async createTable(body: CreateTable): Promise<void> {
    throw new NotImplementedException('POST /:projectId/tables');
  }

  async createVariable(body: CreateVariable): Promise<void> {
    throw new NotImplementedException('POST /:projectId/variables');
  }

  async createWorkload(body: CreateWorkload): Promise<void> {
    throw new NotImplementedException('POST /:projectId/workloads');
  }

  async dataTypeReferences(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/data-types/references');
  }

  async deleteActor(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/actors/:id');
  }

  async deleteCollection(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/collections/:id');
  }

  async deleteConnection(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/connections/:id');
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

  async deleteFlow(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/flows/:id');
  }

  async deleteFunction(query: DeleteQuery): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/functions/:id');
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

  async deleteWorkload(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/workloads/:id');
  }

  async detachRuleSetField(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/rule-sets/:id/fields/:fieldId');
  }

  async discardCronJobDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/cron-jobs/:id/draft');
  }

  async discardDatabaseDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/databases/:id/draft');
  }

  async discardDataTypeDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/data-types/:id/draft');
  }

  async discardEndpointDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/services/:serviceId/endpoints/:id/draft');
  }

  async discardEnumDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/enums/:id/draft');
  }

  async discardEventDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/events/:id/draft');
  }

  async discardExternalToolDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/external-tools/:id/draft');
  }

  async discardServiceDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/services/:id/draft');
  }

  async discardTableDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/tables/:id/draft');
  }

  async discardVariableDraft(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/variables/:id/draft');
  }

  async duplicateProject(body: DuplicateProject): Promise<void> {
    throw new NotImplementedException('POST /:projectId/duplicate');
  }

  async duplicateService(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/services/:id/duplicate');
  }

  async endpointLineage(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services/:serviceId/endpoints/:id/lineage');
  }

  async findProjects(query: FindProject): Promise<FindProjectResponse> {
    throw new NotImplementedException('GET /');
  }

  async findStarred(): Promise<void> {
    throw new NotImplementedException('GET /starred');
  }

  async findTrash(): Promise<void> {
    throw new NotImplementedException('GET /trash');
  }

  async flowPalette(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/flows/palette');
  }

  async getActor(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/actors/:id');
  }

  async getCollection(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/collections/:id');
  }

  async getConnection(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/connections/:id');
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

  async getFlow(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/flows/:id');
  }

  async getFlowCanvas(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/flows/:id/canvas');
  }

  async getFunction(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/functions/:id');
  }

  async getProject(): Promise<GetProjectResponse> {
    throw new NotImplementedException('GET /:projectId');
  }

  async getProjectGraph(): Promise<ProjectGraphResponse> {
    throw new NotImplementedException('GET /:projectId/graph');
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

  async getWorkload(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workloads/:id');
  }

  async grantAllConnections(body: GrantAllConnections): Promise<void> {
    throw new NotImplementedException('POST /:projectId/connections/grant-all');
  }

  async importVariables(body: ImportVariables): Promise<void> {
    throw new NotImplementedException('POST /:projectId/variables/import');
  }

  async layoutFlow(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/flows/:id/layout');
  }

  async listActors(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/actors');
  }

  async listCollections(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/collections');
  }

  async listConnections(query: ConnectionQuery): Promise<void> {
    throw new NotImplementedException('GET /:projectId/connections');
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

  async listFlows(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/flows');
  }

  async listFunctions(query: FunctionQuery): Promise<void> {
    throw new NotImplementedException('GET /:projectId/functions');
  }

  async listImportLeftovers(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/import-leftovers');
  }

  async listPluginInstallations(query: PluginInstallationsQuery): Promise<void> {
    throw new NotImplementedException('GET /plugins/installations');
  }

  async listRuleSets(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/rule-sets');
  }

  async listServices(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/services');
  }

  async listTableDesignHints(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/tables/design-hints');
  }

  async listTables(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/tables');
  }

  async listVariables(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/variables');
  }

  async listWorkloads(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/workloads');
  }

  async pluginsOverview(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/plugins');
  }

  async predefinedDataTypes(): Promise<void> {
    throw new NotImplementedException('GET /predefined-data-types');
  }

  async probeImport(body: ScanRepository): Promise<void> {
    throw new NotImplementedException('POST /import/probe');
  }

  async purgeProject(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/purge');
  }

  async recheckImportLeftovers(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/import-leftovers/recheck');
  }

  async removeFlowConnection(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/flows/:id/connections/:connectionId');
  }

  async removePlugin(params: PluginParams): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/plugins/:namespace/:name');
  }

  async removeStar(): Promise<void> {
    throw new NotImplementedException('DELETE /:projectId/star');
  }

  async replaceCollection(body: ReplaceCollection): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/collections/:id');
  }

  async replaceTable(body: ReplaceTable): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/tables/:id');
  }

  async resolveAddress(): Promise<void> {
    throw new NotImplementedException('GET /by-address/:handle/:slug');
  }

  async restoreProject(): Promise<void> {
    throw new NotImplementedException('POST /:projectId/restore');
  }

  async revokeAllConnections(query: DeleteQuery, body: RevokeAllConnections): Promise<void> {
    throw new NotImplementedException('POST /:projectId/connections/revoke-all');
  }

  async saveFlowCanvas(body: FlowCanvas): Promise<void> {
    throw new NotImplementedException('PUT /:projectId/flows/:id/canvas');
  }

  async scanImport(body: ScanRepository): Promise<void> {
    throw new NotImplementedException('POST /import/scan');
  }

  async search(query: SearchQuery): Promise<void> {
    throw new NotImplementedException('GET /:projectId/search');
  }

  async serviceDependencies(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/connections/service-dependencies');
  }

  async setManyConnections(query: DeleteQuery, body: SetManyConnections): Promise<void> {
    throw new NotImplementedException('POST /:projectId/connections/set-many');
  }

  async updateActor(body: UpdateActor): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/actors/:id');
  }

  async updateCronJob(body: UpdateCronJob): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/cron-jobs/:id');
  }

  async updateDatabase(body: UpdateDatabase): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/databases/:id');
  }

  async updateDataType(body: UpdateDataType): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/data-types/:id');
  }

  async updateEndpoint(body: UpdateEndpoint): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/services/:serviceId/endpoints/:id');
  }

  async updateEnum(body: UpdateEnum): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/enums/:id');
  }

  async updateEvent(body: UpdateEvent): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/events/:id');
  }

  async updateExternalTool(body: UpdateExternalTool): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/external-tools/:id');
  }

  async updateFlow(body: UpdateFlow): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/flows/:id');
  }

  async updateFunction(body: UpdateFunction): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/functions/:id');
  }

  async updateImportLeftover(body: UpdateImportLeftover): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/import-leftovers/:id');
  }

  async updatePlugin(params: PluginParams, body: UpdatePlugin): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/plugins/:namespace/:name');
  }

  async updateProject(body: UpdateProjectRequest): Promise<UpdateProjectResponse> {
    throw new NotImplementedException('PATCH /:projectId');
  }

  async updateRuleSet(body: UpdateRuleSet): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/rule-sets/:id');
  }

  async updateService(body: UpdateService): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/services/:id');
  }

  async updateVariable(body: UpdateVariable): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/variables/:id');
  }

  async updateWorkload(body: UpdateWorkload): Promise<void> {
    throw new NotImplementedException('PATCH /:projectId/workloads/:id');
  }
}
