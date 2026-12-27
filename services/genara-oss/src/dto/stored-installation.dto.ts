import { IsString, IsBoolean, IsObject, ValidateNested, IsArray, ValidateIf } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';
import { PluginRefinement } from './plugin-refinement.dto';


export class StoredInstallation {
  @IsString()
  pluginId: string;
  @IsString()
  version: string;
  @IsBoolean()
  enabled: boolean;
  @Type(() => UpdatePluginConfig)
  @IsObject()
  @ValidateNested()
  config: UpdatePluginConfig;
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
  @IsString()
  updatedAt: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pluginPath?: string;
  @ValidateIf((_object, value) => value !== undefined)
  serviceConfig?: unknown;
  @IsString({ each: true })
  @IsArray()
  cronJobIds: string[];
  @IsString({ each: true })
  @IsArray()
  databaseIds: string[];
  @IsString({ each: true })
  @IsArray()
  toolIds: string[];
  @Type(() => PluginRefinement)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  refinements?: PluginRefinement[];
}