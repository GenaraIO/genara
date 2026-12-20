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
}