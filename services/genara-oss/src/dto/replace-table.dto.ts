import { IsString, ValidateIf, IsArray } from 'class-validator';


export class ReplaceTable {
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  name?: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  columns?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  foreignKeys?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  indexes?: unknown[];
}