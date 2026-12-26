import { IsBoolean, ValidateIf, IsString, IsArray, IsObject, ValidateNested } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';


export class UpdatePlugin {
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  enabled?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  version?: string;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  serviceIds?: string[];
  @Type(() => UpdatePluginConfig)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  config?: UpdatePluginConfig;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  cronJobIds?: string[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  databaseIds?: string[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  toolIds?: string[];
  @ValidateIf((_object, value) => value !== undefined)
  serviceConfig?: unknown;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  alsoDisable?: string[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  keep?: string[];
}