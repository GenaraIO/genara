import { Injectable } from '@nestjs/common';
import { refusePage } from '../../refuse-page';

import { FeedService } from '../../history-service/feed/feed.service';
import { HistoryService } from '../../history-service/history/history.service';
import {
  ArtifactsService,
} from '../../plugin-service/artifacts/artifacts.service';
import { CatalogService } from '../../plugin-service/catalog/catalog.service';
import { ActorsService } from '../../project-service/actors/actors.service';
import { BySlugService } from '../../project-service/by-slug/by-slug.service';
import {
  CollectionsService,
} from '../../project-service/collections/collections.service';
import {
  ConnectionsService,
} from '../../project-service/connections/connections.service';
import {
  CronJobsService,
} from '../../project-service/cron-jobs/cron-jobs.service';
import {
  DataTypesService,
} from '../../project-service/data-types/data-types.service';
import {
  DatabasesService,
} from '../../project-service/databases/databases.service';
import {
  DuplicateService,
} from '../../project-service/duplicate/duplicate.service';
import { EnumsService } from '../../project-service/enums/enums.service';
import { EventsService } from '../../project-service/events/events.service';
import { ExportService } from '../../project-service/export/export.service';
import {
  ExternalToolsService,
} from '../../project-service/external-tools/external-tools.service';
import { FlowsService } from '../../project-service/flows/flows.service';
import {
  FunctionsService,
} from '../../project-service/functions/functions.service';
import { ImportService } from '../../project-service/import/import.service';
import { PluginsService } from '../../project-service/plugins/plugins.service';
import {
  PredefinedDataTypesService,
} from '../../project-service/predefined-data-types/predefined-data-types.service';
import {
  ProjectServiceService,
} from '../../project-service/project-service/project-service.service';
import { PurgeService } from '../../project-service/purge/purge.service';
import { RestoreService } from '../../project-service/restore/restore.service';
import {
  RuleSetsService,
} from '../../project-service/rule-sets/rule-sets.service';
import {
  ServicesService,
} from '../../project-service/services/services.service';
import {
  SlugAvailabilityService,
} from '../../project-service/slug-availability/slug-availability.service';
import { SlugService } from '../../project-service/slug/slug.service';
import { TablesService } from '../../project-service/tables/tables.service';
import { TrashService } from '../../project-service/trash/trash.service';
import {
  VariablesService,
} from '../../project-service/variables/variables.service';
import {
  WorkloadsService,
} from '../../project-service/workloads/workloads.service';

@Injectable()
export class ProjectService {
  constructor(
    private readonly feed: FeedService,
    private readonly history: HistoryService,
    private readonly artifacts: ArtifactsService,
    private readonly catalog: CatalogService,
    private readonly actors: ActorsService,
    private readonly bySlug: BySlugService,
    private readonly collections: CollectionsService,
    private readonly connections: ConnectionsService,
    private readonly cronJobs: CronJobsService,
    private readonly dataTypes: DataTypesService,
    private readonly databases: DatabasesService,
    private readonly duplicate: DuplicateService,
    private readonly enums: EnumsService,
    private readonly events: EventsService,
    private readonly export_: ExportService,
    private readonly externalTools: ExternalToolsService,
    private readonly flows: FlowsService,
    private readonly functions: FunctionsService,
    private readonly import_: ImportService,
    private readonly plugins: PluginsService,
    private readonly predefinedDataTypes: PredefinedDataTypesService,
    private readonly purge: PurgeService,
    private readonly restore: RestoreService,
    private readonly ruleSets: RuleSetsService,
    private readonly services: ServicesService,
    private readonly slug: SlugService,
    private readonly slugAvailability: SlugAvailabilityService,
    private readonly tables: TablesService,
    private readonly trash: TrashService,
    private readonly variables: VariablesService,
    private readonly workloads: WorkloadsService,
    private readonly projectService: ProjectServiceService,
  ) {}

  async showProject(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listDataTypes(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listDatabases(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showDeployment(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listEndpoints(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listEnums(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listFunctions(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listFlows(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showConnections(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listEvents(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showExport(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showHistory(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showInfrastructure(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listPlugins(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listServices(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showSettings(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listTools(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listVariables(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async listWorkloads(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async compareHistory(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async importVariables(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showConnectionsAccess(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showConnectionsActors(projectSlug: string): Promise<unknown> {
    return refusePage();
  }

  async showFlowDraft(projectSlug: string, draftId: string): Promise<unknown> {
    return refusePage();
  }

  async showDataType(
    projectSlug: string,
    dataTypeId: string,
  ): Promise<unknown> {
    return refusePage();
  }

  async showDatabase(
    projectSlug: string,
    databaseId: string,
  ): Promise<unknown> {
    return refusePage();
  }

  async showChange(projectSlug: string, changeId: string): Promise<unknown> {
    return refusePage();
  }

  async showPlugin(projectSlug: string, pluginId: string): Promise<unknown> {
    return refusePage();
  }

  async showService(projectSlug: string, serviceId: string): Promise<unknown> {
    return refusePage();
  }

  async showTool(projectSlug: string, toolId: string): Promise<unknown> {
    return refusePage();
  }

  async showVariable(
    projectSlug: string,
    variableKey: string,
  ): Promise<unknown> {
    return refusePage();
  }

  async showFlow(projectSlug: string, flowId: string): Promise<unknown> {
    return refusePage();
  }

  async showWorkloadConnections(
    projectSlug: string,
    workloadId: string,
  ): Promise<unknown> {
    return refusePage();
  }
}
