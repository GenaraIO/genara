import { IsBoolean, ValidateIf, IsString, IsObject, ValidateNested, IsArray } from 'class-validator';
import { UpdatePluginConfig } from './update-plugin-config.dto';
import { Type } from 'class-transformer';
import { PluginElement } from './plugin-element.dto';


export class UpdatePlugin {
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  enabled?: boolean;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  version?: string;
  @Type(() => UpdatePluginConfig)
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject()
  @ValidateNested()
  config?: UpdatePluginConfig;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  alsoDisable?: string[];
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  keep?: string[];
  @Type(() => PluginElement)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  appliesTo?: PluginElement[];
}