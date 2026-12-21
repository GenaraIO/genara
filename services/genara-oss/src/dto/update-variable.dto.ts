import { IsString, IsOptional, IsBoolean, IsArray } from 'class-validator';


export class UpdateVariable {
  @IsString()
  @IsOptional()
  key?: string;
  @IsString()
  @IsOptional()
  value?: string;
  @IsString()
  @IsOptional()
  kind?: string;
  @IsBoolean()
  @IsOptional()
  appliesToFutureServices?: boolean;
  @IsString()
  @IsArray()
  @IsOptional()
  serviceIds?: string[];
  @IsOptional()
  overrides?: unknown;
  @IsString()
  @IsOptional()
  fileName?: string;
  @IsBoolean()
  @IsOptional()
  masked?: boolean;
}