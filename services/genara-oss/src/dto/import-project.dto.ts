import { IsString, IsOptional, IsArray } from 'class-validator';


export class ImportProject {
  @IsString()
  name: string;
  @IsString()
  slug: string;
  @IsString()
  @IsOptional()
  description?: string;
  @IsString()
  @IsOptional()
  architecture?: string;
  @IsArray()
  @IsOptional()
  services?: unknown[];
  @IsArray()
  @IsOptional()
  dataTypes?: unknown[];
  @IsArray()
  @IsOptional()
  endpoints?: unknown[];
  @IsArray()
  @IsOptional()
  variables?: unknown[];
  @IsArray()
  @IsOptional()
  databases?: unknown[];
  @IsArray()
  @IsOptional()
  tables?: unknown[];
  @IsString()
  @IsArray()
  @IsOptional()
  plugins?: string[];
  @IsOptional()
  pluginScopes?: unknown;
  @IsArray()
  @IsOptional()
  leftovers?: unknown[];
}