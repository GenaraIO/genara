import { IsString, IsBoolean, IsObject, ValidateNested, ValidateIf, IsArray } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';
import { PluginElement } from './plugin-element.dto';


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
  @IsString()
  updatedAt: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  pluginPath?: string;
  @Type(() => PluginElement)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  appliesTo: PluginElement[];
}