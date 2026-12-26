import { IsString, IsBoolean, IsArray } from 'class-validator';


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
  @IsString({ each: true })
  @IsArray()
  serviceIds: string[];
  @IsString()
  createdAt: string;
  @IsString()
  updatedAt: string;
}