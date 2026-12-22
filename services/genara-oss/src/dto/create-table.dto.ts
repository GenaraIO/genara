import { IsString, IsOptional, IsArray } from 'class-validator';


export class CreateTable {
  @IsString()
  databaseId: string;
  @IsString()
  name: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsArray()
  columns: unknown[];
  @IsArray()
  @IsOptional()
  foreignKeys?: unknown[];
  @IsArray()
  @IsOptional()
  indexes?: unknown[];
}