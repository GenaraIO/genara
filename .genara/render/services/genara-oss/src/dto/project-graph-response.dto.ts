import { IsString, IsOptional, IsArray } from 'class-validator';
import { ServiceRecord } from './service-record.dto';
import { DataTypeRecord } from './data-type-record.dto';
import { FieldRow } from './field-row.dto';
import { EndpointRecord } from './endpoint-record.dto';
import { EnvironmentVariableRow } from './environment-variable-row.dto';
import { VariableServiceAssociationRow } from './variable-service-association-row.dto';
import { DerivationRow } from './derivation-row.dto';
import { EventRecord } from './event-record.dto';
import { WorkflowRow } from './workflow-row.dto';
import { ProcessRecord } from './process-record.dto';
import { ProjectUpsertEntryResponse } from './project-upsert-entry-response.dto';
import { EndpointResponseAssociationRow } from './endpoint-response-association-row.dto';
import { PluginInstallationRow } from './plugin-installation-row.dto';


export class ProjectGraphResponse {
  @IsString()
  id: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @IsString()
  slug: string;
  @IsString()
  architecture: string;
  @IsString()
  userId: string;
  @IsString()
  @IsOptional()
  deletedAt?: string;
  @IsArray()
  services: ServiceRecord[];
  @IsArray()
  dataTypes: DataTypeRecord[];
  @IsArray()
  fields: FieldRow[];
  @IsArray()
  endpoints: EndpointRecord[];
  @IsArray()
  variables: EnvironmentVariableRow[];
  @IsArray()
  variableServiceAssociations: VariableServiceAssociationRow[];
  @IsArray()
  derivations: DerivationRow[];
  @IsArray()
  events: EventRecord[];
  @IsArray()
  workflows: WorkflowRow[];
  @IsArray()
  processes: ProcessRecord[];
  @IsArray()
  accessEntries: ProjectUpsertEntryResponse[];
  @IsArray()
  endpointResponseAssociations: EndpointResponseAssociationRow[];
  @IsArray()
  pluginInstallations: PluginInstallationRow[];
}