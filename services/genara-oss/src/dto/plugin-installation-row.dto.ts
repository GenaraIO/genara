import { IsString, IsBoolean, IsArray, IsObject, ValidateNested } from 'class-validator';
import { PluginElement } from './plugin-element.dto';
import { Type } from 'class-transformer';


export class PluginInstallationRow {
  @IsString()
  id: string;
  @IsString()
  projectId: string;
  @IsString()
  pluginId: string;
  @IsString()
  version: string;
  @IsBoolean()
  enabled: boolean;
  config: unknown;
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
  @Type(() => PluginElement)
  @IsArray()
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  appliesTo: PluginElement[];
}