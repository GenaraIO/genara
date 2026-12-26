import { IsString, ValidateIf, IsArray } from 'class-validator';


export class CreateTable {
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @ValidateIf((_object, value) => value !== undefined)
  description?: string;
  @IsArray()
  columns: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  foreignKeys?: unknown[];
  @IsArray()
  @ValidateIf((_object, value) => value !== undefined)
  indexes?: unknown[];
}