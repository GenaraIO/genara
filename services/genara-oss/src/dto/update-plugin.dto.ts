import { IsBoolean, IsOptional, IsString, IsArray } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';


export class UpdatePlugin {
  @IsBoolean()
  @IsOptional()
  enabled?: boolean;
  @IsString()
  @IsOptional()
  version?: string;
  @IsString()
  @IsArray()
  @IsOptional()
  serviceIds?: string[];
  @IsOptional()
  config?: UpdatePluginConfig;
  @IsString()
  @IsArray()
  @IsOptional()
  cronJobIds?: string[];
  @IsString()
  @IsArray()
  @IsOptional()
  databaseIds?: string[];
  @IsString()
  @IsArray()
  @IsOptional()
  toolIds?: string[];
  @IsOptional()
  serviceConfig?: unknown;
  @IsString()
  @IsArray()
  @IsOptional()
  alsoDisable?: string[];
  @IsString()
  @IsArray()
  @IsOptional()
  keep?: string[];
}