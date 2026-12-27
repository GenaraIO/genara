import { IsString, ValidateIf, IsBoolean, IsObject, ValidateNested, IsArray } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';
import { PluginRefinement } from './plugin-refinement.dto';


export class PluginInstallation {
  @IsString()
  pluginId: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pluginPath?: string;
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
  @ValidateIf((_object, value) => value !== undefined)
  updatedAt?: string;
  @ValidateIf((_object, value) => value !== undefined)
  serviceConfig?: unknown;
  @Type(() => PluginRefinement)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  refinements?: PluginRefinement[];
  @IsString({ each: true })
  @IsArray()
  cronJobIds: string[];
  @IsString({ each: true })
  @IsArray()
  databaseIds: string[];
  @IsString({ each: true })
  @IsArray()
  toolIds: string[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  alsoEnabled?: string[];
}