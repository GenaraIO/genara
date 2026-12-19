import { IsString, IsOptional, IsArray } from 'class-validator';


export class PluginManifest {
  @IsString()
  id: string;
  @IsString()
  @IsOptional()
  name?: string;
  @IsString()
  vendor: string;
  @IsString()
  @IsOptional()
  category?: string;
  @IsString()
  description: string;
  @IsString()
  @IsOptional()
  docsUrl?: string;
  @IsOptional()
  dependencies?: unknown;
  @IsString()
  @IsArray()
  @IsOptional()
  ownedPaths?: string[];
  @IsString()
  @IsOptional()
  configPathOptionKey?: string;
  @IsArray()
  @IsOptional()
  options?: unknown[];
  @IsArray()
  @IsOptional()
  rules?: unknown[];
  @IsOptional()
  contributes?: unknown;
}