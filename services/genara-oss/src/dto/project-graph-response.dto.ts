import { IsString, ValidateIf, IsArray, IsObject, ValidateNested } from 'class-validator';
import { ServiceRecord } from './service-record.dto';
import { Type } from 'class-transformer';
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
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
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
  id: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  deletedAt?: string;
  @Type(() => ServiceRecord)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  services: ServiceRecord[];
  @Type(() => DataTypeRecord)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  dataTypes: DataTypeRecord[];
  @Type(() => FieldRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  fields: FieldRow[];
  @Type(() => EndpointRecord)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  endpoints: EndpointRecord[];
  @Type(() => EnvironmentVariableRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  variables: EnvironmentVariableRow[];
  @Type(() => VariableServiceAssociationRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  variableServiceAssociations: VariableServiceAssociationRow[];
  @Type(() => DerivationRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  derivations: DerivationRow[];
  @Type(() => EventRecord)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  events: EventRecord[];
  @Type(() => WorkflowRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  workflows: WorkflowRow[];
  @Type(() => ProcessRecord)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  processes: ProcessRecord[];
  @Type(() => ProjectUpsertEntryResponse)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  accessEntries: ProjectUpsertEntryResponse[];
  @Type(() => EndpointResponseAssociationRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  endpointResponseAssociations: EndpointResponseAssociationRow[];
  @Type(() => PluginInstallationRow)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  pluginInstallations: PluginInstallationRow[];
  @IsString({ each: true })
  @IsArray()
  tags: string[];
}