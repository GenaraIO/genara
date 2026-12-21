import { IsString, IsOptional, IsArray } from 'class-validator';


export class ReplaceTable {
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsArray()
  @IsOptional()
  columns?: unknown[];
  @IsArray()
  @IsOptional()
  foreignKeys?: unknown[];
  @IsArray()
  @IsOptional()
  indexes?: unknown[];
}