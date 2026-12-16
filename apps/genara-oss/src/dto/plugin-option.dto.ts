import { IsString, IsOptional, IsNumber, IsArray } from 'class-validator';
import { PluginOptionValues } from './plugin-option-values.dto';


export class PluginOption {
  @IsString()
  key: string;
  @IsString()
  label: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  changeWarning?: string;
  @IsString()
  kind: string;
  @IsOptional()
  default?: unknown;
  @IsNumber()
  @IsOptional()
  min?: number;
  @IsNumber()
  @IsOptional()
  max?: number;
  @IsArray()
  @IsOptional()
  values?: PluginOptionValues[];
  @IsString()
  @IsOptional()
  placeholder?: string;
  @IsNumber()
  @IsOptional()
  maxEntries?: number;
}