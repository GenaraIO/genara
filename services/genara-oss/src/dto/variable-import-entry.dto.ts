import { IsString, IsOptional, ValidateIf, IsBoolean, IsArray } from 'class-validator';


export class VariableImportEntry {
  @IsString()
  key: string;
  @IsString()
  @IsOptional()
  value?: string | null;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  kind?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  fileName?: string;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  masked?: boolean;
  @IsBoolean()
  @ValidateIf((_object, value) => value !== undefined)
  appliesToFutureServices?: boolean;
  @IsString({ each: true })
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  serviceIds?: string[];
  @ValidateIf((_object, value) => value !== undefined)
  overrides?: unknown;
}