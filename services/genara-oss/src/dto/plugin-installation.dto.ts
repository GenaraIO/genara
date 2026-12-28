import { IsString, ValidateIf, IsBoolean, IsObject, ValidateNested, IsArray } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';
import { PluginElement } from './plugin-element.dto';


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
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  updatedAt?: string;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  alsoEnabled?: string[];
  @Type(() => PluginElement)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  appliesTo: PluginElement[];
}