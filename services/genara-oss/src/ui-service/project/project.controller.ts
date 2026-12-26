import { Controller, Get, Param } from '@nestjs/common';
import { ProjectService } from './project.service';

@Controller('ui-service')
export class ProjectController {
  constructor(private readonly project: ProjectService) {}

  @Get('/project/:projectSlug')
  showProject(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showProject(projectSlug);
  }

  @Get('/project/:projectSlug/data-types')
  listDataTypes(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listDataTypes(projectSlug);
  }

  @Get('/project/:projectSlug/databases')
  listDatabases(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listDatabases(projectSlug);
  }

  @Get('/project/:projectSlug/deployment')
  showDeployment(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showDeployment(projectSlug);
  }

  @Get('/project/:projectSlug/endpoints')
  listEndpoints(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listEndpoints(projectSlug);
  }

  @Get('/project/:projectSlug/enums')
  listEnums(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listEnums(projectSlug);
  }

  @Get('/project/:projectSlug/functions')
  listFunctions(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listFunctions(projectSlug);
  }

  @Get('/project/:projectSlug/flows')
  listFlows(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listFlows(projectSlug);
  }

  @Get('/project/:projectSlug/connections')
  showConnections(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showConnections(projectSlug);
  }

  @Get('/project/:projectSlug/events')
  listEvents(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listEvents(projectSlug);
  }

  @Get('/project/:projectSlug/export')
  showExport(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showExport(projectSlug);
  }

  @Get('/project/:projectSlug/history')
  showHistory(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showHistory(projectSlug);
  }

  @Get('/project/:projectSlug/infrastructure')
  showInfrastructure(
    @Param('projectSlug') projectSlug: string,
  ): Promise<unknown> {
    return this.project.showInfrastructure(projectSlug);
  }

  @Get('/project/:projectSlug/plugins')
  listPlugins(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listPlugins(projectSlug);
  }

  @Get('/project/:projectSlug/services')
  listServices(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listServices(projectSlug);
  }

  @Get('/project/:projectSlug/settings')
  showSettings(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.showSettings(projectSlug);
  }

  @Get('/project/:projectSlug/tools')
  listTools(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listTools(projectSlug);
  }

  @Get('/project/:projectSlug/variables')
  listVariables(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listVariables(projectSlug);
  }

  @Get('/project/:projectSlug/workloads')
  listWorkloads(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.listWorkloads(projectSlug);
  }

  @Get('/project/:projectSlug/history/compare')
  compareHistory(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.compareHistory(projectSlug);
  }

  @Get('/project/:projectSlug/variables/import')
  importVariables(@Param('projectSlug') projectSlug: string): Promise<unknown> {
    return this.project.importVariables(projectSlug);
  }

  @Get('/project/:projectSlug/connections/access')
  showConnectionsAccess(
    @Param('projectSlug') projectSlug: string,
  ): Promise<unknown> {
    return this.project.showConnectionsAccess(projectSlug);
  }

  @Get('/project/:projectSlug/connections/actors')
  showConnectionsActors(
    @Param('projectSlug') projectSlug: string,
  ): Promise<unknown> {
    return this.project.showConnectionsActors(projectSlug);
  }

  @Get('/project/:projectSlug/flows/drafts/:draftId')
  showFlowDraft(
    @Param('projectSlug') projectSlug: string,
    @Param('draftId') draftId: string,
  ): Promise<unknown> {
    return this.project.showFlowDraft(projectSlug, draftId);
  }

  @Get('/project/:projectSlug/data-type/:dataTypeId')
  showDataType(
    @Param('projectSlug') projectSlug: string,
    @Param('dataTypeId') dataTypeId: string,
  ): Promise<unknown> {
    return this.project.showDataType(projectSlug, dataTypeId);
  }

  @Get('/project/:projectSlug/databases/:databaseId')
  showDatabase(
    @Param('projectSlug') projectSlug: string,
    @Param('databaseId') databaseId: string,
  ): Promise<unknown> {
    return this.project.showDatabase(projectSlug, databaseId);
  }

  @Get('/project/:projectSlug/history/:changeId')
  showChange(
    @Param('projectSlug') projectSlug: string,
    @Param('changeId') changeId: string,
  ): Promise<unknown> {
    return this.project.showChange(projectSlug, changeId);
  }

  @Get('/project/:projectSlug/plugins/:pluginId')
  showPlugin(
    @Param('projectSlug') projectSlug: string,
    @Param('pluginId') pluginId: string,
  ): Promise<unknown> {
    return this.project.showPlugin(projectSlug, pluginId);
  }

  @Get('/project/:projectSlug/services/:serviceId')
  showService(
    @Param('projectSlug') projectSlug: string,
    @Param('serviceId') serviceId: string,
  ): Promise<unknown> {
    return this.project.showService(projectSlug, serviceId);
  }

  @Get('/project/:projectSlug/tools/:toolId')
  showTool(
    @Param('projectSlug') projectSlug: string,
    @Param('toolId') toolId: string,
  ): Promise<unknown> {
    return this.project.showTool(projectSlug, toolId);
  }

  @Get('/project/:projectSlug/variables/:variableKey')
  showVariable(
    @Param('projectSlug') projectSlug: string,
    @Param('variableKey') variableKey: string,
  ): Promise<unknown> {
    return this.project.showVariable(projectSlug, variableKey);
  }

  @Get('/project/:projectSlug/flows/:flowId')
  showFlow(
    @Param('projectSlug') projectSlug: string,
    @Param('flowId') flowId: string,
  ): Promise<unknown> {
    return this.project.showFlow(projectSlug, flowId);
  }

  @Get('/project/:projectSlug/connections/:workloadId')
  showWorkloadConnections(
    @Param('projectSlug') projectSlug: string,
    @Param('workloadId') workloadId: string,
  ): Promise<unknown> {
    return this.project.showWorkloadConnections(projectSlug, workloadId);
  }
}
