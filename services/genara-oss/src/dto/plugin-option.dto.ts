import { IsString, ValidateIf, IsNumber, IsArray, IsObject, ValidateNested } from 'class-validator';
import { PluginOptionValues } from './plugin-option-values.dto';
import { Type } from 'class-transformer';


export class PluginOption {
  @IsString()
  key: string;
  @IsString()
  label: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  changeWarning?: string;
  @IsString()
  kind: string;
  @ValidateIf((_object, value) => value !== undefined)
  default?: unknown;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  min?: number;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  max?: number;
  @Type(() => PluginOptionValues)
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  values?: PluginOptionValues[];
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  placeholder?: string;
  @IsNumber()
  @ValidateIf((_object, value) => value !== undefined)
  maxEntries?: number;
}